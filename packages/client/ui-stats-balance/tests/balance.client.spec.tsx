// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { BalanceSegment, formatBalance, REFRESH_INTERVAL_MS, type BalanceSegmentProps } from '../src/client/BalanceSegment.tsx'
import { BALANCE_ROUTE_PATH, PlatformBalanceController, type BalanceWire } from '../src/client/store.ts'
import { zh } from '../src/client/locales.ts'

/** Minimal translator over one dictionary (component copy assertions). */
function makeT(dict: Record<string, string>) {
  return (key: string, params?: Record<string, string | number>): string => {
    const template = dict[key] ?? key
    return template.replace(/\{(\w+)\}/g, (_whole, name: string) => String(params?.[name] ?? `{${name}}`))
  }
}

const t = makeT(zh)
const SESSION = 's1' as SessionId

function props(overrides: Partial<BalanceSegmentProps> = {}): BalanceSegmentProps {
  const store = new PlatformBalanceController(() => Promise.resolve(new Response('{}', { status: 200 }))).store
  return {
    sessionId: SESSION,
    useBalance: selector => selector(store.getSnapshot()),
    t,
    refresh: vi.fn(),
    hooks: { balance: store },
    ...overrides,
  } as BalanceSegmentProps
}

describe('formatBalance', () => {
  it('formats known currencies compactly and unknown ones with their code', () => {
    expect(formatBalance({ status: 'ready', currency: 'CNY', total: 12.345 })).toBe('¥12.35')
    expect(formatBalance({ status: 'ready', currency: 'USD', total: 3.1 })).toBe('$3.10')
    expect(formatBalance({ status: 'ready', currency: 'KRW', total: 9 })).toBe('KRW 9.00')
    expect(formatBalance({ status: 'error' })).toBe('--')
  })
})

describe('BalanceSegment', () => {
  afterEach(() => { vi.useRealTimers() })

  it('renders nothing before any fetch settles', () => {
    const view = render(<BalanceSegment {...props()} />)
    expect(view.container.textContent).toBe('')
  })

  it('renders the ready balance as one group in the stats row', () => {
    const controller = new PlatformBalanceController(() => Promise.resolve(
      new Response(JSON.stringify({ ok: true, balances: [{ currency: 'CNY', total: 110, granted: 10, toppedUp: 100 }], cachedAt: 0 }), { status: 200 }),
    ))
    controller.store.update((s) => {
      s.bySession[SESSION] = { status: 'ready', currency: 'CNY', total: 110, updatedAt: 0 }
    })
    const view = render(<BalanceSegment {...props({
      useBalance: selector => selector(controller.store.getSnapshot()),
    })} />)
    expect(view.container.textContent).toBe('余额 ¥110.00')
  })

  it('renders -- for unconfigured or failed fetches', () => {
    for (const status of ['unconfigured', 'error']) {
      const controller = new PlatformBalanceController(() => Promise.resolve(new Response('{}', { status: 200 })))
      controller.store.update((s) => {
        s.bySession[SESSION] = { status: status as 'unconfigured' | 'error' }
      })
      const view = render(<BalanceSegment {...props({
        useBalance: selector => selector(controller.store.getSnapshot()),
      })} />)
      expect(view.container.textContent).toBe('余额 --')
    }
  })

  it('renders nothing for unsupported routes', () => {
    const controller = new PlatformBalanceController(() => Promise.resolve(new Response('{}', { status: 200 })))
    controller.store.update((s) => {
      s.bySession[SESSION] = { status: 'unsupported' }
    })
    const view = render(<BalanceSegment {...props({
      useBalance: selector => selector(controller.store.getSnapshot()),
    })} />)
    expect(view.container.textContent).toBe('')
  })

  it('keeps the last good value visible while a refresh is in flight', () => {
    const controller = new PlatformBalanceController(() => Promise.resolve(new Response('{}', { status: 200 })))
    controller.store.update((s) => {
      s.bySession[SESSION] = { status: 'ready', currency: 'CNY', total: 42, updatedAt: 0 }
    })
    controller.store.update((s) => {
      s.bySession[SESSION] = { ...(s.bySession[SESSION] ?? { status: 'error' }), status: 'loading' }
    })
    const view = render(<BalanceSegment {...props({
      useBalance: selector => selector(controller.store.getSnapshot()),
    })} />)
    expect(view.container.textContent).toBe('余额 ¥42.00')
  })

  it('refreshes on mount and again on the interval', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    render(<BalanceSegment {...props({ refresh })} />)
    expect(refresh).toHaveBeenCalledTimes(1)
    act(() => { vi.advanceTimersByTime(REFRESH_INTERVAL_MS) })
    expect(refresh).toHaveBeenCalledTimes(2)
    act(() => { vi.advanceTimersByTime(REFRESH_INTERVAL_MS * 2) })
    expect(refresh).toHaveBeenCalledTimes(4)
  })

  it('stops the interval when unmounted', () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const view = render(<BalanceSegment {...props({ refresh })} />)
    view.unmount()
    act(() => { vi.advanceTimersByTime(REFRESH_INTERVAL_MS * 3) })
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})

