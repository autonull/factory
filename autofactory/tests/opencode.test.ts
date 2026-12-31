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

  it('parses object token shape (input, output, reasoning, cache) from step_finish', async () => {
    const result = await run('step-finish test', { extraArgs: ['--step-finish', '--chunks', '2'] })

    expect(result.exitCode).toBe(0)
    expect(result.error).toBeNull()
    expect(result.tokens).toBeGreaterThan(0)
    expect(result.usd).toBeDefined()
    expect(typeof result.usd).toBe('number')
    expect(result.usd).toBeGreaterThan(0)

    const stepFinishLine = result.lines.find((l) => l.type === 'step_finish')
    expect(stepFinishLine).toBeDefined()
    const part = stepFinishLine!.part as Record<string, unknown>
    expect(part.tokens).toBeDefined()
    const tokens = part.tokens as Record<string, unknown>
    expect(typeof tokens.input).toBe('number')
    expect(typeof tokens.output).toBe('number')
    expect(typeof tokens.reasoning).toBe('number')
    expect(tokens.cache).toBeDefined()
    const cache = tokens.cache as Record<string, unknown>
    expect(typeof cache.read).toBe('number')
    expect(typeof cache.write).toBe('number')
    expect(typeof part.cost).toBe('number')
  })

  it('sums tokens from text deltas with object tokens and step_finish', async () => {
    const result = await run('object tokens', { extraArgs: ['--step-finish', '--chunks', '3'] })

    expect(result.exitCode).toBe(0)
    expect(result.tokens).toBeGreaterThan(0)

    const textLines = result.lines.filter((l) => l.type === 'text')
    let deltaTokenSum = 0
    for (const line of textLines) {
      const part = line.part as Record<string, unknown>
      if (part.tokens && typeof part.tokens === 'object') {
        const t = part.tokens as Record<string, unknown>
        if (typeof t.output === 'number') deltaTokenSum += t.output
      }
    }
    const stepFinishLine = result.lines.find((l) => l.type === 'step_finish')
    const sfPart = stepFinishLine!.part as Record<string, unknown>
    const sfTokens = sfPart.tokens as Record<string, unknown>
    const sfTokenSum =
      (sfTokens.input as number) +
      (sfTokens.output as number) +
      (sfTokens.reasoning as number) +
      ((sfTokens.cache as Record<string, unknown>).read as number) +
      ((sfTokens.cache as Record<string, unknown>).write as number)

    // Total tokens should include both delta outputs and step_finish aggregate
    expect(result.tokens).toBe(deltaTokenSum + sfTokenSum)
  })

  it('handles legacy numeric tokens (backward compatibility)', async () => {
    const result = await run('legacy tokens', { extraArgs: ['--chunks', '2'] })

    expect(result.exitCode).toBe(0)
    expect(result.tokens).toBeGreaterThan(0)
    expect(result.usd).toBeUndefined() // no cost in legacy format

    const textLines = result.lines.filter((l) => l.type === 'text')
    for (const line of textLines) {
      const part = line.part as Record<string, unknown>
      expect(typeof part.tokens).toBe('number')
    }
    expect(result.lines.some((l) => l.type === 'step_finish')).toBe(false)
  })
})
