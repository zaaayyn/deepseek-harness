/**
 * The curated record of plugins developed in this harness session. The record
 * is static by design: adding a plugin is one entry here plus its localized
 * copy in `locales.ts`, then a rebuild — the tab itself is read-only.
 */

/** Lifecycle state of one recorded plugin. */
export type DevPluginStatus = 'shipped' | 'archived' | 'removed'

/** Implementation form of one recorded plugin. */
export type DevPluginKind = 'repo' | 'dynamic'

/** One record; localized copy lives in the locale dictionary under `record.<id>.*`. */
export interface DevPluginRecord {
  /** Stable record key addressing the locale dictionary. */
  id: string
  /** Lifecycle state shown as the status badge. */
  status: DevPluginStatus
  /** Implementation form shown as the kind badge. */
  kind: DevPluginKind
}

/** The record in display order. */
export const DEV_PLUGIN_RECORDS: readonly DevPluginRecord[] = [
  { id: 'protected-paths', status: 'shipped', kind: 'repo' },
  { id: 'protected-paths-guard', status: 'archived', kind: 'dynamic' },
  { id: 'settings-probe', status: 'removed', kind: 'dynamic' },
]