describe('PlatformBalanceController', () => {
  function jsonFetch(payload: BalanceWire): typeof fetch {
    return vi.fn(async () => new Response(JSON.stringify(payload), { status: 200 }))
  }

  it('folds a successful fetch into the shared snapshot', async () => {
    const fetchImpl = jsonFetch({ ok: true, balances: [{ currency: 'CNY', total: 88, granted: 0, toppedUp: 88 }], cachedAt: 1 })
    const controller = new PlatformBalanceController(fetchImpl)
    await controller.refresh(SESSION)
    expect(controller.store.getSnapshot().bySession[SESSION]).toMatchObject({
      status: 'ready', currency: 'CNY', total: 88,
    })
    expect(fetchImpl).toHaveBeenCalledWith(`${BALANCE_ROUTE_PATH}?session=${SESSION}`)
  })

  it('maps failure reasons onto display phases', async () => {
    for (const [reason, status] of [
      ['unconfigured', 'unconfigured'],
      ['unsupported', 'idle'],
      ['invalid-provider', 'idle'],
      ['fetch-failed', 'error'],
    ] as const) {
      const controller = new PlatformBalanceController(jsonFetch({ ok: false, reason }))
      await controller.refresh(SESSION)
      expect(controller.store.getSnapshot().bySession[SESSION]?.status).toBe(status)
    }
  })

  it('keeps the last good value on a failed refresh', async () => {
    const controller = new PlatformBalanceController(jsonFetch({ ok: false, reason: 'fetch-failed' }))
    controller.store.update((s) => {
      s.bySession[SESSION] = { status: 'ready', currency: 'CNY', total: 7, updatedAt: 0 }
    })
    await controller.refresh(SESSION)
    const view = controller.store.getSnapshot().bySession[SESSION]
    expect(view?.status).toBe('error')
    expect(view?.total).toBe(7)
  })

  it('marks the readout as loading while the fetch is in flight', async () => {
    let resolveFetch!: (response: Response) => void
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve }))
    const controller = new PlatformBalanceController(fetchImpl)
    const pending = controller.refresh(SESSION)
    expect(controller.store.getSnapshot().bySession[SESSION]?.status).toBe('loading')
    resolveFetch(new Response(JSON.stringify({ ok: true, balances: [], cachedAt: 0 }), { status: 200 }))
    await pending
    expect(controller.store.getSnapshot().bySession[SESSION]?.status).toBe('ready')
  })

  it('ignores an out-of-order response', async () => {
    let releaseFirst!: () => void
    const fetchImpl = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => {
        releaseFirst = () => { resolve(new Response(
          JSON.stringify({ ok: true, balances: [{ currency: 'CNY', total: 1, granted: 0, toppedUp: 1 }], cachedAt: 0 }),
          { status: 200 },
        )) }
      }))
      .mockImplementationOnce(async () => new Response(
        JSON.stringify({ ok: true, balances: [{ currency: 'CNY', total: 2, granted: 0, toppedUp: 2 }], cachedAt: 0 }),
        { status: 200 },
      ))
    const controller = new PlatformBalanceController(fetchImpl)
    const first = controller.refresh(SESSION)
    const second = controller.refresh(SESSION)
    await second
    releaseFirst()
    await first
    expect(controller.store.getSnapshot().bySession[SESSION]?.total).toBe(2)
  })

  it('fails loud on a network error', async () => {
    const controller = new PlatformBalanceController(vi.fn(async () => { throw new Error('boom') }))
    await controller.refresh(SESSION)
    expect(controller.store.getSnapshot().bySession[SESSION]?.status).toBe('error')
  })
})
