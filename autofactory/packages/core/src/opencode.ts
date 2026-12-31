/*
opencode.ts — adapter for `opencode run --format json`.

Contract (recorded here; validated against a real `opencode` binary):

  opencode run --format json --model <m> [--session <id> | --fork] <prompt>
  cwd = repo.

  stdout is NDJSON. Observed line shapes from the real CLI:
    {"type":"step_start","timestamp":N,"sessionID":"ses_...","part":{"id","sessionID","messageID","type":"step-start"}}
    {"type":"error","timestamp":N,"sessionID":"...","error":{"type":"provider.quota|provider.no-route|...","message":"...","status":402,...}}
  Expected text-delta / done lines (per the opencode JSON stream, to be
  confirmed on a credited run):
    {"type":"text",...,"part":{"type":"text","text":"delta","tokens":5}}
    {"type":"done","sessionID":"..."}

  Text deltas are concatenated into `output`; `part.tokens` (or part.tokenCount)
  are summed into `tokens`; the first non-empty `sessionID` wins; non-zero
  exit => error. Session ids must start with "ses" (real CLI requirement).

Behaviour:
  - spawns `opencode` (or `binary`) with cwd = repo and passthrough env
  - onEvent callback receives every parsed line (live streaming)
  - timeout -> SIGTERM, then SIGKILL after stopGraceMs (default 3s)
  - AbortSignal support (SIGTERM then SIGKILL after grace)
  - error classification: not-found | timeout | killed | parse | provider | unknown
  - parse errors are recorded in parseErrors but do not fail a run by themselves
  - the promise always resolves; operational failures land in `error`
*/

import * as cp from 'node:child_process'

export interface OpencodeLine {
  type: string
  timestamp?: number
  sessionID?: string
  part?: unknown
  error?: unknown
  [key: string]: unknown
}

export interface OpencodeError {
  type: 'not-found' | 'timeout' | 'killed' | 'parse' | 'provider' | 'context' | 'unknown'
  message: string
  raw?: unknown
}

export interface GapTelemetry {
  gapMs: number
  sinceEvent: string
  bytes: number
}

export interface OpencodeResult {
  sessionID: string
  output: string
  tokens: number
  usd: number | undefined
  durationMs: number
  exitCode: number | null
  signal: string | null
  error: OpencodeError | null
  lines: OpencodeLine[]
  parseErrors: Array<{ line: string; message: string }>
  gaps: GapTelemetry[]
  firstOutputMs: number | null
  stallCount: number
}

export interface RunOpencodeOptions {
  model: string
  prompt: string
  cwd: string
  sessionId?: string
  fork?: boolean
  timeoutMs?: number
  stopGraceMs?: number
  binary?: string
  extraArgs?: string[]
  onEvent?: (line: OpencodeLine) => void
  signal?: AbortSignal
  env?: Record<string, string>
  firstOutputTimeoutMs?: number
  stallTimeoutMs?: number
}

const DEFAULT_BINARY = 'opencode'
const ENV_TIMEOUT_MS = Number(process.env.AUTOFACTORY_TIMEOUT_MS)
const DEFAULT_TIMEOUT_MS =
  Number.isFinite(ENV_TIMEOUT_MS) && ENV_TIMEOUT_MS > 0 ? ENV_TIMEOUT_MS : 1_800_000
const DEFAULT_STOP_GRACE_MS = 3_000

// Watchdog env vars (fire well before overall timeout)
const ENV_FIRST_OUTPUT_TIMEOUT_MS = Number(process.env.AUTOFACTORY_FIRST_OUTPUT_TIMEOUT_MS)
const DEFAULT_FIRST_OUTPUT_TIMEOUT_MS =
  Number.isFinite(ENV_FIRST_OUTPUT_TIMEOUT_MS) && ENV_FIRST_OUTPUT_TIMEOUT_MS > 0
    ? ENV_FIRST_OUTPUT_TIMEOUT_MS
    : 120_000 // 2 min default
