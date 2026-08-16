/**
 * Local-dev-plugins record tab plugin, browser half: the read-only ledger of
 * plugins developed in this harness session, contributed as the `local-dev`
 * tab (order 20) of the Plugins settings section. The tab renders a static
 * curated record — no wire calls, no stores — so the plugin needs only the
 * slots and locale services.
 */
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { DevPluginsTab } from './DevPluginsTab.tsx'
import { en, zh, type DevPluginsLocaleKey } from './locales.ts'

export type { DevPluginsTabProps } from './DevPluginsTab.tsx'
export type { DevPluginKind, DevPluginRecord, DevPluginStatus } from './records.ts'
export type { DevPluginsLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Local-dev-plugins record tab copy. */
    'settings.local-dev-plugins': DevPluginsLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.local-dev-plugins'

/** Services required by the Settings registration. */
export const inject = ['slots', 'locale']

/** Contribute the local-dev-plugins tab to the Plugins settings section. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-local-dev-plugins: dictionaries')

  const t = ctx.locale.bind(NS)

  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
    name: 'settings.plugins.tab',
    id: 'local-dev',
    order: 20,
    label: () => t('tab'),
    locale: NS,
  }, DevPluginsTab))
}
