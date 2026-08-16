/**
 * The curated record of plugins developed in this harness session. The record
 * is static by design: adding a plugin is one entry here plus its localized
 * copy in `locales.ts`, then a rebuild — the tab itself is read-only.
 */

/** Lifecycle category of one recorded plugin; the tab groups records by it. */
export type DevPluginStatus = 'available' | 'archived' | 'removed'

/** Implementation form of one recorded plugin. */
export type DevPluginKind = 'repo' | 'dynamic' | 'standalone'

/** One record; localized copy lives in the locale dictionary under `record.<id>.*`. */
export interface DevPluginRecord {
  /** Stable record key addressing the locale dictionary. */
  id: string
  /** Lifecycle category the tab groups by (可用 / 已废弃 / 已移除). */
  status: DevPluginStatus
  /** Implementation form shown as the kind badge. */
  kind: DevPluginKind
}

/** The record in display order. */
export const DEV_PLUGIN_RECORDS: readonly DevPluginRecord[] = [
  { id: 'protected-paths', status: 'available', kind: 'repo' },
  { id: 'stats-balance', status: 'available', kind: 'standalone' },
  { id: 'vision-v2', status: 'available', kind: 'standalone' },
  { id: 'protected-paths-guard', status: 'archived', kind: 'dynamic' },
  { id: 'settings-probe', status: 'removed', kind: 'dynamic' },
]

/** Category display order (可用 → 已废弃 → 已移除). */
export const DEV_PLUGIN_STATUS_ORDER: readonly DevPluginStatus[] = ['available', 'archived', 'removed']
