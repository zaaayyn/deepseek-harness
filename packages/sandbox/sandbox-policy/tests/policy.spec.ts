/**
 * Tests for the sandbox-policy home: the deployment default (mode +
 * workspaceRoot) the service exposes, and the per-session `sandbox/mode`
 * override kit (fold + write path) every enforcing capability reads.
 */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { SettingsProvider } from '@deepseek-ai/dsh-settings'
import type { SettingsNamespace } from '@deepseek-ai/dsh-settings'
import SandboxPolicyService, {
  PROTECTED_PATHS_SETTINGS_NAMESPACE, SANDBOX_MODES, effectiveSandboxMode, setSandboxMode,
} from '@deepseek-ai/dsh-sandbox-policy'
import SystemPrompt, { renderContextSnapshot, renderPrompt } from '@deepseek-ai/dsh-system-prompt'

async function mounted(config: {
  mode?: 'read-only' | 'workspace-write' | 'danger-full-access'
  workspaceRoot?: string
  protectedPaths?: string[]
} = {}) {
  const ctx = new Context()
  await ctx.plugin(SandboxPolicyService, config)
  return ctx
}

function session(id: string, cwd?: string): Session {
  const sessionId = SessionId(id)
  return Session.create(sessionId, undefined, {
    version: 0,
    id: sessionId,
    createdAt: 0,
    ...cwd === undefined ? {} : { cwd },
  })
}

function agentFor(activeSession: Session): Agent {
  return { session: activeSession } as unknown as Agent
}

async function policyContext(ctx: Context, activeSession: Session): Promise<string | undefined> {
  return (await ctx.systemPrompt.assemble({ agent: agentFor(activeSession) }))
    .contexts.find(context => context.name === 'sandbox:policy')?.text
}

