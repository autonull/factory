#!/usr/bin/env node
import * as fs from 'node:fs'
import * as path from 'node:path'

/*
 * tests/fixtures/fake-opencode.mjs
 *
 * Stand-in for the `opencode` binary while no credited model is available in
 * this environment. Mimics `opencode run --format json` NDJSON output so
 * packages/core/src/opencode.ts can be tested without an LM call.
 *
 * Flags:
 *   --format json    accepted, ignored
 *   --model <m>      accepted, ignored
 *   --session <id> | -s <id>   session to continue (must start with "ses",
 *                             like the real CLI, or it errors)
 *   --fork           create a new session
 *   --fail           emit an error line and exit 1 (provider error)
 *   --hang-ms <n>    never exit (for timeout tests)
 *   --bad-line       emit one invalid JSON line first (parse-error test)
 *   --chunks <n>     split the response into this many text deltas (default 3)
 *
 * Positional args: the prompt.
 *
 * Emitted lines:
 *   {"type":"step_start","timestamp":N,"sessionID":"ses-fake-...","part":{"type":"step-start"}}
 *   {"type":"text","timestamp":N,"sessionID":"...","part":{"type":"text","text":"chunk","tokens":n}}
 *   {"type":"done","timestamp":N,"sessionID":"..."}
 *   {"type":"error","timestamp":N,"sessionID":"...","error":{"type":"provider.quota","message":"..."}}
 */

const args = process.argv.slice(2)

let sessionId = undefined
let fork = false
let fail = false
let hangMs = undefined
let badLine = false
let chunks = 3
let failCount = 0
let failState = './fail-state.json'
let tickPlans = []
let claimComplete = false
let contextErrorCount = 0
let contextErrorState = './context-error-state.json'
let untickPlan = undefined
let removePlanItem = undefined
let deleteFile = undefined
let removeTestCase = undefined
let stepFinish = false
let firstOutputDelay = 0
let stallDelay = 0
let stallAfterChunk = 0
const promptParts = []

for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--format' || a === '--model') {
    i++ // consume value
  } else if (a === '--session' || a === '-s') {
    sessionId = args[++i]
  } else if (a === '--fork') {
    fork = true
  } else if (a === '--fail') {
    fail = true
  } else if (a === '--fail-count') {
    failCount = Math.max(0, Number(args[++i]) || 0)
  } else if (a === '--fail-state') {
    failState = args[++i]
  } else if (a === '--tick-plan') {
    tickPlans.push(args[++i])
  } else if (a === '--claim-complete') {
    claimComplete = true
  } else if (a === '--context-error') {
    contextErrorCount = Math.max(0, Number(args[++i]) || 1)
  } else if (a === '--context-error-state') {
    contextErrorState = args[++i]
  } else if (a === '--untick-plan') {
    untickPlan = args[++i]
  } else if (a === '--remove-plan-item') {
    removePlanItem = args[++i]
  } else if (a === '--delete-file') {
    deleteFile = args[++i]
  } else if (a === '--remove-test-case') {
    removeTestCase = args[++i]
  } else if (a === '--hang-ms') {
    hangMs = Number(args[++i])
  } else if (a === '--bad-line') {
    badLine = true
  } else if (a === '--chunks') {
    chunks = Math.max(1, Number(args[++i]) || 3)
  } else if (a === '--step-finish') {
    stepFinish = true
  } else if (a === '--first-output-delay') {
    firstOutputDelay = Number(args[++i]) || 0
  } else if (a === '--stall-delay') {
    stallDelay = Number(args[++i]) || 0
  } else if (a === '--stall-after-chunk') {
    stallAfterChunk = Number(args[++i]) || 0
  } else {
    promptParts.push(a)
  }
}

// --fail-count / --fail-state: fail the first `failCount` invocations, then
// succeed. The count is persisted in --fail-state so retry attempts (separate
// processes) share it.
let forcedFail = fail
if (!forcedFail && failCount > 0) {
  let count = 0
  try {
    count = Number(JSON.parse(fs.readFileSync(failState, 'utf8')).count || 0)
  } catch {
    count = 0
  }
  if (count < failCount) {
    forcedFail = true
    try {
      fs.mkdirSync(path.dirname(failState) || '.', { recursive: true })
      fs.writeFileSync(failState, JSON.stringify({ count: count + 1 }), 'utf8')
    } catch {
      // best effort
    }
  } else {
    try {
      fs.writeFileSync(failState, JSON.stringify({ count }), 'utf8')
    } catch {
      // best effort
    }
  }
}

// --tick-plan <path>: simulate the LM ticking the first unchecked box in the
// plan file, so a continue-plan-loop can reach completion in tests.
// Multiple --tick-plan flags are supported; each ticks its respective file.
for (const tickPlan of tickPlans) {
  try {
    const text = fs.readFileSync(tickPlan, 'utf8')
    const ticked = text.replace(/^- (\s*)\[ \]/m, '- $1[x]')
    if (ticked !== text) {
      fs.writeFileSync(tickPlan, ticked, 'utf8')
    }
  } catch {
    // best effort
  }
}

// --context-error / --context-error-state: fail the first `contextErrorCount`
// invocations with a context-limit error, then succeed.
let forcedContextError = false
if (!forcedFail && contextErrorCount > 0) {
  let count = 0
  try {
    count = Number(JSON.parse(fs.readFileSync(contextErrorState, 'utf8')).count || 0)
  } catch {
    count = 0
  }
  if (count < contextErrorCount) {
    forcedContextError = true
    try {
      fs.mkdirSync(path.dirname(contextErrorState) || '.', { recursive: true })
      fs.writeFileSync(contextErrorState, JSON.stringify({ count: count + 1 }), 'utf8')
    } catch {
      // best effort
    }
  } else {
    try {
      fs.writeFileSync(contextErrorState, JSON.stringify({ count }), 'utf8')
    } catch {
      // best effort
    }
  }
}

