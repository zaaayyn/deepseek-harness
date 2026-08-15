/**
 * The stats-row balance segment: renders the current session's platform
 * balance as one pipe-separated group in the composer stats line, refreshed
 * on mount and on a short interval through the injected callback.
 * @module @deepseek-ai/dsh-client-ui-stats-balance/BalanceSegment
 */

import { memo, useEffect } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime, SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the shell's SlotMap merge ('conversation.composer.dock.stats')
// and the locale plugin's Context merge into this program.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { BalanceView, PlatformBalanceState } from './store.ts'

/** The injected face: per-session refresh plus the shared snapshot hook seat. */
export interface PlatformBalanceInjected {
  /** Refetch the current session's balance from the host route. */
  refresh: () => void
  hooks: {
    /** The shared per-session balance snapshot. */
    balance: SnapshotStore<PlatformBalanceState>
  }
}

/** Refresh cadence for the balance readout. */
export const REFRESH_INTERVAL_MS = 60_000

/** Currency symbol map for compact display; unknown currencies show their code. */
const CURRENCY_SYMBOLS: Record<string, string> = { CNY: '¥', USD: '$', EUR: '€', JPY: '¥' }

/** Format one balance view's total: `¥12.34` or the bare code. */
export function formatBalance(view: BalanceView): string {
  if (view.currency === undefined || view.total === undefined) return '--'
  const symbol = CURRENCY_SYMBOLS[view.currency] ?? `${view.currency} `
  return `${symbol}${view.total.toFixed(2)}`
}

/** Hook seat bound by the slot renderer from the injected `hooks` compartment. */
export type BalanceSegmentProps =
  PropsRuntime<'conversation.composer.dock.stats'>
  & PropsLocale<'ui-stats-balance'>
  & InjectFace<PlatformBalanceInjected>
  & { useBalance: SnapshotSelectorHook<PlatformBalanceState> }

/**
 * The stats-row balance segment. Renders nothing while idle, unsupported, or
 * on the first load; shows the last good value while refreshing; `--` once a
 * fetch settled as unconfigured or failed.
 */
export const BalanceSegment = memo(function BalanceSegment({
  sessionId,
  useBalance,
  t,
  refresh,
}: BalanceSegmentProps) {
  const view = useBalance(s => s.bySession[sessionId])
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, REFRESH_INTERVAL_MS)
    return () => { clearInterval(id) }
  }, [refresh])
  if (view === undefined || view.status === 'idle' || view.status === 'unsupported') return null
  const ready = view.status === 'ready' || (view.status === 'loading' && view.total !== undefined)
  return <>{t('stats.balance', { value: ready ? formatBalance(view) : '--' })}</>
})
