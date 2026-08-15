/**
 * Pure balance-gateway logic: per-route configuration resolution, credential
 * lookup, balance fetch with a short cache, and response normalization.
 * Kept free of cordis so the unit suite drives every branch with stubs.
 * @module @deepseek-ai/dsh-host-stats-balance/balance
 */

import type { CredentialRef } from '@deepseek-ai/dsh-credentials'

/** The shipped DeepSeek provider route id (matches the llm-deepseek adapter). */
export const DEEPSEEK_OFFICIAL_ROUTE = 'deepseek-official'

/** Public DeepSeek API base the balance endpoint hangs off by default. */
export const DEEPSEEK_PUBLIC_BASE_URL = 'https://api.deepseek.com'

/** Environment variable naming the DeepSeek endpoint base (same as llm-deepseek). */
export const DEEPSEEK_BASE_URL_ENV = 'DEEPSEEK_BASE_URL'

/** The credential-ref default the llm-deepseek adapter uses. */
export const DEEPSEEK_API_KEY_REF = 'DEEPSEEK_API_KEY'

/** The plugin's own HTTP route (exact seat on the webServer route table). */
export const BALANCE_ROUTE_PATH = '/api/plugin/stats-balance'

/** One provider route's balance endpoint configuration. */
export interface ProviderBalanceConfig {
  /** Absolute balance endpoint URL; absent → the route is unsupported. */
  balanceUrl?: string
  /** Credential ref for the account API key; defaults to the route-derived convention. */
  keyRef?: string
}

/** Plugin configuration: per-route endpoint settings plus the cache window. */
export interface PlatformBalanceConfig {
  providers: Record<string, ProviderBalanceConfig>
  cacheSeconds: number
}

/** One balance row normalized from the provider payload. */
export interface BalanceSnapshot {
  currency: string
  total: number
  granted: number
  toppedUp: number
}

/** The complete gateway answer, JSON-safe for the wire. */
export type BalanceOutcome =
  | { ok: true; balances: BalanceSnapshot[]; cachedAt: number }
  | { ok: false; reason: 'invalid-provider' | 'unconfigured' | 'unsupported' | 'fetch-failed'; message?: string }

/** Route id grammar for the `provider` query parameter (custom provider routes). */
const ROUTE_PATTERN = /^[a-z][a-z0-9-]*$/

/** Reject route ids that could not name a provider route. */
export function isValidRoute(route: string): boolean {
  return ROUTE_PATTERN.test(route)
}

/**
 * The conventional credential ref for a provider route: the models-settings
 * page's derivation (`${route}_API_KEY`), with the official DeepSeek adapter's
 * own `DEEPSEEK_API_KEY` default kept for its shipped route.
 * @param route - provider route id.
 * @returns the credential ref (environment-variable name).
 */