// --untick-plan <path>: uncheck the first checked box (guard violation)
if (untickPlan) {
  try {
    const text = fs.readFileSync(untickPlan, 'utf8')
    const unticked = text.replace(/^- (\s*)\[x\]/m, '- $1[ ]')
    if (unticked !== text) {
      fs.writeFileSync(untickPlan, unticked, 'utf8')
    }
  } catch {
    // best effort
  }
}

// --remove-plan-item <path>: remove the first unchecked item line (guard violation)
if (removePlanItem) {
  try {
    const lines = fs.readFileSync(removePlanItem, 'utf8').split(/\r?\n/)
    const idx = lines.findIndex((l) => /^\s*[-*]\s+\[\s\]/.test(l))
    if (idx >= 0) {
      lines.splice(idx, 1)
      fs.writeFileSync(removePlanItem, lines.join('\n'), 'utf8')
    }
  } catch {
    // best effort
  }
}

// --delete-file <path>: delete the given file (guard violation)
if (deleteFile) {
  try {
    fs.unlinkSync(deleteFile)
  } catch {
    // best effort
  }
}

// --remove-test-case <path>: remove the first it(/test( from the given file (guard violation)
if (removeTestCase) {
  try {
    const text = fs.readFileSync(removeTestCase, 'utf8')
    const modified = text.replace(/\b(it|test)\s*\([^)]*\)\s*=>?\s*\{?[\s\S]*?^\s*\}/m, '')
    if (modified !== text) {
      fs.writeFileSync(removeTestCase, modified, 'utf8')
    }
  } catch {
    // best effort
  }
}

// mimic the real CLI: the `run` subcommand is dispatched before flag parsing
if (promptParts[0] === 'run') promptParts.shift()
const prompt = promptParts.join(' ')
const now = () => Date.now()

const write = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

if (sessionId && !/^ses/.test(sessionId)) {
  write({ type: 'error', timestamp: now(), sessionID: '', error: { type: 'unknown', message: 'Expected a string starting with "ses"' } })
  process.exit(1)
}

const sid = sessionId ?? `ses-fake-${Math.random().toString(16).slice(2)}`

if (badLine) {
  process.stdout.write('not json at all\n')
}

async function runWithDelays() {
  write({ type: 'step_start', timestamp: now(), sessionID: sid, part: { id: 'prt-fake', sessionID: sid, messageID: 'msg-fake', type: 'step-start' } })

  if (forcedFail || forcedContextError || hangMs) {
    // These cases don't use delays
    if (forcedFail) {
      write({ type: 'error', timestamp: now(), sessionID: sid, error: { type: 'provider.quota', message: 'Add credits to continue, or switch to a free model', status: 402 } })
      process.exit(1)
    }
    if (forcedContextError) {
      write({ type: 'error', timestamp: now(), sessionID: sid, error: { type: 'context_length_exceeded', message: 'maximum context length exceeded', status: 400 } })
      process.exit(1)
    }
    if (hangMs) {
      setTimeout(() => {}, hangMs)
      return
    }
  }

  const response = claimComplete
    ? 'Plan complete! All checkboxes are ticked. pnpm verify passes.'
    : `fake-opencode reply to: ${prompt}`
  const step = Math.max(1, Math.ceil(response.length / chunks))
  let totalInput = 0
  let totalOutput = 0
  let totalReasoning = 0
  let totalCacheRead = 0
  let totalCacheWrite = 0
  let chunkIndex = 0

  // First output delay
  if (firstOutputDelay > 0) {
    await sleep(firstOutputDelay)
  }

  for (let i = 0; i < response.length; i += step) {
    const chunk = response.slice(i, i + step)
    const chunkTokens = Math.max(1, Math.floor(chunk.length / 4))
    totalOutput += chunkTokens

    // Stall delay after specific chunk
    if (stallDelay > 0 && stallAfterChunk > 0 && chunkIndex === stallAfterChunk - 1) {
      await sleep(stallDelay)
    }

    if (stepFinish) {
      write({
        type: 'text',
        timestamp: now(),
        sessionID: sid,
        part: {
          type: 'text',
          text: chunk,
          tokens: {
            input: 0,
            output: chunkTokens,
            reasoning: 0,
            cache: { read: 0, write: 0 },
          },
        },
      })
    } else {
      write({ type: 'text', timestamp: now(), sessionID: sid, part: { type: 'text', text: chunk, tokens: chunkTokens } })
    }
    chunkIndex++
  }

  if (stepFinish) {
    totalInput = Math.floor(response.length / 4)
    totalReasoning = Math.floor(response.length / 8)
    totalCacheRead = Math.floor(response.length / 16)
    totalCacheWrite = Math.floor(response.length / 32)
    const totalTokens = totalInput + totalOutput + totalReasoning + totalCacheRead + totalCacheWrite
    const costUsd = (totalTokens / 1_000_000) * 0.5
    write({
      type: 'step_finish',
      timestamp: now(),
      sessionID: sid,
      part: {
        type: 'step-finish',
        tokens: {
          input: totalInput,
          output: totalOutput,
          reasoning: totalReasoning,
          cache: { read: totalCacheRead, write: totalCacheWrite },
        },
        cost: costUsd,
      },
    })
  }
  write({ type: 'done', timestamp: now(), sessionID: sid })
  process.exit(0)
}

runWithDelays().catch((err) => {
  console.error('fake-opencode error:', err)
  process.exit(1)
})