describe('SandboxPolicyService', () => {
  it('defaults to read-only under the process cwd', async () => {
    const ctx = await mounted()
    expect(ctx.sandboxPolicy.defaultMode).toBe('read-only')
    expect(ctx.sandboxPolicy.workspaceRoot).toBe(resolve(process.cwd()))
  })

  it('carries a configured mode and resolves the workspace root absolute', async () => {
    const ctx = await mounted({ mode: 'workspace-write', workspaceRoot: '/ws/../ws/./sub' })
    expect(ctx.sandboxPolicy.defaultMode).toBe('workspace-write')
    expect(ctx.sandboxPolicy.workspaceRoot).toBe(resolve('/ws/../ws/./sub'))
  })

  it('resolves the deployment policy for an agentless call', async () => {
    const ctx = await mounted({ mode: 'workspace-write', workspaceRoot: '/fallback' })
    expect(ctx.sandboxPolicy.resolve()).toEqual({
      mode: 'workspace-write',
      workspaceRoot: resolve('/fallback'),
    })
  })

  it('resolves each session mode and cwd together without changing the fallback', async () => {
    const ctx = await mounted({ mode: 'workspace-write', workspaceRoot: '/fallback' })
    const first = session('sess-first', '/projects/first')
    const second = session('sess-second', '/projects/second')
    setSandboxMode(second, 'read-only')

    expect(ctx.sandboxPolicy.resolve({ session: first })).toEqual({
      mode: 'workspace-write',
      workspaceRoot: resolve('/projects/first'),
      sessionId: 'sess-first',
    })
    expect(ctx.sandboxPolicy.resolve({ session: second })).toEqual({
      mode: 'read-only',
      workspaceRoot: resolve('/projects/second'),
      sessionId: 'sess-second',
    })
    expect(ctx.sandboxPolicy.overrideOf(first)).toBeUndefined()
    expect(ctx.sandboxPolicy.overrideOf(second)).toBe('read-only')
    expect(ctx.sandboxPolicy.resolve()).toEqual({
      mode: 'workspace-write',
      workspaceRoot: resolve('/fallback'),
    })
  })

  it.skipIf(process.platform === 'win32')('resolves a symlink-sensitive session cwd with POSIX component semantics', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-policy-cwd-'))
    try {
      const lexical = join(root, 'lexical')
      const physical = join(root, 'physical')
      const child = join(physical, 'child')
      mkdirSync(lexical)
      mkdirSync(child, { recursive: true })
      const link = join(lexical, 'link')
      symlinkSync(child, link, 'dir')
      const cwd = `${link}${sep}..`
      const ctx = await mounted({ mode: 'workspace-write', workspaceRoot: '/fallback' })

      expect(ctx.sandboxPolicy.resolve({ session: session('sess-symlink-parent', cwd) })).toEqual({
        mode: 'workspace-write',
        workspaceRoot: realpathSync.native(physical),
        sessionId: 'sess-symlink-parent',
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('lets an approved mode outrank the session mode while retaining its root', async () => {
    const ctx = await mounted({ workspaceRoot: '/fallback' })
    const active = session('sess-approved', '/projects/approved')
    setSandboxMode(active, 'read-only')
    expect(ctx.sandboxPolicy.resolve({ session: active, mode: 'danger-full-access' })).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve('/projects/approved'),
      sessionId: 'sess-approved',
    })
  })

  it('uses the configured root when a session has no cwd', async () => {
    const ctx = await mounted({ workspaceRoot: '/fallback' })
    expect(ctx.sandboxPolicy.resolve({ session: session('sess-no-cwd') }).workspaceRoot).toBe(resolve('/fallback'))
  })

  it('carries no protectedPaths when the deployment protects nothing (absent, not empty)', async () => {
    const ctx = await mounted({ mode: 'danger-full-access' })
    expect('protectedPaths' in ctx.sandboxPolicy.resolve()).toBe(false)
    expect(ctx.sandboxPolicy.protectedPaths).toEqual([])
  })

  it('resolves configured protected roots to canonical absolutes on every resolve', async () => {
    const ctx = await mounted({ mode: 'danger-full-access', protectedPaths: ['/vault/../vault/./docs', '/keep'] })
    expect(ctx.sandboxPolicy.protectedPaths).toEqual([resolve('/vault/docs'), resolve('/keep')])
    expect(ctx.sandboxPolicy.resolve()).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve(process.cwd()),
      protectedPaths: [resolve('/vault/docs'), resolve('/keep')],
    })
    expect(ctx.sandboxPolicy.resolve({ session: session('sess-protected', '/projects/current') })).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve('/projects/current'),
      protectedPaths: [resolve('/vault/docs'), resolve('/keep')],
      sessionId: 'sess-protected',
    })
  })

  it('an approved mode override retains the protected roots', async () => {
    const ctx = await mounted({ mode: 'read-only', protectedPaths: ['/keep'] })
    const active = session('sess-protected-esc', '/projects/current')
    expect(ctx.sandboxPolicy.resolve({ session: active, mode: 'danger-full-access' })).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve('/projects/current'),
      protectedPaths: [resolve('/keep')],
      sessionId: 'sess-protected-esc',
    })
  })

  it('rejects a mode outside the closed vocabulary at load', async () => {
    const ctx = new Context()
    // schemastery rejects the union violation when the plugin loads.
    await expect(ctx.plugin(SandboxPolicyService, { mode: 'yolo' as never })).rejects.toThrow()
  })

  it('disposes the service and context contribution from a child fiber (HMR safety)', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    const fiber = await ctx.plugin(SandboxPolicyService, {})
    expect(ctx.sandboxPolicy).toBeDefined()
    expect(await policyContext(ctx, session('sess-hmr'))).toContain('read-only')
    await fiber.dispose()
    expect(ctx.get('sandboxPolicy')).toBeUndefined()
    expect((await ctx.systemPrompt.assemble()).contexts.find(context => context.name === 'sandbox:policy')).toBeUndefined()
  })
})

