import { describe, expect, it, vi } from 'vitest'
import {
  BalanceGateway,
  defaultDeepSeekBalanceUrl,
  defaultKeyRef,
  isValidRoute,
  normalizeDeepSeekBalances,
  validateProviderConfigKeys,
  type BalanceGatewayDeps,
  type BalanceSnapshot,
} from '../src/balance.ts'
import { providerFromLog } from '../src/index.ts'

/** A stub Response shaped like DeepSeek's balance payload. */
function jsonResponse(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } })
}

function deps(overrides: Partial<BalanceGatewayDeps> = {}): BalanceGatewayDeps {
  const clock = 0
  return {
    fetchImpl: vi.fn(async () => jsonResponse(200, { balance_infos: [{ currency: 'CNY', total_balance: '110.00', granted_balance: '10.00', topped_up_balance: '100.00' }] })),
    resolveKey: vi.fn(async () => 'sk-test'),
    now: () => clock,
    ...overrides,
  }
}

describe('route and ref conventions', () => {
  it('derives the official DeepSeek ref and per-route refs', () => {
    expect(defaultKeyRef('deepseek-official')).toBe('DEEPSEEK_API_KEY')
    expect(defaultKeyRef('my-custom-pro')).toBe('MY_CUSTOM_PRO_API_KEY')
  })

  it('resolves the official balance URL from env override or the public base', () => {
    expect(defaultDeepSeekBalanceUrl(undefined)).toBe('https://api.deepseek.com/user/balance')
    expect(defaultDeepSeekBalanceUrl('https://api.deepseek.com/')).toBe('https://api.deepseek.com/user/balance')
    expect(defaultDeepSeekBalanceUrl('https://gateway.example/v1')).toBe('https://gateway.example/v1/user/balance')
  })

  it('accepts lowercase route ids and rejects everything else', () => {
    expect(isValidRoute('deepseek-official')).toBe(true)
    expect(isValidRoute('a')).toBe(true)
    expect(isValidRoute('')).toBe(false)
    expect(isValidRoute('Upper')).toBe(false)
    expect(isValidRoute('a b')).toBe(false)
  })

  it('rejects unknown provider config keys at load', () => {
    expect(() => { validateProviderConfigKeys('x', { balanceUrl: 'u', keyRef: 'K' }) }).not.toThrow()
    expect(() => { validateProviderConfigKeys('x', { balanaceUrl: 'u' } as never) })
      .toThrow(/unknown key "balanaceUrl"/)
  })
})

describe('providerFromLog', () => {
  it('returns the latest request header provider', () => {
    const events = [
      { type: 'user/message', data: {} },
      { type: 'request/header', data: { header: { config: { provider: 'deepseek-official', model: 'm1' } } } },
      { type: 'request/header', data: { header: { config: { provider: 'custom-x', model: 'm2' } } } },
    ]
    expect(providerFromLog(events)).toBe('custom-x')
  })

  it('returns undefined for logs without a request header', () => {
    expect(providerFromLog([])).toBeUndefined()
    expect(providerFromLog([{ type: 'user/message', data: {} }])).toBeUndefined()
  })
})

describe('normalizeDeepSeekBalances', () => {
  it('reads balance_infos rows and coerces string amounts', () => {
    const rows: BalanceSnapshot[] | undefined = normalizeDeepSeekBalances({
      is_available: true,
      balance_infos: [
        { currency: 'CNY', total_balance: '110.5', granted_balance: '10', topped_up_balance: '100.5' },
        { currency: 'USD', total_balance: '0.00' },
      ],
    })
    expect(rows).toEqual([
      { currency: 'CNY', total: 110.5, granted: 10, toppedUp: 100.5 },
      { currency: 'USD', total: 0, granted: 0, toppedUp: 0 },
    ])
  })

  it('returns undefined for unreadable payloads', () => {
    expect(normalizeDeepSeekBalances(null)).toBeUndefined()
    expect(normalizeDeepSeekBalances({})).toBeUndefined()
    expect(normalizeDeepSeekBalances({ balance_infos: [] })).toBeUndefined()
    expect(normalizeDeepSeekBalances({ balance_infos: [{ currency: 'CNY' }] })).toBeUndefined()
  })
})

