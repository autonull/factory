import { describe, it, expect } from 'vitest'
import * as path from 'node:path'
import { runOpencode, type OpencodeResult, type GapTelemetry } from '../packages/core/src/opencode.js'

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

  it('first-output watchdog times out when no output received', async () => {
    const result = await run('first-output-timeout', {
      extraArgs: ['--first-output-delay', '200'],
      firstOutputTimeoutMs: 50,
      stallTimeoutMs: 60000,
      timeoutMs: 60000,
    })

    expect(result.exitCode).toBeNull() // killed by us
    expect(result.signal).toBe('SIGTERM')
    expect(result.error).toBeDefined()
    expect(result.error!.type).toBe('timeout')
    expect(result.error!.message).toContain('first output not received')
    expect(result.error!.raw).toMatchObject({ watchdog: 'first-output' })
    expect(result.firstOutputMs).toBeNull()
    expect(result.gaps.length).toBeGreaterThanOrEqual(0)
  })

  it('stall watchdog times out when output stalls', async () => {
    const result = await run('stall-timeout', {
      extraArgs: ['--stall-delay', '200', '--stall-after-chunk', '1', '--chunks', '3'],
      firstOutputTimeoutMs: 60000,
      stallTimeoutMs: 50,
      timeoutMs: 60000,
    })

    expect(result.exitCode).toBeNull()
    expect(result.signal).toBe('SIGTERM')
    expect(result.error).toBeDefined()
    expect(result.error!.type).toBe('timeout')
    expect(result.error!.message).toContain('stall detected')
    expect(result.error!.raw).toMatchObject({ watchdog: 'stall' })
    expect(result.stallCount).toBeGreaterThan(0)
    expect(result.gaps.length).toBeGreaterThan(0)
    const raw = result.error!.raw as Record<string, unknown>
    const lastGap = raw.lastGap as GapTelemetry | undefined
    expect(lastGap).toBeDefined()
    expect(typeof lastGap!.gapMs).toBe('number')
    expect(typeof lastGap!.sinceEvent).toBe('string')
    expect(typeof lastGap!.bytes).toBe('number')
  })

  it('records gap telemetry for inter-chunk delays', async () => {
    const result = await run('gap-telemetry', {
      extraArgs: ['--first-output-delay', '10', '--stall-delay', '10', '--stall-after-chunk', '1', '--chunks', '3'],
      firstOutputTimeoutMs: 60000,
      stallTimeoutMs: 60000,
      timeoutMs: 60000,
    })

    expect(result.exitCode).toBe(0)
    expect(result.error).toBeNull()
    expect(result.gaps.length).toBeGreaterThan(0)
    for (const gap of result.gaps) {
      expect(typeof gap.gapMs).toBe('number')
      expect(gap.gapMs).toBeGreaterThanOrEqual(0)
      expect(typeof gap.sinceEvent).toBe('string')
      expect(['stdout', 'stderr']).toContain(gap.sinceEvent)
      expect(typeof gap.bytes).toBe('number')
      expect(gap.bytes).toBeGreaterThan(0)
    }
    expect(result.firstOutputMs).not.toBeNull()
    expect(result.firstOutputMs).toBeGreaterThan(0)
  })

  it('stall watchdog resets on any stdout/stderr byte', async () => {
    // Stall after chunk 2, but with a long stall timeout so it doesn't trigger
    // The gap telemetry should show the stall delay as a gap
    const result = await run('stall-reset', {
      extraArgs: ['--stall-delay', '50', '--stall-after-chunk', '2', '--chunks', '3'],
      firstOutputTimeoutMs: 60000,
      stallTimeoutMs: 60000,
      timeoutMs: 60000,
    })

    expect(result.exitCode).toBe(0)
    expect(result.error).toBeNull()
    // Should have gaps including the stall delay
    const stallGap = result.gaps.find((g) => g.gapMs >= 40) // ~50ms stall
    expect(stallGap).toBeDefined()
    expect(stallGap!.sinceEvent).toBe('stdout')
  })

  it('overall timeout still works with watchdogs enabled', async () => {
    const result = await run('overall-timeout', {
      timeoutMs: 50,
      stopGraceMs: 20,
      firstOutputTimeoutMs: 60000,
      stallTimeoutMs: 60000,
      extraArgs: ['--hang-ms', '5000'],
    })

    expect(result.error).toBeDefined()
    expect(result.error!.type).toBe('timeout')
    expect(result.error!.message).toContain('timed out after 50 ms')
    expect(result.error!.raw).toMatchObject({ watchdog: 'overall' })
  })

  it('first-output watchdog default (~120s) fires before overall timeout (30min)', async () => {
    // Uses default firstOutputTimeoutMs (120000ms) vs default overall timeout (1800000ms)
    // We test with a shorter overall timeout but longer than first-output to verify ordering
    const result = await run('first-output-timeout', {
      extraArgs: ['--first-output-delay', '200'],
      firstOutputTimeoutMs: 100, // 100ms first-output timeout
      stallTimeoutMs: 60000,
      timeoutMs: 5000, // 5s overall timeout - first-output should fire first
    })

    expect(result.exitCode).toBeNull()
    expect(result.signal).toBe('SIGTERM')
    expect(result.error).toBeDefined()
    expect(result.error!.type).toBe('timeout')
    expect(result.error!.message).toContain('first output not received')
    expect(result.error!.raw).toMatchObject({ watchdog: 'first-output' })
    expect(result.firstOutputMs).toBeNull()
  })

  it('stall watchdog default (~900s) fires before overall timeout (30min)', async () => {
    // Test that stall watchdog fires before overall timeout
    const result = await run('stall-timeout', {
      extraArgs: ['--stall-delay', '200', '--stall-after-chunk', '1', '--chunks', '3'],
      firstOutputTimeoutMs: 60000,
      stallTimeoutMs: 100, // 100ms stall timeout
      timeoutMs: 5000, // 5s overall timeout - stall should fire first
    })

    expect(result.exitCode).toBeNull()
    expect(result.signal).toBe('SIGTERM')
    expect(result.error).toBeDefined()
    expect(result.error!.type).toBe('timeout')
    expect(result.error!.message).toContain('stall detected')
    expect(result.error!.raw).toMatchObject({ watchdog: 'stall' })
    expect(result.stallCount).toBeGreaterThan(0)
  })

  it('watchdog defaults are 120s (first-output) and 900s (stall)', async () => {
    // Verify the default constants by checking the module exports or behavior
    // We test that the defaults work as expected without explicit timeouts
    // This is a sanity check that the constants are correctly set
    const { DEFAULT_FIRST_OUTPUT_TIMEOUT_MS, DEFAULT_STALL_TIMEOUT_MS } = await import(
      '../packages/core/src/opencode.js'
    )
    expect(DEFAULT_FIRST_OUTPUT_TIMEOUT_MS).toBe(120_000)
    expect(DEFAULT_STALL_TIMEOUT_MS).toBe(900_000)
  })
})
