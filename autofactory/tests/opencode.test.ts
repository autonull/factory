import { describe, it, expect } from 'vitest'
import * as path from 'node:path'
import { runOpencode, type OpencodeResult } from '../packages/core/src/opencode.js'

const FIXTURE = path.join(process.cwd(), 'tests/fixtures/fake-opencode.mjs')

type RunExtra = Omit<Parameters<typeof runOpencode>[0], 'model' | 'prompt' | 'cwd'>

const run = (prompt: string, extra: RunExtra = {}): Promise<OpencodeResult> =>
  runOpencode(
    Object.assign({ binary: FIXTURE, model: 'fake/model', prompt, cwd: process.cwd() }, extra),
  )

describe('opencode adapter (fake binary)', () => {
  it('streams text deltas, session id, tokens and done line', async () => {
    const lines: string[] = []
    const result = await run('hello fake', { onEvent: (line) => lines.push(line.type) })

    expect(result.exitCode).toBe(0)
    expect(result.signal).toBeNull()
    expect(result.error).toBeNull()
    expect(result.sessionID).toMatch(/^ses-fake-/)
    expect(result.output).toBe('fake-opencode reply to: hello fake')
    expect(result.tokens).toBeGreaterThan(0)
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
    expect(lines).toEqual(expect.arrayContaining(['step_start', 'text', 'done']))
    expect(
      result.lines.some((l) => l.type === 'step_start' && l.sessionID === result.sessionID),
    ).toBe(true)
  })

  it('continues the given session', async () => {
    const first = await run('one')
    const second = await run('two', { sessionId: first.sessionID })
    expect(second.sessionID).toBe(first.sessionID)
    expect(second.output).toBe('fake-opencode reply to: two')
  })

  it('fork creates a new session id', async () => {
    const first = await run('one')
    const second = await run('two', { fork: true })
    expect(second.sessionID).not.toBe(first.sessionID)
    expect(second.sessionID).toMatch(/^ses-fake-/)
  })

  it('session id without "ses" prefix is a provider error', async () => {
    const result = await run('nope', { sessionId: 'not-a-session' })
    expect(result.exitCode).toBe(1)
    expect(result.error).toMatchObject({ type: 'provider' })
  })

  it('missing binary is a not-found error', async () => {
    const result = await run('x', { binary: '/nonexistent/opencode' })
    expect(result.exitCode).toBe(-1)
    expect(result.error).toMatchObject({ type: 'not-found' })
  })

  it('timeout kills the process and reports timeout', async () => {
    const result = await run('hang', {
      timeoutMs: 50,
      stopGraceMs: 20,
      extraArgs: ['--hang-ms', '5000'],
    })
    expect(result.error).toMatchObject({ type: 'timeout' })
    expect(result.signal).toBe('SIGTERM')
  })

  it('abort signal stops the process', async () => {
    const controller = new AbortController()
    const promise = run('hang', {
      signal: controller.signal,
      timeoutMs: 60000,
      extraArgs: ['--hang-ms', '5000'],
    })
    setTimeout(() => controller.abort(), 50)
    const result = await promise
    expect(result.error).toMatchObject({ type: 'killed' })
    expect(result.signal).toBe('SIGTERM')
  })

  it('invalid JSON line goes to parseErrors, output still complete', async () => {
    const result = await run('parse-me', {
      extraArgs: ['--bad-line', '--chunks', '2'],
    })
    expect(result.exitCode).toBe(0)
    expect(result.error).toBeNull()
    expect(result.parseErrors.length).toBe(1)
    expect(result.output).toBe('fake-opencode reply to: parse-me')
    expect(result.lines.some((l) => l.type === 'text')).toBe(true)
    expect(result.lines.some((l) => l.type === 'done')).toBe(true)
  })
})
