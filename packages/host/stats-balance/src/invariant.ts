/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-host-stats-balance`.
 * @module @deepseek-ai/dsh-host-stats-balance/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-host-stats-balance'

/** Cordis companion plugin name. */
export const name = 'stats-balance-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: this package owns no mutable state of its own — the
 * balance gateway's cache is per-plugin and request-scoped, its only
 * registration is the webServer route (disposal proven by the HMR-safety
 * spec), and every other dependency (credentials, agents, fetch) is read-only
 * from the plugin's point of view.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
