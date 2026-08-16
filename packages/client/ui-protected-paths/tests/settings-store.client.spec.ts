import { describe, expect, it, vi } from 'vitest'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import {
  PROTECTED_PATHS_NS, ProtectedPathsSettingsController, refreshProtectedIfLoaded,
} from '../src/client/settings-store.ts'

function view(paths: string[], revision = 0): SettingsNamespaceView {
  return {
    ns: PROTECTED_PATHS_NS,
    schema: { uid: 1, refs: { 1: { type: 'object', dict: { paths: 2 }, refs: { 2: { type: 'array' } } } } },
    value: { paths },
    base: { paths: [] },
    applies: 'live',
    secrets: [],
    revision,
  }
}

function ok<T>(value: T) {
  return { rpcId: 'test', result: { ok: true as const, value } }
}

describe('protected-paths settings store', () => {
  it('loads the list and appends/removes entries with optimistic concurrency', async () => {
    const describe = vi.fn(() => Promise.resolve(ok({
      writable: true,
      hasDocument: false,
      namespaces: [view(['D:\\vault'], 4)],
    })))
    const mutate = vi.fn(() => Promise.resolve(ok(view(['D:\\vault', 'D:\\docs'], 5))))
    const controller = new ProtectedPathsSettingsController({
      settings: { describe, mutate } as never,
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      writable: true,
      paths: ['D:\\vault'],
      revision: 4,
    })
    await controller.add('  D:\\docs  ')
    expect(mutate).toHaveBeenCalledWith({
      ns: PROTECTED_PATHS_NS,
      ops: [{ op: 'set', path: ['paths'], value: ['D:\\vault', 'D:\\docs'] }],
      expectedRevision: 4,
    })
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      paths: ['D:\\vault', 'D:\\docs'],
      revision: 5,
    })
    mutate.mockResolvedValueOnce(ok(view(['D:\\vault'], 6)))
    await controller.remove('D:\\docs')
    expect(mutate).toHaveBeenLastCalledWith({
      ns: PROTECTED_PATHS_NS,
      ops: [{ op: 'set', path: ['paths'], value: ['D:\\vault'] }],
      expectedRevision: 5,
    })
    expect(controller.store.getSnapshot()).toMatchObject({ paths: ['D:\\vault'], revision: 6 })
  })

  it('no-ops blank or duplicate adds and mutates without a writable view', async () => {
    const describe = vi.fn(() => Promise.resolve(ok({
      writable: true,
      hasDocument: false,
      namespaces: [view(['D:\\vault'])],
    })))
    const mutate = vi.fn()
    const controller = new ProtectedPathsSettingsController({
      settings: { describe, mutate } as never,
    })
    await controller.load()
    await controller.add('   ')
    await controller.add('D:\\vault')
    expect(controller.store.getSnapshot()).toMatchObject({ error: '该路径已在保护列表中' })
    expect(mutate).not.toHaveBeenCalled()

    const readonly = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: false, hasDocument: false, namespaces: [view(['D:\\vault'])] })),
        mutate,
      } as never,
    })
    await readonly.load()
    await readonly.add('D:\\docs')
    await readonly.remove('D:\\vault')
    expect(mutate).not.toHaveBeenCalled()

    const unloaded = new ProtectedPathsSettingsController({ settings: { describe, mutate } as never })
    await unloaded.add('D:\\docs')
    expect(mutate).not.toHaveBeenCalled()
  })

  it('hides the row when the namespace is absent and contains write failures', async () => {
    const describe = vi.fn(() => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [] })))
    const controller = new ProtectedPathsSettingsController({
      settings: { describe, mutate: vi.fn() } as never,
    })
    await controller.load()
    expect(controller.store.getSnapshot().status).toBe('unavailable')

    const failing = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({ writable: true, hasDocument: false, namespaces: [view([])] })),
        mutate: () => Promise.resolve({
          rpcId: 'test',
          result: {
            ok: false as const,
            error: { code: 'settings-conflict', message: 'stale', details: {} },
          },
        }),
      } as never,
    })
    await failing.load()
    await failing.add('D:\\docs')
    expect(failing.store.getSnapshot()).toMatchObject({ status: 'error', error: 'stale' })
  })

  it('contains read failures, tolerates a hostile wire value, and ignores stale responses', async () => {
    const describe = vi.fn(() => Promise.resolve(ok({
      writable: true,
      hasDocument: false,
      namespaces: [{ ...view([]), value: { paths: [1, 'ok'] } }],
    })))
    const mutate = vi.fn()
    const controller = new ProtectedPathsSettingsController({
      settings: { describe, mutate } as never,
    })
    await controller.load()
    // Non-string entries are dropped defensively at the wire boundary.
    expect(controller.store.getSnapshot().paths).toEqual([])

    const rejected = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve({
          rpcId: 'test',
          result: { ok: false as const, error: { code: 'internal', message: 'offline', details: {} } },
        }),
        mutate,
      } as never,
    })
    await rejected.load()
    expect(rejected.store.getSnapshot()).toMatchObject({ status: 'error', error: 'offline' })

    const thrown = new ProtectedPathsSettingsController({
      settings: {
        // Promise consumers must contain unknown rejection values from a
        // transport implementation, including non-Error legacy clients.
        // oxlint-disable-next-line typescript/prefer-promise-reject-errors
        describe: () => Promise.reject('disconnected'),
        mutate,
      } as never,
    })
    await thrown.load()
    expect(thrown.store.getSnapshot()).toMatchObject({ status: 'error', error: 'disconnected' })
  })

  it('disposal suppresses in-flight reads and writes, and loaded invalidations refetch', async () => {
    const read = Promise.withResolvers<ReturnType<typeof ok<{
      writable: boolean
      namespaces: SettingsNamespaceView[]
    }>>>()
    const describe = vi.fn(() => read.promise)
    const idle = new ProtectedPathsSettingsController({ settings: { describe, mutate: vi.fn() } as never })
    refreshProtectedIfLoaded(idle)
    expect(describe).not.toHaveBeenCalled()
    const loading = idle.load()
    idle.dispose()
    read.resolve(ok({ writable: true, hasDocument: false, namespaces: [view([])] }))
    await loading
    expect(idle.store.getSnapshot().status).toBe('loading')

    const mutation = Promise.withResolvers<ReturnType<typeof ok<SettingsNamespaceView>>>()
    const activeDescribe = vi.fn(() => Promise.resolve(ok({
      writable: true,
      hasDocument: false,
      namespaces: [view([])],
    })))
    const active = new ProtectedPathsSettingsController({
      settings: {
        describe: activeDescribe,
        mutate: () => mutation.promise,
      } as never,
    })
    await active.load()
    refreshProtectedIfLoaded(active)
    await vi.waitFor(() => { expect(activeDescribe).toHaveBeenCalledTimes(2) })
    const saving = active.add('D:\\docs')
    active.dispose()
    mutation.resolve(ok(view(['D:\\docs'], 1)))
    await saving
    expect(active.store.getSnapshot().status).toBe('saving')

    // A stale REJECTED read or write after disposal is equally suppressed.
    const rejectedRead = Promise.withResolvers<ReturnType<typeof ok<{
      writable: boolean
      namespaces: SettingsNamespaceView[]
    }>>>()
    const disposedRead = new ProtectedPathsSettingsController({
      settings: { describe: () => rejectedRead.promise, mutate: vi.fn() } as never,
    })
    const reading = disposedRead.load()
    disposedRead.dispose()
    rejectedRead.reject(new Error('late read'))
    await reading
    expect(disposedRead.store.getSnapshot().status).toBe('loading')

    const rejectedMutation = Promise.withResolvers<ReturnType<typeof ok<SettingsNamespaceView>>>()
    const disposedWrite = new ProtectedPathsSettingsController({
      settings: {
        describe: () => Promise.resolve(ok({
          writable: true,
          hasDocument: false,
          namespaces: [view([])],
        })),
        mutate: () => rejectedMutation.promise,
      } as never,
    })
    await disposedWrite.load()
    const writing = disposedWrite.add('D:\\docs')
    disposedWrite.dispose()
    rejectedMutation.reject(new Error('late write'))
    await writing
    expect(disposedWrite.store.getSnapshot().status).toBe('saving')
  })
})
