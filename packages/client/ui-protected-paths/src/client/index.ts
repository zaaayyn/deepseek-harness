/**
 * Protected-paths preference plugin, browser half: the General-settings row
 * managing the durable protected-roots list. The row reads and writes the
 * host `protected-paths` settings namespace (the sandbox policy home unions
 * it with the deployment baseline and the filesystem fence enforces the
 * union); the forwarded `settings/document-updated` event and the connection
 * reset refresh the row.
 */
import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the settings slot types (this package registers a General row).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: pulls the ctx.remote merge and the forwarded-event key face
// (the settings invalidation rides the allowlist) into this program.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import { ProtectedPathsRow } from './ProtectedPathsRow.tsx'
import type { ProtectedPathsRowInjected } from './ProtectedPathsRow.tsx'
import { en, zh } from './locales.ts'
import {
  PROTECTED_PATHS_NS, ProtectedPathsSettingsController, refreshProtectedIfLoaded,
} from './settings-store.ts'

export type { ProtectedPathsRowInjected, ProtectedPathsRowProps } from './ProtectedPathsRow.tsx'
export type {
  ProtectedPathsState,
} from './settings-store.ts'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'connection', 'remote']

/**
 * Client plugin body: register the protected-paths row in General settings
 * and refresh it on host settings changes.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register('settings.protected-paths', { zh, en }), 'ui-protected-paths: settings row dictionaries')

  const connection = ctx.get('connection') as ConnectionHandle
  const controller = new ProtectedPathsSettingsController(connection.api)
  const injected = (): ProtectedPathsRowInjected => ({
    hooks: { protectedPaths: controller.store },
    load: () => controller.load(),
    add: (path: string) => controller.add(path),
    remove: (path: string) => controller.remove(path),
  })

  ctx.effect(() => {
    const refresh = (): void => { refreshProtectedIfLoaded(controller) }
    const disposers = [
      ctx.remote.$on('settings/document-updated', (ns) => {
        if (ns !== PROTECTED_PATHS_NS) return
        refresh()
      }),
      ctx.on('connection/reset', () => { refresh() }),
    ]
    return () => {
      controller.dispose()
      for (const dispose of disposers) dispose()
    }
  }, 'ui-protected-paths: settings invalidations')

  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'protected-paths',
    order: 30,
    locale: 'settings.protected-paths',
    inject: injected,
  }, ProtectedPathsRow))
}
