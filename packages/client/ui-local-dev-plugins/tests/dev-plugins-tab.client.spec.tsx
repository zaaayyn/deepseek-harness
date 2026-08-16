// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { DevPluginsTab, type DevPluginsTabProps } from '../src/client/DevPluginsTab.tsx'
import { en } from '../src/client/locales.ts'
import { DEV_PLUGIN_RECORDS } from '../src/client/records.ts'

afterEach(cleanup)

const dictionary: Record<string, string> = en
const t: DevPluginsTabProps['t'] = key => dictionary[key] ?? key
const recordKey = (id: string, suffix: 'name' | 'purpose' | 'detail'): keyof typeof en =>
  `record.${id}.${suffix}` as keyof typeof en
const runtime = {
  useSessions: (() => { throw new Error('unused') }) as never,
  useWorkspaces: (() => { throw new Error('unused') }) as never,
}

function mount() {
  return render(<DevPluginsTab {...runtime} t={t} />)
}

describe('DevPluginsTab', () => {
  it('renders the description and one card per recorded plugin with its badges', () => {
    mount()
    expect(screen.getByText(en.description)).toBeDefined()
    for (const record of DEV_PLUGIN_RECORDS) {
      expect(screen.getByText(en[recordKey(record.id, 'name')])).toBeDefined()
      // Status and kind badges are shared vocabulary; assert presence, not uniqueness.
      expect(screen.getAllByText(en[`status.${record.status}`]).length).toBeGreaterThan(0)
      expect(screen.getAllByText(en[`kind.${record.kind}`]).length).toBeGreaterThan(0)
      expect(screen.getByText(en[recordKey(record.id, 'purpose')])).toBeDefined()
      expect(screen.getByText(en[recordKey(record.id, 'detail')])).toBeDefined()
    }
    // The record itself is exactly the curated three.
    expect(DEV_PLUGIN_RECORDS.map(record => record.id)).toEqual([
      'protected-paths', 'protected-paths-guard', 'settings-probe',
    ])
  })
})