describe('sandbox:policy request context', () => {
  async function promptMounted(config: {
    mode?: 'read-only' | 'workspace-write' | 'danger-full-access'
    workspaceRoot?: string
    protectedPaths?: string[]
  } = {}): Promise<Context> {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(SandboxPolicyService, config)
    return ctx
  }

  it.each(['read-only', 'workspace-write', 'danger-full-access'] as const)('renders the exact %s policy without a capability inventory', async (mode) => {
    const ctx = await promptMounted({ mode, workspaceRoot: '/fallback' })
    const workspaceRoot = resolve('/projects/current')
    const expected = {
      'read-only': 'Current DSH file policy: read-only. Any available operation enforced by the DSH file sandbox cannot modify files in the standing mode. Do not refuse a required modification from this policy alone: try an available tool normally and follow any denial and escalation guidance it returns.',
      'workspace-write': `Current DSH file policy: workspace-write. Any available operation enforced by the DSH file sandbox may modify files under the session workspace: ${JSON.stringify(workspaceRoot)}. Some platform temporary areas may also be writable.`,
      'danger-full-access': 'Current DSH file policy: danger-full-access. The DSH file sandbox does not restrict file modifications by available operations.',
    } as const

    expect(await policyContext(ctx, session(`sess-${mode}`, '/projects/../projects/current'))).toBe(expected[mode])
  })

  it('appends the exact protected-paths clause in every mode once configured', async () => {
    const protectedRoots = [resolve('/keep/docs')]
    const suffix = ` The following paths are protected and cannot be modified by any available operation in any mode, including an approved sandbox escalation: ${JSON.stringify(protectedRoots)}.`
    for (const mode of ['read-only', 'workspace-write', 'danger-full-access'] as const) {
      const ctx = await promptMounted({ mode, protectedPaths: ['/keep/docs'] })
      const rendered = await policyContext(ctx, session(`sess-protected-${mode}`, '/projects/current'))
      expect(rendered?.endsWith(suffix)).toBe(true)
      expect(rendered).toContain(JSON.stringify(protectedRoots))
    }
    const danger = await policyContext(await promptMounted({ mode: 'danger-full-access', protectedPaths: ['/keep/docs'] }), session('sess-protected', '/projects/current'))
    expect(danger).toBe(
      'Current DSH file policy: danger-full-access. The DSH file sandbox does not restrict file modifications by available operations.'
      + suffix,
    )
  })

  it('keeps the complete rendered prompt byte-stable across TMPDIR changes', async () => {
    const ctx = await promptMounted({ mode: 'workspace-write' })
    const active = session('sess-tmpdir-stability', '/projects/current')
    const previous = process.env.TMPDIR
    try {
      process.env.TMPDIR = '/tmp/first-host-temp'
      const firstAssembly = await ctx.systemPrompt.assemble({ agent: agentFor(active) })
      const firstPrompt = renderPrompt(firstAssembly)
      const firstContext = renderContextSnapshot(firstAssembly)
      process.env.TMPDIR = '/tmp/second-host-temp'
      const secondAssembly = await ctx.systemPrompt.assemble({ agent: agentFor(active) })
      expect(renderPrompt(secondAssembly)).toBe(firstPrompt)
      expect(renderContextSnapshot(secondAssembly)).toBe(firstContext)
      expect(firstContext).not.toContain('host-temp')
    } finally {
      if (previous === undefined) delete process.env.TMPDIR
      else process.env.TMPDIR = previous
    }
  })

  it('reflects the latest durable switch on the next assembly and stays byte-stable otherwise', async () => {
    const ctx = await promptMounted()
    const active = session('sess-switch', '/projects/current')
    const first = await policyContext(ctx, active)
    expect(await policyContext(ctx, active)).toBe(first)

    setSandboxMode(active, 'danger-full-access')
    const danger = await policyContext(ctx, active)
    expect(danger).toBe('Current DSH file policy: danger-full-access. The DSH file sandbox does not restrict file modifications by available operations.')
    expect(await policyContext(ctx, active)).toBe(danger)

    setSandboxMode(active, 'workspace-write')
    expect(await policyContext(ctx, active)).toBe(`Current DSH file policy: workspace-write. Any available operation enforced by the DSH file sandbox may modify files under the session workspace: ${JSON.stringify(resolve('/projects/current'))}. Some platform temporary areas may also be writable.`)
  })

  it('reconstructs resumed policy from the session log and omits diagnostics without an agent', async () => {
    const active = session('sess-resume', '/projects/current')
    setSandboxMode(active, 'workspace-write')
    const resumed = Session.create(active.id, active.events, active.header)
    const ctx = await promptMounted({ mode: 'read-only' })

    expect(await policyContext(ctx, resumed)).toContain('workspace-write')
    expect((await ctx.systemPrompt.assemble()).contexts.find(context => context.name === 'sandbox:policy')?.text).toBe('')
  })
})

