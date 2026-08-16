/**
 * Local-dev-plugins record tab: the curated ledger of plugins developed in
 * this harness session, grouped by lifecycle category (可用 / 已废弃 / 已移除).
 * Read-only by design — updating the record is one entry in `records.ts` plus
 * its locale copy, then a rebuild.
 */

import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { DevPluginsLocaleKey } from './locales.ts'
import { DEV_PLUGIN_RECORDS, DEV_PLUGIN_STATUS_ORDER } from './records.ts'
import css from './DevPluginsTab.module.css'

/** Full component props assembled by the Settings slot renderer. */
export type DevPluginsTabProps =
  PropsRuntime<'settings.plugins.tab'>
  & PropsLocale<'settings.local-dev-plugins'>

/** Address one record's localized copy key. */
function recordKey(recordId: string, suffix: 'name' | 'purpose' | 'detail'): DevPluginsLocaleKey {
  return `record.${recordId}.${suffix}` as DevPluginsLocaleKey
}

/**
 * Render the local-dev-plugins record tab, grouped by lifecycle category.
 * @param props - composed slot props.
 * @returns the grouped record list.
 */
export function DevPluginsTab({ t }: DevPluginsTabProps) {
  return (
    <div className={css.section}>
      <p className={css.description}>{t('description')}</p>
      {DEV_PLUGIN_STATUS_ORDER.map((status) => {
        const records = DEV_PLUGIN_RECORDS.filter(record => record.status === status)
        /* v8 ignore next -- every category is non-empty in the curated record; an empty category renders nothing */
        if (records.length === 0) return null
        return (
          <section className={css.group} key={status} data-status={status}>
            <h3 className={css.groupTitle}>{t(`status.${status}`)}</h3>
            <ul className={css.list}>
              {records.map(record => (
                <li className={css.card} key={record.id} data-record={record.id}>
                  <div className={css.cardHead}>
                    <strong className={css.name}>{t(recordKey(record.id, 'name'))}</strong>
                    <span className={css.tag} data-kind={record.kind}>{t(`kind.${record.kind}`)}</span>
                  </div>
                  <p className={css.purpose}>{t(recordKey(record.id, 'purpose'))}</p>
                  <p className={css.detail}>{t(recordKey(record.id, 'detail'))}</p>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
