import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { apply } from '../src/invariant.ts'

describe('ui-local-dev-plugins invariant companion', () => {
  it('registers the package name and returns a disposer', async () => {
    const ctx = new Context()
    let registered = ''
    let disposed = false
    ctx.provide('invariants', {
      register: (name: string) => {
        registered = name
        return () => { disposed = true }
      },
    } as never)
    const disposer = await apply(ctx as never)
    expect(registered).toBe('@deepseek-ai/dsh-client-ui-local-dev-plugins')
    disposer()
    expect(disposed).toBe(true)
  })
})
