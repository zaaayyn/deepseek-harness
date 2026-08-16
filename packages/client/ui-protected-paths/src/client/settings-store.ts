/**
 * Protected-paths settings controller. The host descriptor supplies the
 * current path list and writability; every write replaces the `paths` list
 * wholesale and carries the descriptor revision (optimistic concurrency).
 */

import type {
  IApiClient, SettingsNamespaceView,
} from '@deepseek-ai/dsh-api-remotes/client'
import {
  createSnapshotStore, type SnapshotStore,
} from '@deepseek-ai/dsh-client-runtime/client'

/** Protected-paths settings namespace on the host wire. */
export const PROTECTED_PATHS_NS = 'protected-paths'

/** Protected-paths settings-row snapshot. */
export interface ProtectedPathsState {
  status: 'idle' | 'loading' | 'ready' | 'saving' | 'unavailable' | 'error'
  error: string | null
  writable: boolean
  paths: string[]
  revision: number
}

/** Controller joining Settings reads, writes, and pushed invalidations. */
export class ProtectedPathsSettingsController {
  /** Row snapshot consumed through a bound selector hook. */
  readonly store: SnapshotStore<ProtectedPathsState> = createSnapshotStore({
    status: 'idle',
    error: null,
    writable: false,
    paths: [],
    revision: 0,
  })

  private generation = 0
  private view: SettingsNamespaceView | undefined

  /** @param api - Settings wire face. */
  constructor(private readonly api: Pick<IApiClient, 'settings'>) {}

  /**
   * Refresh the protected-paths descriptor. Latest request wins.
   * @returns nothing; {@link store} carries success or failure.
   */
  async load(): Promise<void> {
    const generation = ++this.generation
    this.store.update((state) => {
      state.status = 'loading'
      state.error = null
    })
    try {
      const response = await this.api.settings.describe({})
      if (!response.result.ok) throw new Error(response.result.error.message)
      if (generation !== this.generation) return
      const view = response.result.value.namespaces.find(entry => entry.ns === PROTECTED_PATHS_NS)
      if (view === undefined) {
        this.view = undefined
        this.store.update((state) => {
          state.status = 'unavailable'
          state.writable = false
          state.paths = []
          state.revision = 0
        })
        return
      }
      this.accept(view, response.result.value.writable)
    } catch (error) {
      if (generation !== this.generation) return
      this.fail(error)
    }
  }

  /**
   * Append one protected root to the persisted list.
   * @param path - the raw path string; blank input and duplicates are no-ops
   *   (a duplicate surfaces as the row's error).
   * @returns nothing; {@link store} carries success or failure.
   */
  async add(path: string): Promise<void> {
    const state = this.store.getSnapshot()
    const trimmed = path.trim()
    if (this.view === undefined || !state.writable || trimmed === '') return
    if (state.paths.includes(trimmed)) {
      this.store.update((draft) => { draft.error = '该路径已在保护列表中' })
      return
    }
    await this.mutate([...state.paths, trimmed])
  }

  /**
   * Remove one protected root from the persisted list.
   * @param path - an exact entry currently in the list.
   * @returns nothing; {@link store} carries success or failure.
   */
  async remove(path: string): Promise<void> {
    const state = this.store.getSnapshot()
    if (this.view === undefined || !state.writable) return
    await this.mutate(state.paths.filter(existing => existing !== path))
  }

  /** Persist one wholesale list replacement with the descriptor revision. */
  private async mutate(next: string[]): Promise<void> {
    const view = this.view
    // Defensive: add/remove already require a view, and dispose() bumps the
    // generation guard instead of racing this read, so the undefined view is
    // unreachable through the public API.
    /* v8 ignore next -- unreachable defensive arm; the public guards make it so */
    if (view === undefined) return
    const generation = ++this.generation
    this.store.update((draft) => {
      draft.status = 'saving'
      draft.error = null
    })
    try {
      const response = await this.api.settings.mutate({
        ns: PROTECTED_PATHS_NS,
        ops: [{ op: 'set', path: ['paths'], value: next }],
        expectedRevision: view.revision,
      })
      if (generation !== this.generation) return
      if (!response.result.ok) throw new Error(response.result.error.message)
      this.accept(response.result.value, true)
    } catch (error) {
      if (generation !== this.generation) return
      this.fail(error)
    }
  }

  /** Stop in-flight responses from publishing after plugin disposal. */
  dispose(): void {
    this.generation += 1
    this.view = undefined
  }

  private accept(view: SettingsNamespaceView, writable: boolean): void {
    const value = view.value as { paths?: unknown } | null
    // The host schema guarantees string arrays; the defensive check keeps a
    // hostile wire value from reaching the UI as rendered garbage.
    const paths = Array.isArray(value?.paths) && value.paths.every(entry => typeof entry === 'string')
      ? value.paths
      : []
    this.view = view
    this.store.update((state) => {
      state.status = 'ready'
      state.error = null
      state.writable = writable
      state.paths = paths
      state.revision = view.revision
    })
  }

  private fail(error: unknown): void {
    this.store.update((state) => {
      state.status = 'error'
      state.error = error instanceof Error ? error.message : String(error)
    })
  }
}

/**
 * Refetch only after the row has opened once.
 * @param controller - protected-paths settings controller.
 */
export function refreshProtectedIfLoaded(controller: ProtectedPathsSettingsController): void {
  if (controller.store.getSnapshot().status === 'idle') return
  void controller.load()
}
