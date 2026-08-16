/**
 * Protected-paths preference row: the durable list of roots no file mutation
 * may touch, managed through the host Settings document. The sandbox policy
 * home unions this list with the deployment baseline, and the filesystem
 * fence refuses mutations under the union in every mode.
 */

import { useEffect, useState } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ProtectedPathsState } from './settings-store.ts'
import type { ProtectedPathsKey } from './locales.ts'
import css from './ProtectedPathsRow.module.css'

/** Registration-side business face for the host-backed preference. */
export interface ProtectedPathsRowInjected {
  hooks: {
    /** Protected-paths settings snapshot bound by the renderer as useProtectedPaths. */
    protectedPaths: SnapshotStore<ProtectedPathsState>
  }
  /** Load the descriptor when the row first renders. */
  load: () => Promise<void>
  /** Append one path to the persisted list. */
  add: (path: string) => Promise<void>
  /** Remove one exact list entry. */
  remove: (path: string) => Promise<void>
}

/** Full component props. */
export type ProtectedPathsRowProps =
  PropsRuntime<'settings.general.item'>
  & PropsLocale<'settings.protected-paths'>
  & InjectFace<ProtectedPathsRowInjected>

/**
 * Render the protected-paths manager row.
 * @param props - composed slot props.
 * @returns the row, or null when the host does not expose the settings section.
 */
export function ProtectedPathsRow({ load, add, remove, useProtectedPaths, t }: ProtectedPathsRowProps) {
  const state = useProtectedPaths(snapshot => snapshot)
  const [draft, setDraft] = useState('')

  useEffect(() => {
    void load()
  }, [load])

  if (state.status === 'unavailable') return null
  const busy = state.status === 'loading' || state.status === 'saving'
  const submit = (): void => {
    void add(draft)
    setDraft('')
  }

  return (
    <div className={css.row}>
      <div className={css.title}>{t('title')}</div>
      <div className={css.desc} role={state.error === null ? undefined : 'alert'}>{state.error ?? t('description')}</div>
      {state.paths.length === 0 && !busy
        ? <div className={css.empty}>{t('empty')}</div>
        : (
          <ul className={css.list}>
            {state.paths.map(path => (
              <li key={path} className={css.item}>
                <span className={css.path}>{path}</span>
                <button
                  type="button"
                  className={css.remove}
                  disabled={busy || !state.writable}
                  onClick={() => { void remove(path) }}
                >
                  {t('remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
      <div className={css.addRow}>
        <input
          className={css.input}
          value={draft}
          placeholder={t('placeholder')}
          disabled={busy || !state.writable}
          onChange={(event) => { setDraft(event.target.value) }}
          onKeyDown={(event) => { if (event.key === 'Enter') submit() }}
        />
        <button
          type="button"
          className={css.addButton}
          disabled={busy || !state.writable || draft.trim() === ''}
          onClick={submit}
        >
          {t('add')}
        </button>
      </div>
    </div>
  )
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Protected-paths row copy. */
    'settings.protected-paths': ProtectedPathsKey
  }
}
