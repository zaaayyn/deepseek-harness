/**
 * ui-local-dev-plugins browser half on a real cordis Context: the plugin
 * registers the `local-dev` tab in the Plugins settings section with a
 * localized label thunk, and fiber disposal removes the contribution (HMR
 * safety). The node half applies as a no-op.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply as nodeApply } from '../src/index.ts'
import { DevPluginsTab } from '../src/client/DevPluginsTab.tsx'
import { apply, inject } from '../src/client/index.ts'

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  ctx.slots.register({
    name: 'root',
    children: {
      'settings.plugins.tab': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  return {
    ctx, fiber,
    tab: () => ctx.slots.entries('settings.plugins.tab')
      .find(entry => entry.component === DevPluginsTab),
  }
}

describe('ui-local-dev-plugins browser plugin', () => {
  it('node half applies as a no-op (surface plugin)', () => {
    nodeApply()
    expect(nodeApply).toBeDefined()
  })

  it('registers the local-dev tab with a localized label thunk', async () => {
    const b = await bench()
    const tab = b.tab()
    expect(tab).toBeDefined()
    expect(tab!.options).toMatchObject({ id: 'local-dev', order: 20 })
    const label = tab!.options.label as (() => string) | undefined
    expect(typeof label).toBe('function')
    expect(label!()).toBe('Local dev plugins')
  })

  it('disposal removes the tab contribution (HMR safety)', async () => {
    const b = await bench()
    expect(b.tab()).toBeDefined()
    await b.fiber.dispose()
    expect(b.tab()).toBeUndefined()
  })
})
