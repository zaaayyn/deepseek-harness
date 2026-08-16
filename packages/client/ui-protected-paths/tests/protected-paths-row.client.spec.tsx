// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-web-react'
import { ProtectedPathsRow, type ProtectedPathsRowProps } from '../src/client/ProtectedPathsRow.tsx'
import { en } from '../src/client/locales.ts'
import { ProtectedPathsSettingsController } from '../src/client/settings-store.ts'

afterEach(cleanup)

function ok<T>(value: T) {
  return { rpcId: 'test', result: { ok: true as const, value } }
}

function view(paths: string[], revision = 0) {
  return {
    ns: 'protected-paths',
    schema: { uid: 1, refs: {} } as never,
    value: { paths },
    base: { paths: [] },
    applies: 'live',
    secrets: [],
    revision,
  }
}

const dictionary: Record<string, string> = en
const t: ProtectedPathsRowProps['t'] = key => dictionary[key] ?? key
const runtime = {
  useSessions: (() => { throw new Error('unused') }) as never,
  useWorkspaces: (() => { throw new Error('unused') }) as never,
}

function mount(controller: ProtectedPathsSettingsController) {
  return render(
    <ProtectedPathsRow
      {...runtime}
      load={() => controller.load()}
      add={path => controller.add(path)}
      remove={path => controller.remove(path)}
      useProtectedPaths={bindSnapshotSelector(controller.store)}
      t={t}
    />,
  )
}

describe('ProtectedPathsRow', () => {
  it('loads the list, adds a path through the input, and removes an entry', async () => {
    const mutate = vi.fn(() => Promise.resolve(ok(view(['D:\\vault', 'D:\\docs'], 1))))
    const controller = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [view(['D:\\vault'])] })),
        mutate,
      } as never,
    })
    mount(controller)
    expect(await screen.findByText('D:\\vault')).toBeDefined()
    expect(screen.queryByText('(No protected paths yet)')).toBeNull()

    const input = screen.getByPlaceholderText('Enter a directory or file path to protect') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'D:\\docs' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(mutate).toHaveBeenCalledWith({
      ns: 'protected-paths',
      ops: [{ op: 'set', path: ['paths'], value: ['D:\\vault', 'D:\\docs'] }],
      expectedRevision: 0,
    })
    expect(await screen.findByText('D:\\docs')).toBeDefined()

    mutate.mockResolvedValueOnce(ok(view(['D:\\vault'], 2)))
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[1]!)
    expect(mutate).toHaveBeenLastCalledWith({
      ns: 'protected-paths',
      ops: [{ op: 'set', path: ['paths'], value: ['D:\\vault'] }],
      expectedRevision: 1,
    })
    expect(await screen.findByText('D:\\vault')).toBeDefined()
    expect(screen.queryByText('D:\\docs')).toBeNull()
  })

  it('submits on Enter', async () => {
    const controller = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [view([])] })),
        mutate: vi.fn(() => Promise.resolve(ok(view(['D:\\docs'], 1)))),
      } as never,
    })
    mount(controller)
    await screen.findByText('(No protected paths yet)')
    const input = screen.getByPlaceholderText('Enter a directory or file path to protect')
    // A non-Enter key does not submit; Enter does.
    fireEvent.keyDown(input, { key: 'a' })
    fireEvent.change(input, { target: { value: 'D:\\docs' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText('D:\\docs')).toBeDefined()
    expect((input as HTMLInputElement).value).toBe('')
  })

  it('surfaces the controller error as the row alert', async () => {
    const controller = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [view([])] })),
        mutate: vi.fn(() => Promise.resolve(ok(view(['D:\\vault'], 1)))),
      } as never,
    })
    mount(controller)
    await screen.findByText('(No protected paths yet)')
    const input = screen.getByPlaceholderText('Enter a directory or file path to protect')
    // The first add lands; re-entering the same path is a duplicate.
    fireEvent.change(input, { target: { value: 'D:\\vault' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    await screen.findByText('D:\\vault')
    fireEvent.change(input, { target: { value: 'D:\\vault' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('该路径已在保护列表中')
  })

  it('renders the list branch while busy with an empty list', async () => {
    const pending = Promise.withResolvers<ReturnType<typeof ok<{
      writable: boolean
      namespaces: { ns: string; value: { paths: string[] }; revision: number }[]
    }>>>()
    const controller = new ProtectedPathsSettingsController({
      settings: {
        describe: () => pending.promise,
        mutate: vi.fn(),
      } as never,
    })
    mount(controller)
    // status is 'loading' with no paths yet: the empty hint must not render.
    expect(screen.queryByText('(No protected paths yet)')).toBeNull()
    pending.resolve(ok({ writable: true, hasDocument: false, namespaces: [view(['D:\\vault'])] }))
    expect(await screen.findByText('D:\\vault')).toBeDefined()
  })

  it('renders null when the namespace is unavailable and disables controls while busy or read-only', async () => {
    const controller = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [] })),
        mutate: vi.fn(),
      } as never,
    })
    const { container } = mount(controller)
    await vi.waitFor(() => { expect(container.firstChild).toBeNull() })

    const readonly = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: false, hasDocument: false, namespaces: [view(['D:\\vault'])] })),
        mutate: vi.fn(),
      } as never,
    })
    mount(readonly)
    await screen.findByText('D:\\vault')
    expect(screen.getByRole('button', { name: 'Remove' }).getAttribute('disabled')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Add' }).getAttribute('disabled')).not.toBeNull()
    expect(screen.getByPlaceholderText('Enter a directory or file path to protect').getAttribute('disabled')).not.toBeNull()
  })
})
