/**
 * stats-balance — the DeepSeek Harness web-GUI host plugin for platform
 * account balances.
 *
 * Serves `GET {BALANCE_ROUTE_PATH}?session=<id>[&provider=<route>]` with a
 * JSON {@link BalanceOutcome}. The account key is resolved host-side through
 * the credential seam (the same refs the LLM adapters read) and never leaves
 * the process; the endpoint, ref, and cache window are Config fields so a
 * deployment points the plugin at any platform balance API.
 *
 * The provider route comes from the session's live agent (its latest logged
 * request header) or from an explicit `provider` query parameter.
 * @module @deepseek-ai/dsh-host-stats-balance
 */

import { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session'
// Type-only: pulls dsh-agent's `ctx.agents` and dsh-session-persistence's
// `ctx.sessionPersistence` Context merges into this module.
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-session-persistence'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'
import {
  BalanceGateway,
  BALANCE_ROUTE_PATH,
  validateProviderConfigKeys,
  type BalanceOutcome,
  type PlatformBalanceConfig,
} from './balance.ts'

export type * from './balance.ts'

export const name = 'stats-balance'

/** The webServer route seat plus the agent service the route reads. */
export const inject = ['webServer', 'agents']

// Schemastery object fields are optional by default; `required()` opts in.
const providerEntrySchema = z.object({
  balanceUrl: z.string(),
  keyRef: z.string(),
})

/** Plugin configuration: per-route endpoints and the cache window. */
export const Config: z<PlatformBalanceConfig> = z.object({
  providers: z.dict(providerEntrySchema).default({}),
  cacheSeconds: z.natural().min(1).default(60),
})

/** Validate every provider entry so a typo fails at load, not per request. */
function validateConfig(config: PlatformBalanceConfig): void {
  for (const [route, entry] of Object.entries(config.providers)) {
    validateProviderConfigKeys(route, entry)
  }
}

/**
 * The provider route a session's requests used, from its durable log.
 * @param events - the session's validated event log (newest last).
 * @returns the latest request header's provider route, or undefined when the
 * session never sent a model request.
 */
export function providerFromLog(events: readonly { type: string; data?: unknown }[]): string | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]
    if (event?.type !== 'request/header') continue
    const data = event.data as { header?: { config?: { provider?: unknown } } } | undefined
    const provider = data?.header?.config?.provider
    if (typeof provider === 'string') return provider
  }
  return undefined
}

/**
 * Resolve the provider route currently serving a session: the live agent's
 * latest logged header first, then the durable log (covers sessions attached
 * in an earlier process). Returns undefined when the session has no model
 * request on record.
 */
async function providerOfSession(ctx: Context, sessionId: string): Promise<string | undefined> {
  const agents = ctx.get('agents')
  if (agents !== undefined) {
    const agent = agents.get(sessionId as SessionId)
    const provider = agent?.session.requestHeader()?.config.provider
    if (provider !== undefined) return provider
  }
  const persistence = ctx.get('sessionPersistence')
  if (persistence === undefined) return undefined
  try {
    const inspection = await persistence.inspect(sessionId as SessionId)
    return providerFromLog(inspection.events)
  } catch {
    // Session missing or unreadable: no provider on record.
    return undefined
  }
}

/** Write one JSON outcome with a no-store cache policy. */
interface JsonResponse {
  writeHead(status: number, headers: Record<string, string>): unknown
  end(body: string): unknown
}
function writeJson(res: JsonResponse, outcome: BalanceOutcome): void {
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(outcome))
}

export function apply(ctx: Context, config: PlatformBalanceConfig): void {
  validateConfig(config)
  const gateway = new BalanceGateway({
    fetchImpl: fetch,
    resolveKey: async (ref) => {
      const credentials = ctx.get('credentials')
      if (credentials !== undefined) {
        const hit = await credentials.resolve(ref)
        if (hit !== undefined) return hit.value
      }
      const ambient = process.env[ref]
      return ambient !== undefined && ambient.length > 0 ? ambient : undefined
    },
    now: () => Date.now(),
  }, { providers: config.providers, cacheSeconds: config.cacheSeconds })

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: BALANCE_ROUTE_PATH,
    handler: async (req, res) => {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const session = url.searchParams.get('session')
        const explicit = url.searchParams.get('provider')
        const route = explicit ?? (session === null ? undefined : await providerOfSession(ctx, session))
        if (route === undefined) {
          writeJson(res, { ok: false, reason: 'invalid-provider', message: 'no provider route for this session' })
          return
        }
        writeJson(res, await gateway.balance(route))
      } catch (error) {
        writeJson(res, {
          ok: false,
          reason: 'fetch-failed',
          message: error instanceof Error ? error.message : String(error),
        })
      }
    },
  }), 'stats-balance: balance route')
}
