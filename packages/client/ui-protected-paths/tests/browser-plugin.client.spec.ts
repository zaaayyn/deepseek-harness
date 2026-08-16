/**
 * ui-protected-paths browser half on a real cordis Context with a fake
 * connection face: the plugin registers the General-settings row with its
 * inject face, invalidates it on host settings changes and connection resets,
 * and fiber disposal removes the contribution (HMR safety).
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as nodeApply } from '../src/index.ts'
import {
  ProtectedPathsRow, type ProtectedPathsRowInjected,
} from '../src/client/ProtectedPathsRow.tsx'
import { apply, inject } from '../src/client/index.ts'

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  // The plugin injects `remote`; forwarded events reach it through the same
  // `$dispatch` handoff the connection sink makes.
  new TestRemote(ctx)
  ctx.slots.register({
    name: 'root',
    children: {
      'settings.general.item': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
  const describe = vi.fn(() => Promise.resolve({
    rpcId: 'describe',
    result: {
      ok: true as const,
      value: {
        writable: true,
        hasDocument: false,
        namespaces: [{ ns: 'protected-paths', value: { paths: [] }, revision: 0 }],
      },
    },
  }))
  const mutate = vi.fn(() => Promise.resolve({
    rpcId: 'mutate',
    result: {
      ok: true as const,
      value: { ns: 'protected-paths', value: { paths: [] }, revision: 1 },
    },
  }))
  ctx.provide('connection', {
    api: {
      settings: {
        describe,
        mutate,
      },
    },
  } as never)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  return {
    ctx, fiber, describe, mutate,
    protectedPathsRow: () => ctx.slots.entries('settings.general.item')
      .find(entry => entry.component === ProtectedPathsRow),
  }
}

describe('ui-protected-paths browser plugin', () => {
  it('node half applies as a no-op (surface plugin)', () => {
    nodeApply()
    expect(nodeApply).toBeDefined()
  })

  it('registers the General-settings row with a working inject face', async () => {
    const b = await bench()
    const row = b.protectedPathsRow()
    expect(row).toBeDefined()
    expect(row!.options).toEqual({ id: 'protected-paths', order: 30 })
    const injected = row!.inject?.() as unknown as ProtectedPathsRowInjected | undefined
    expect(injected?.hooks.protectedPaths).toBeDefined()
    expect(typeof injected?.load).toBe('function')
    expect(typeof injected?.add).toBe('function')
    expect(typeof injected?.remove).toBe('function')
    await injected!.load()
    expect(b.describe).toHaveBeenCalledTimes(1)
    await injected!.add('D:\\vault')
    await injected!.remove('D:\\vault')
    expect(b.mutate).toHaveBeenCalledTimes(2)
  })

  it('refreshes on the own namespace change, ignores other namespaces, and refreshes on connection reset', async () => {
    const b = await bench()
    const injected = b.protectedPathsRow()!.inject!() as unknown as ProtectedPathsRowInjected
    await injected.load()
    expect(b.describe).toHaveBeenCalledTimes(1)
    b.ctx.remote.$dispatch('settings/document-updated', ['another', 1])
    expect(b.describe).toHaveBeenCalledTimes(1)
    b.ctx.remote.$dispatch('settings/document-updated', ['protected-paths', 1])
    await vi.waitFor(() => { expect(b.describe).toHaveBeenCalledTimes(2) })
    b.ctx.emit('connection/reset')
    await vi.waitFor(() => { expect(b.describe).toHaveBeenCalledTimes(3) })
  })

  it('disposal removes the row contribution (HMR safety)', async () => {
    const b = await bench()
    expect(b.protectedPathsRow()).toBeDefined()
    await b.fiber.dispose()
    expect(b.protectedPathsRow()).toBeUndefined()
  })
})