const ENV_STALL_TIMEOUT_MS = Number(process.env.AUTOFACTORY_STALL_TIMEOUT_MS)
const DEFAULT_STALL_TIMEOUT_MS =
  Number.isFinite(ENV_STALL_TIMEOUT_MS) && ENV_STALL_TIMEOUT_MS > 0
    ? ENV_STALL_TIMEOUT_MS
    : 900_000 // 15 min default

export { DEFAULT_FIRST_OUTPUT_TIMEOUT_MS, DEFAULT_STALL_TIMEOUT_MS, DEFAULT_TIMEOUT_MS }

export function textOf(line: OpencodeLine): string | undefined {
  const part = line.part as Record<string, unknown> | undefined
  if (part) {
    if (typeof part.text === 'string') return part.text
    if (typeof part.content === 'string') return part.content
  }
  if (typeof line.text === 'string') return line.text
  if (typeof line.content === 'string') return line.content
  return undefined
}

interface TokenObject {
  input?: number
  output?: number
  reasoning?: number
  cache?: { read?: number; write?: number }
}

function sumTokenObject(obj: TokenObject | undefined): number {
  if (!obj || typeof obj !== 'object') return 0
  let sum = 0
  if (typeof obj.input === 'number') sum += obj.input
  if (typeof obj.output === 'number') sum += obj.output
  if (typeof obj.reasoning === 'number') sum += obj.reasoning
  if (obj.cache && typeof obj.cache === 'object') {
    if (typeof obj.cache.read === 'number') sum += obj.cache.read
    if (typeof obj.cache.write === 'number') sum += obj.cache.write
  }
  return sum
}

function tokensOf(line: OpencodeLine): number {
  const part = line.part as Record<string, unknown> | undefined
  let n: unknown = undefined
  if (part) {
    n = part.tokens ?? part.tokenCount
  }
  if (typeof n === 'number') return n
  if (n && typeof n === 'object') return sumTokenObject(n as TokenObject)
  const top = (line as unknown as { tokens?: unknown }).tokens
  if (typeof top === 'number') return top
  if (top && typeof top === 'object') return sumTokenObject(top as TokenObject)
  return 0
}

function costOf(line: OpencodeLine): number | undefined {
  const part = line.part as Record<string, unknown> | undefined
  if (!part) return undefined
  const c = part.cost
  if (typeof c === 'number' && Number.isFinite(c)) return c
  const top = (line as unknown as { cost?: unknown }).cost
  if (typeof top === 'number' && Number.isFinite(top)) return top
  return undefined
}

function errorMessage(errLine: OpencodeLine, exitCode: number | null): string {
  const err = errLine.error as Record<string, unknown> | undefined
  if (err && typeof err.message === 'string') return err.message
  if (exitCode && exitCode !== 0) return `opencode exited with ${exitCode}`
  return 'provider error'
}

const CONTEXT_LIMIT_PATTERNS = [
  /context/i,
  /too many tokens/i,
  /context_length_exceeded/i,
  /maximum context/i,
  /prompt is too long/i,
]

function classifyError(message: string): OpencodeError['type'] {
  if (CONTEXT_LIMIT_PATTERNS.some((re) => re.test(message))) return 'context'
  return 'provider'
}

