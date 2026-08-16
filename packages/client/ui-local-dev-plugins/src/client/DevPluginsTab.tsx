/**
 * Local-dev-plugins record tab: the curated ledger of plugins developed in
 * this harness session. Read-only by design — updating the record is one
 * entry in `records.ts` plus its locale copy, then a rebuild.
 */

import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { DevPluginsLocaleKey } from './locales.ts'
import { DEV_PLUGIN_RECORDS } from './records.ts'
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
 * Render the local-dev-plugins record tab.
 * @param props - composed slot props.
 * @returns the record list.
 */
export function DevPluginsTab({ t }: DevPluginsTabProps) {
  return (
    <div className={css.section}>
      <p className={css.description}>{t('description')}</p>
      <ul className={css.list}>
        {DEV_PLUGIN_RECORDS.map(record => (
          <li className={css.card} key={record.id} data-record={record.id}>
            <div className={css.cardHead}>
              <strong className={css.name}>{t(recordKey(record.id, 'name'))}</strong>
              <span className={css.tag} data-status={record.status}>{t(`status.${record.status}` as DevPluginsLocaleKey)}</span>
              <span className={css.tag} data-kind={record.kind}>{t(`kind.${record.kind}` as DevPluginsLocaleKey)}</span>
            </div>
            <p className={css.purpose}>{t(recordKey(record.id, 'purpose'))}</p>
            <p className={css.detail}>{t(recordKey(record.id, 'detail'))}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
