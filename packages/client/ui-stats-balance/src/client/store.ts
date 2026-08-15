/**
 * Per-session stats-balance controller: one snapshot store keyed by
 * session id, written by the apply-level fetcher, read by the stats-row
 * segment through the hooks compartment.
 * @module @deepseek-ai/dsh-client-ui-stats-balance/store
 */

import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'

/** The host route this plugin reads (the stats-balance gateway's exact seat). */
export const BALANCE_ROUTE_PATH = '/api/plugin/stats-balance'

/** Wire shape of the host route outcome (JSON contract mirror). */
export type BalanceWire =
  | {
    ok: true
    balances: readonly { currency: string; total: number; granted: number; toppedUp: number }[]
    cachedAt: number
  }
  | { ok: false; reason: string; message?: string }

/** Readout phases mirroring the host route outcome reasons. */
export type BalanceStatus = 'idle' | 'loading' | 'ready' | 'unconfigured' | 'unsupported' | 'error'

/** One session's balance readout state. */
export interface BalanceView {
  status: BalanceStatus
  /** First balance row's currency, once a fetch landed. */
  currency?: string
  /** First balance row's total, once a fetch landed. */
  total?: number
  granted?: number
  toppedUp?: number
  /** Wall-clock time of the last successful fetch. */
  updatedAt?: number
}

export interface PlatformBalanceState {
  bySession: Record<string, BalanceView>
}

/** Map a wire failure reason onto its display phase. */
function phaseOf(reason: string): BalanceStatus {
  return reason === 'unconfigured' ? 'unconfigured'
    : reason === 'unsupported' || reason === 'invalid-provider' ? 'idle'
      : 'error'
}

/**
 * The balance readout controller (one per plugin fiber): refreshes one
 * session's balance from the host route and folds the outcome into the
 * shared snapshot. A stale response never overwrites a newer one.
 */
export class PlatformBalanceController {
  /** The snapshot the segment renders from (uSES-safe store). */
  readonly store: SnapshotStore<PlatformBalanceState> = createSnapshotStore<PlatformBalanceState>({
    bySession: {},
  })

  /** Latest refresh wins; an older response never overwrites a newer one. */
  private generation = 0

  /**
   * @param fetchImpl - the HTTP fetch implementation (browser fetch in production).
   * The default is bound to the global: the controller calls it as a method
   * (`this.fetchImpl(...)`), and the native browser fetch requires
   * `this === window` — an unbound reference would throw "Illegal invocation".
   */
  constructor(private readonly fetchImpl: typeof fetch = fetch.bind(globalThis)) {}

  /**
   * Fetch one session's balance outcome and fold it into the store.
   * @param sessionId - the owning session.
   * @returns nothing; the snapshot carries the outcome.
   */
  async refresh(sessionId: SessionId): Promise<void> {
    const generation = ++this.generation
    this.store.update((s) => {
      s.bySession[sessionId] = { ...(s.bySession[sessionId] ?? { status: 'idle' }), status: 'loading' }
    })
    let outcome: BalanceWire
    try {
      const response = await this.fetchImpl(`${BALANCE_ROUTE_PATH}?session=${encodeURIComponent(sessionId)}`)
      if (!response.ok) {
        console.error(`stats-balance: HTTP ${response.status} for session ${String(sessionId)}`)
        this.store.update((s) => {
          s.bySession[sessionId] = { ...(s.bySession[sessionId] ?? { status: 'error' }), status: 'error' }
        })
        return
      }
      outcome = await response.json() as BalanceWire
    } catch (error) {
      console.error('stats-balance: balance fetch failed', error)
      if (generation !== this.generation) return
      this.store.update((s) => {
        s.bySession[sessionId] = { ...(s.bySession[sessionId] ?? { status: 'error' }), status: 'error' }
      })
      return
    }
    if (generation !== this.generation) return
    if (outcome.ok) {
      const first = outcome.balances[0]
      this.store.update((s) => {
        s.bySession[sessionId] = {
          status: 'ready',
          ...(first === undefined ? {} : {
            currency: first.currency,
            total: first.total,
            granted: first.granted,
            toppedUp: first.toppedUp,
          }),
          updatedAt: Date.now(),
        }
      })
    } else {
      console.warn(`stats-balance: ${outcome.reason}${outcome.message === undefined ? '' : `: ${outcome.message}`} for session ${String(sessionId)}`)
      this.store.update((s) => {
        s.bySession[sessionId] = {
          ...(s.bySession[sessionId] ?? { status: 'error' }),
          status: phaseOf(outcome.reason),
        }
      })
    }
  }
}
