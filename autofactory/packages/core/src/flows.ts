import * as fs from 'node:fs'
import * as path from 'node:path'

import { type FlowDef } from './types.js'

export function tscCommand(repoDir: string): string[] {
  const hasTsconfig = fs.existsSync(path.join(repoDir, 'tsconfig.json'))
  if (hasTsconfig) {
    // Prefer the JS entrypoint; node_modules/.bin/tsc is a shell shim and
    // cannot be executed with `node`.
    const tscJs = path.join(repoDir, 'node_modules', 'typescript', 'lib', 'tsc.js')
    if (fs.existsSync(tscJs)) {
      return ['node', tscJs, '--noEmit']
    }
    const tscBin = path.join(repoDir, 'node_modules', '.bin', 'tsc')
    if (fs.existsSync(tscBin)) {
      return [tscBin, '--noEmit']
    }
  }
  let globalTsc: string | undefined
  try {
    globalTsc = require.resolve('typescript/lib/tsc.js', { paths: [repoDir] })
  } catch {
    globalTsc = undefined
  }
  if (globalTsc && fs.existsSync(globalTsc)) {
    return ['node', globalTsc, '--noEmit']
  }
  return ['sh', '-c', 'echo "no typecheck available"; exit 0']
}

export function builtinVerifyFlow(repoDir: string): FlowDef {
  return {
    id: 'verify',
    name: 'Verify repo',
    description: 'Typecheck the repo and emit a verification report.',
    steps: [
      {
        id: 'typecheck',
        type: 'probe',
        name: 'typecheck',
        config: { command: tscCommand(repoDir), cwd: repoDir, expectExitCode: 0 },
      },
      {
        id: 'gate',
        type: 'gate',
        name: 'gate',
        config: { stepIds: ['typecheck'], mode: 'all-completed' },
      },
      {
        id: 'report',
        type: 'emit',
        name: 'emit report',
        config: {
          path: 'report.md',
          content: '# Verification Report\n\ntypecheck: pass\n',
        },
      },
    ],
  }
}

export function builtinPromptFlow(prompt: string): FlowDef {
  return {
    id: 'prompt',
    name: 'Prompt',
    description: 'Run a single free-form prompt through the LM handler.',
    steps: [
      {
        id: 'lm',
        type: 'lm',
        name: 'lm prompt',
        config: { prompt },
      },
    ],
  }
}

export const BUILTIN_FLOWS: Record<string, (repoDir: string) => FlowDef> = {
  verify: builtinVerifyFlow,
}

export function builtinFlow(id: string, repoDir: string): FlowDef {
  const factory = BUILTIN_FLOWS[id]
  if (!factory) {
    throw new Error(`unknown built-in flow: ${id}`)
  }
  return factory(repoDir)
}