describe('runtime-managed protected paths (the settings section)', () => {
  /** Writable memory provider for the settings-section lifecycle specs. */
  class MemorySettings extends SettingsProvider {
    readonly doc: Record<string, unknown> = {}
    readonly writable = true

    protected load(): Promise<Record<string, unknown>> {
      return Promise.resolve(structuredClone(this.doc))
    }

    protected persist(ns: SettingsNamespace, section: Record<string, unknown>): Promise<void> {
      this.doc[ns] = structuredClone(section)
      return Promise.resolve()
    }
  }

  async function mountedWithSettings(config: { mode?: 'read-only' | 'workspace-write' | 'danger-full-access'; protectedPaths?: string[] } = {}) {
    const ctx = new Context()
    await ctx.plugin(MemorySettings)
    await ctx.plugin(SandboxPolicyService, config)
    return ctx
  }

  it('registers the namespace and unions the deployment baseline with the settings section, deduplicated by canonical identity', async () => {
    const ctx = await mountedWithSettings({ mode: 'danger-full-access', protectedPaths: ['/vault'] })
    expect(ctx.sandboxPolicy.resolve()).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve(process.cwd()),
      protectedPaths: [resolve('/vault')],
    })
    expect(ctx.settings.describe().map(view => String(view.ns))).toContain('protected-paths')

    // '/vault/../vault' canonicalizes to the baseline root and dedupes; the
    // union keeps the deployment-locked root even though the user section
    // replaced the namespace value wholesale.
    await ctx.settings.update(PROTECTED_PATHS_SETTINGS_NAMESPACE, { paths: ['/docs', '/vault/../vault', '/keep'] })
    expect(ctx.sandboxPolicy.resolve()).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve(process.cwd()),
      protectedPaths: [resolve('/vault'), resolve('/docs'), resolve('/keep')],
    })
    expect(ctx.sandboxPolicy.resolve({ session: session('sess-settings', '/projects/current') })).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve('/projects/current'),
      protectedPaths: [resolve('/vault'), resolve('/docs'), resolve('/keep')],
      sessionId: 'sess-settings',
    })
  })

  it('a user section can add protected roots but never remove a deployment-locked one', async () => {
    const ctx = await mountedWithSettings({ mode: 'danger-full-access', protectedPaths: ['/vault'] })
    await ctx.settings.update(PROTECTED_PATHS_SETTINGS_NAMESPACE, { paths: ['/docs'] })
    expect(ctx.sandboxPolicy.resolve().protectedPaths).toEqual([resolve('/vault'), resolve('/docs')])
    await ctx.settings.update(PROTECTED_PATHS_SETTINGS_NAMESPACE, { paths: [] })
    expect(ctx.sandboxPolicy.resolve().protectedPaths).toEqual([resolve('/vault')])
  })

  it('renders the merged protected list in the sandbox:policy context', async () => {
    const ctx = await mountedWithSettings({ mode: 'danger-full-access' })
    await ctx.plugin(SystemPrompt)
    await ctx.settings.update(PROTECTED_PATHS_SETTINGS_NAMESPACE, { paths: ['/keep/docs'] })
    const rendered = await policyContext(ctx, session('sess-settings-context', '/projects/current'))
    expect(rendered).toContain(JSON.stringify([resolve('/keep/docs')]))
  })

  it('falls back to the deployment baseline when no settings provider is composed', async () => {
    const ctx = await mounted({ mode: 'danger-full-access', protectedPaths: ['/vault'] })
    expect(ctx.sandboxPolicy.resolve()).toEqual({
      mode: 'danger-full-access',
      workspaceRoot: resolve(process.cwd()),
      protectedPaths: [resolve('/vault')],
    })
  })

  it('disposes the namespace registration with the owning fiber (HMR safety)', async () => {
    const ctx = new Context()
    await ctx.plugin(MemorySettings)
    const fiber = await ctx.plugin(SandboxPolicyService, {})
    expect(ctx.settings.describe().map(view => String(view.ns))).toContain('protected-paths')
    await fiber.dispose()
    expect(ctx.settings.describe().map(view => String(view.ns))).not.toContain('protected-paths')
  })
})

describe('the sandbox/mode session kit', () => {
  it('SANDBOX_MODES lists every mode for advertisement and validation', () => {
    expect(SANDBOX_MODES).toEqual(['read-only', 'workspace-write', 'danger-full-access'])
  })

  it('effectiveSandboxMode folds to the last switch, or undefined without one', () => {
    const session = Session.create(SessionId('sess-fold'))
    expect(effectiveSandboxMode(session.events)).toBeUndefined()
    setSandboxMode(session, 'workspace-write')
    setSandboxMode(session, 'read-only')
    expect(effectiveSandboxMode(session.events)).toBe('read-only')
  })

  it('setSandboxMode appends exactly one sandbox/mode event per switch', () => {
    const session = Session.create(SessionId('sess-write'))
    setSandboxMode(session, 'danger-full-access')
    const modeEvents = session.events.filter(e => e.type === 'sandbox/mode')
    expect(modeEvents).toHaveLength(1)
    expect(modeEvents[0]?.data).toEqual({ mode: 'danger-full-access' })
  })
})