export function defaultKeyRef(route: string): string {
  if (route === DEEPSEEK_OFFICIAL_ROUTE) return DEEPSEEK_API_KEY_REF
  return `${route.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
}

/**
 * Default balance endpoint for the official DeepSeek route: the adapter's
 * base URL (env override, then the public API) plus `/user/balance`.
 * @returns the absolute endpoint URL.
 */
export function defaultDeepSeekBalanceUrl(baseUrlEnv: string | undefined): string {
  const base = (baseUrlEnv ?? DEEPSEEK_PUBLIC_BASE_URL).replace(/\/+$/, '')
  return `${base}/user/balance`
}

/** Reject unknown keys in one provider entry so typos fail loud at load. */
export function validateProviderConfigKeys(route: string, entry: ProviderBalanceConfig): void {
  for (const key of Object.keys(entry)) {
    if (key !== 'balanceUrl' && key !== 'keyRef') {
      throw new Error(`stats-balance: unknown key "${key}" for provider "${route}" (supported: balanceUrl, keyRef)`)
    }
  }
}

/**
 * Normalize a DeepSeek-style balance payload (`{ balance_infos: [...] }`).
 * @param payload - the parsed JSON response body.
 * @returns normalized rows; undefined when the payload has no readable list.
 */
export function normalizeDeepSeekBalances(payload: unknown): BalanceSnapshot[] | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined
  const infos = (payload as { balance_infos?: unknown }).balance_infos
  if (!Array.isArray(infos)) return undefined
  const rows: BalanceSnapshot[] = []
  for (const info of infos) {
    if (typeof info !== 'object' || info === null) continue
    const { currency, total_balance, granted_balance, topped_up_balance } = info as Record<string, unknown>
    if (typeof currency !== 'string' || typeof total_balance !== 'string') continue
    rows.push({
      currency,
      total: Number(total_balance) || 0,
      granted: Number(granted_balance) || 0,
      toppedUp: Number(topped_up_balance) || 0,
    })
  }
  return rows.length === 0 ? undefined : rows
}

/** Dependencies the gateway needs, all injectable for tests. */
export interface BalanceGatewayDeps {
  /** HTTP fetch implementation (Node's global fetch in production). */
  fetchImpl: typeof fetch
  /** Resolve one credential ref to its current value; undefined while unconfigured. */
  resolveKey: (ref: CredentialRef) => Promise<string | undefined>
  /** Wall clock in milliseconds (cache TTL decisions). */
  now: () => number
}

/** Timeout for one balance request. */
const FETCH_TIMEOUT_MS = 10_000

/**
 * Short-TTL balance gateway: resolves the route's endpoint and key, fetches
 * once per cache window, and never lets a failed call poison the cache.
 */
export class BalanceGateway {
  private readonly cache = new Map<string, { at: number; outcome: Extract<BalanceOutcome, { ok: true }> }>()

  constructor(
    private readonly deps: BalanceGatewayDeps,
    private readonly config: PlatformBalanceConfig,
  ) {}

  /**
   * Resolve and fetch the balance for one provider route.
   * @param route - provider route id.
   * @returns the normalized balance outcome (never throws for fetch failures).
   */
  async balance(route: string): Promise<BalanceOutcome> {
    if (!isValidRoute(route)) return { ok: false, reason: 'invalid-provider' }
    const entry = this.config.providers[route]
    const keyRef = entry?.keyRef ?? defaultKeyRef(route)
    const balanceUrl = entry?.balanceUrl
      ?? (route === DEEPSEEK_OFFICIAL_ROUTE ? defaultDeepSeekBalanceUrl(process.env[DEEPSEEK_BASE_URL_ENV]) : undefined)
    if (balanceUrl === undefined) return { ok: false, reason: 'unsupported' }

    const cacheKey = `${route}\u0000${balanceUrl}`
    const cached = this.cache.get(cacheKey)
    const now = this.deps.now()
    if (cached !== undefined && now - cached.at < this.config.cacheSeconds * 1_000) {
      return { ...cached.outcome, cachedAt: cached.at }
    }

    const key = await this.deps.resolveKey(keyRef as CredentialRef)
    if (key === undefined) return { ok: false, reason: 'unconfigured' }

    let response: Response
    try {
      response = await this.deps.fetchImpl(balanceUrl, {
        method: 'GET',
        headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      })
    } catch (error) {
      return { ok: false, reason: 'fetch-failed', message: error instanceof Error ? error.message : String(error) }
    }
    if (!response.ok) {
      return { ok: false, reason: 'fetch-failed', message: `HTTP ${response.status}` }
    }
    let payload: unknown
    try {
      payload = await response.json()
    } catch (error) {
      return { ok: false, reason: 'fetch-failed', message: error instanceof Error ? error.message : String(error) }
    }
    const balances = normalizeDeepSeekBalances(payload)
    if (balances === undefined) {
      return { ok: false, reason: 'fetch-failed', message: 'balance payload has no readable balance_infos' }
    }
    const outcome: Extract<BalanceOutcome, { ok: true }> = { ok: true, balances, cachedAt: now }
    this.cache.set(cacheKey, { at: now, outcome })
    return { ...outcome }
  }
}
