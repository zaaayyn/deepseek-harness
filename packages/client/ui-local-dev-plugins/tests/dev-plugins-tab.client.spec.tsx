// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { DevPluginsTab, type DevPluginsTabProps } from '../src/client/DevPluginsTab.tsx'
import { en, type DevPluginsLocaleKey } from '../src/client/locales.ts'
import { DEV_PLUGIN_RECORDS, DEV_PLUGIN_STATUS_ORDER } from '../src/client/records.ts'

afterEach(cleanup)

const dictionary: Record<string, string> = en
const t: DevPluginsTabProps['t'] = key => dictionary[key] ?? key
const runtime = {
  useSessions: (() => { throw new Error('unused') }) as never,
  useWorkspaces: (() => { throw new Error('unused') }) as never,
}

function mount() {
  return render(<DevPluginsTab {...runtime} t={t} />)
}

describe('DevPluginsTab', () => {
  it('renders the description and groups every record under its lifecycle category', () => {
    mount()
    expect(screen.getByText(t('description'))).toBeDefined()
    // One category heading per status, in display order.
    for (const status of DEV_PLUGIN_STATUS_ORDER) {
      expect(screen.getByRole('heading', { name: t(`status.${status}`) })).toBeDefined()
    }
    for (const record of DEV_PLUGIN_RECORDS) {
      expect(screen.getByText(t(`record.${record.id}.name` as DevPluginsLocaleKey))).toBeDefined()
      // Kind badges are shared vocabulary; assert presence, not uniqueness.
      expect(screen.getAllByText(t(`kind.${record.kind}`)).length).toBeGreaterThan(0)
      expect(screen.getByText(t(`record.${record.id}.purpose` as DevPluginsLocaleKey))).toBeDefined()
      expect(screen.getByText(t(`record.${record.id}.detail` as DevPluginsLocaleKey))).toBeDefined()
    }
    // The record itself is exactly the curated five across the three categories.
    expect(DEV_PLUGIN_RECORDS.map(record => record.id)).toEqual([
      'protected-paths', 'stats-balance', 'vision-v2', 'protected-paths-guard', 'settings-probe',
    ])
    expect(new Set(DEV_PLUGIN_RECORDS.map(record => record.status))).toEqual(new Set(DEV_PLUGIN_STATUS_ORDER))
  })
})
