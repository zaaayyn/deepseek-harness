/**
 * Platform-balance readout plugin, browser half: registers the
 * `conversation.composer.dock.stats` segment and owns the host-route fetcher.
 * @module @deepseek-ai/dsh-client-ui-stats-balance/client
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the shell's SlotMap merge (the stats-row entry) and the
// locale plugin's Context merge (ctx.locale) into this program.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { BalanceSegment, type PlatformBalanceInjected } from './BalanceSegment.tsx'
import { PlatformBalanceController } from './store.ts'
import { en, zh, type PlatformBalanceKey } from './locales.ts'

export type { BalanceSegmentProps, PlatformBalanceInjected } from './BalanceSegment.tsx'
export type { BalanceStatus, BalanceView, PlatformBalanceState } from './store.ts'
export { PlatformBalanceController } from './store.ts'
export type { PlatformBalanceKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The stats-row balance readout copy. */
    'ui-stats-balance': PlatformBalanceKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'ui-stats-balance'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale']

/**
 * Register the stats-row segment once the `conversation.composer.dock.stats`
 * declaration is on the ledger, and wire its per-session refresh to the host
 * balance route.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-stats-balance: copy dictionaries')

  const controller = new PlatformBalanceController()

  const injected = (sessionId: SessionId): PlatformBalanceInjected => ({
    refresh: () => { void controller.refresh(sessionId) },
    hooks: { balance: controller.store },
  })

  ctx.slots.inject('conversation.composer.dock.stats', () => ctx.slots.register({
    name: 'conversation.composer.dock.stats',
    locale: NS,
    inject: injected,
  }, BalanceSegment))
}