export function runOpencode(options: RunOpencodeOptions): Promise<OpencodeResult> {
  return new Promise((resolve) => {
    const {
      model,
      prompt,
      cwd,
      sessionId,
      fork,
      timeoutMs = DEFAULT_TIMEOUT_MS,
      stopGraceMs = DEFAULT_STOP_GRACE_MS,
      binary = DEFAULT_BINARY,
      extraArgs = [],
      onEvent,
      signal,
      env,
      firstOutputTimeoutMs = DEFAULT_FIRST_OUTPUT_TIMEOUT_MS,
      stallTimeoutMs = DEFAULT_STALL_TIMEOUT_MS,
    } = options

    const args: string[] = ['run', '--format', 'json', '--model', model]
    if (fork) {
      args.push('--fork')
    } else if (sessionId) {
      args.push('--session', sessionId)
    }
    args.push(prompt)
    args.push(...extraArgs)

    const result: OpencodeResult = {
      sessionID: '',
      output: '',
      tokens: 0,
      usd: undefined,
      durationMs: 0,
      exitCode: null,
      signal: null,
      error: null,
      lines: [],
      parseErrors: [],
      gaps: [],
      firstOutputMs: null,
      stallCount: 0,
    }

    let buffer = ''
    let killedByUs = false
    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let firstOutputTimer: ReturnType<typeof setTimeout> | undefined
    let stallTimer: ReturnType<typeof setTimeout> | undefined
    const start = Date.now()
    let lastChunkTime = start
    let firstOutputReceived = false

    const recordGap = (sinceEvent: string, bytes: number): void => {
      const now = Date.now()
      const gapMs = now - lastChunkTime
      if (gapMs > 0) {
        result.gaps.push({ gapMs, sinceEvent, bytes })
      }
      lastChunkTime = now
    }

    const clearWatchdogs = (): void => {
      if (firstOutputTimer) {
        clearTimeout(firstOutputTimer)
        firstOutputTimer = undefined
      }
      if (stallTimer) {
        clearTimeout(stallTimer)
        stallTimer = undefined
      }
    }

    const triggerFirstOutputTimeout = (): void => {
      timedOut = true
      result.error = {
        type: 'timeout',
        message: `first output not received within ${firstOutputTimeoutMs} ms`,
        raw: { signal: null, watchdog: 'first-output', gaps: result.gaps },
      }
      stop('SIGTERM')
      setTimeout(hardStop, stopGraceMs)
    }

    const triggerStallTimeout = (): void => {
      result.stallCount++
      timedOut = true
      // Record a gap for the stall period (time since last chunk)
      const now = Date.now()
      const stallGapMs = now - lastChunkTime
      const stallGap: GapTelemetry = { gapMs: stallGapMs, sinceEvent: 'stall', bytes: 0 }
      result.gaps.push(stallGap)
      result.error = {
        type: 'timeout',
        message: `stall detected: no output for ${stallTimeoutMs} ms (stall #${result.stallCount})`,
        raw: {
          signal: null,
          watchdog: 'stall',
          stallCount: result.stallCount,
          lastGap: stallGap,
          gaps: result.gaps,
        },
      }
      stop('SIGTERM')
      setTimeout(hardStop, stopGraceMs)
    }

    const resetStallTimer = (): void => {
      if (stallTimer) {
        clearTimeout(stallTimer)
      }
      if (stallTimeoutMs > 0) {
        stallTimer = setTimeout(triggerStallTimeout, stallTimeoutMs)
        stallTimer.unref?.()
      }
    }

    const finish = (exitCode: number | null, signal: string | null): void => {
      clearWatchdogs()
      if (timer) {
        clearTimeout(timer)
      }
      result.exitCode = exitCode
      result.signal = signal
      result.durationMs = Date.now() - start
      if (result.error === null) {
        if (timedOut) {
          // error already set by watchdog
        } else if (killedByUs) {
          result.error = { type: 'killed', message: 'opencode was stopped', raw: { signal } }
        } else if (exitCode && exitCode !== 0) {
          const errLine = result.lines.find((l) => l.type === 'error')
          result.error = {
            type: errLine ? classifyError(errorMessage(errLine, exitCode)) : 'provider',
            message: errLine ? errorMessage(errLine, exitCode) : `opencode exited with ${exitCode}`,
            raw: errLine?.error ?? { exitCode },
          }
        } else if (typeof exitCode === 'number' && exitCode !== 0) {
          result.error = { type: 'unknown', message: `opencode exited with ${exitCode}`, raw: { exitCode } }
        }
      }
      resolve(result)
    }

    const stop = (sig: 'SIGTERM' | 'SIGKILL'): void => {
      try {
        child.kill(sig)
      } catch {
        // child already gone
      }
    }
    const hardStop = (): void => {
      timedOut = true
      stop('SIGKILL')
    }

    let child: cp.ChildProcess
    child = cp.spawn(binary, args, {
      cwd,
      env: { ...process.env, ...env },
    })

    const stdout = child.stdout!
    const stderr = child.stderr!

    const handleData = (chunk: Buffer, stream: 'stdout' | 'stderr'): void => {
      // Any byte resets the stall timer
      resetStallTimer()
      recordGap(stream, chunk.length)

      if (stream === 'stdout') {
        buffer += chunk.toString('utf8')
        let idx: number
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx)
          buffer = buffer.slice(idx + 1)
          if (!line.trim()) continue
          let parsed: OpencodeLine
          try {
            parsed = JSON.parse(line)
          } catch (err) {
            result.parseErrors.push({
              line,
              message: err instanceof Error ? err.message : String(err),
            })
            continue
          }
          result.lines.push(parsed)
          onEvent?.(parsed)
          if (!result.sessionID && parsed.sessionID) {
            result.sessionID = parsed.sessionID
          }
          const t = textOf(parsed)
          if (t) {
            if (!firstOutputReceived) {
              firstOutputReceived = true
              result.firstOutputMs = Date.now() - start
              if (firstOutputTimer) {
                clearTimeout(firstOutputTimer)
                firstOutputTimer = undefined
              }
            }
            result.output += t
          }
          result.tokens += tokensOf(parsed)
          const c = costOf(parsed)
          if (c !== undefined) result.usd = (result.usd ?? 0) + c
        }
      }
    }

    stdout.on('data', (chunk: Buffer) => handleData(chunk, 'stdout'))
    stderr.on('data', (chunk: Buffer) => handleData(chunk, 'stderr'))

    child.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') {
        result.error = {
          type: 'not-found',
          message: `cannot spawn opencode binary '${binary}' (ENOENT)`,
          raw: err,
        }
      } else {
        result.error = {
          type: 'unknown',
          message: `spawn error: ${err.message}`,
          raw: err,
        }
      }
      finish(-1, null)
    })
    child.on('close', (code: number | null, sig: string | null) => {
      // flush any final line without a trailing newline
      if (buffer.trim()) {
        try {
          const parsed = JSON.parse(buffer) as OpencodeLine
          result.lines.push(parsed)
          onEvent?.(parsed)
          if (!result.sessionID && parsed.sessionID) result.sessionID = parsed.sessionID
          const t = textOf(parsed)
          if (t) {
            if (!firstOutputReceived) {
              firstOutputReceived = true
              result.firstOutputMs = Date.now() - start
            }
            result.output += t
          }
          result.tokens += tokensOf(parsed)
          const c = costOf(parsed)
          if (c !== undefined) result.usd = (result.usd ?? 0) + c
        } catch {
          // ignore trailing non-JSON
        }
        buffer = ''
      }
      finish(code ?? null, sig ?? null)
    })

    // Overall timeout (existing behavior)
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true
        result.error = {
          type: 'timeout',
          message: `opencode timed out after ${timeoutMs} ms`,
          raw: { signal, watchdog: 'overall', gaps: result.gaps },
        }
        stop('SIGTERM')
        setTimeout(hardStop, stopGraceMs)
      }, timeoutMs)
      timer.unref?.()
    }

    // First-output watchdog
    if (firstOutputTimeoutMs > 0) {
      firstOutputTimer = setTimeout(triggerFirstOutputTimeout, firstOutputTimeoutMs)
      firstOutputTimer.unref?.()
    }

    // Stall watchdog - starts after first output or immediately
    resetStallTimer()

    if (signal) {
      const onAbort = (): void => {
        killedByUs = true
        stop('SIGTERM')
        setTimeout(() => stop('SIGKILL'), stopGraceMs)
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}