describe('BalanceGateway', () => {
  it('rejects an invalid provider route', async () => {
    const gateway = new BalanceGateway(deps(), { providers: {}, cacheSeconds: 60 })
    await expect(gateway.balance('Bad Route')).resolves.toEqual({ ok: false, reason: 'invalid-provider' })
  })

  it('reports unsupported routes without a configured endpoint', async () => {
    const gateway = new BalanceGateway(deps(), { providers: {}, cacheSeconds: 60 })
    await expect(gateway.balance('custom-x')).resolves.toEqual({ ok: false, reason: 'unsupported' })
  })

  it('resolves the official route to the default endpoint and the default key', async () => {
    const d = deps()
    const gateway = new BalanceGateway(d, { providers: {}, cacheSeconds: 60 })
    const outcome = await gateway.balance('deepseek-official')
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.balances[0]).toMatchObject({ currency: 'CNY', total: 110 })
    const call = (d.fetchImpl as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit]
    expect(call[0]).toBe('https://api.deepseek.com/user/balance')
    expect(call[1].headers).toMatchObject({ authorization: 'Bearer sk-test' })
  })

  it('reports unconfigured when no key resolves', async () => {
    const d = deps({ resolveKey: vi.fn(async () => undefined) })
    const gateway = new BalanceGateway(d, { providers: { 'custom-x': { balanceUrl: 'https://x.example/balance' } }, cacheSeconds: 60 })
    await expect(gateway.balance('custom-x')).resolves.toEqual({ ok: false, reason: 'unconfigured' })
    expect(d.fetchImpl).not.toHaveBeenCalled()
  })

  it('serves the cache within the window and refetches after it', async () => {
    const d = deps()
    const gateway = new BalanceGateway(d, { providers: { 'custom-x': { balanceUrl: 'https://x.example/balance', keyRef: 'X_KEY' } }, cacheSeconds: 60 })
    const first = await gateway.balance('custom-x')
    const second = await gateway.balance('custom-x')
    expect(first.ok && second.ok).toBe(true)
    expect(d.fetchImpl).toHaveBeenCalledTimes(1)
    expect(second).toMatchObject({ cachedAt: 0 })
    // Advance the injected clock past the TTL.
    let clock = 0
    const d2 = deps({ now: () => { clock += 61_000; return clock } })
    const gateway2 = new BalanceGateway(d2, { providers: { 'custom-x': { balanceUrl: 'https://x.example/balance' } }, cacheSeconds: 60 })
    await gateway2.balance('custom-x')
    await gateway2.balance('custom-x')
    expect(d2.fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('never caches a failed fetch', async () => {
    let calls = 0
    const d = deps({
      fetchImpl: vi.fn(async () => {
        calls += 1
        if (calls === 1) return jsonResponse(500, {})
        return jsonResponse(200, { balance_infos: [{ currency: 'CNY', total_balance: '1.00' }] })
      }),
    })
    const gateway = new BalanceGateway(d, { providers: { 'custom-x': { balanceUrl: 'https://x.example/balance' } }, cacheSeconds: 60 })
    await expect(gateway.balance('custom-x')).resolves.toMatchObject({ ok: false, reason: 'fetch-failed', message: 'HTTP 500' })
    const retry = await gateway.balance('custom-x')
    expect(retry.ok).toBe(true)
  })

  it('reports malformed payloads as fetch-failed', async () => {
    const d = deps({ fetchImpl: vi.fn(async () => jsonResponse(200, { hello: true })) })
    const gateway = new BalanceGateway(d, { providers: { 'custom-x': { balanceUrl: 'https://x.example/balance' } }, cacheSeconds: 60 })
    await expect(gateway.balance('custom-x')).resolves.toMatchObject({ ok: false, reason: 'fetch-failed' })
  })
})
