import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { tscCommand, builtinVerifyFlow, builtinPromptFlow } from '../packages/core/src/flows.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-flows-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('tscCommand', () => {
  it('uses node_modules/typescript/lib/tsc.js (not the .bin shell shim) with node', () => {
    const repo = path.join(root, 'with-tsjs')
    const tscJs = path.join(repo, 'node_modules', 'typescript', 'lib', 'tsc.js')
    fs.mkdirSync(path.dirname(tscJs), { recursive: true })
    fs.writeFileSync(path.join(repo, 'tsconfig.json'), '{}', 'utf8')
    fs.writeFileSync(tscJs, '// stub', 'utf8')
    expect(tscCommand(repo)).toEqual(['node', tscJs, '--noEmit'])
  })

  it('runs the .bin/tsc shim directly when tsc.js is absent', () => {
    const repo = path.join(root, 'with-bin')
    const bin = path.join(repo, 'node_modules', '.bin', 'tsc')
    fs.mkdirSync(path.dirname(bin), { recursive: true })
    fs.writeFileSync(path.join(repo, 'tsconfig.json'), '{}', 'utf8')
    fs.writeFileSync(bin, '#!/bin/sh\nexit 0\n', 'utf8')
    expect(tscCommand(repo)).toEqual([bin, '--noEmit'])
  })

  it('builtinVerifyFlow has probe, gate and emit steps', () => {
    const flow = builtinVerifyFlow(root)
    expect(flow.steps.map((s) => s.type)).toEqual(['probe', 'gate', 'emit'])
  })

  it('builtinPromptFlow is one lm step with the prompt', () => {
    const flow = builtinPromptFlow('do the thing')
    expect(flow.steps).toHaveLength(1)
    expect(flow.steps[0].type).toBe('lm')
    expect(flow.steps[0].config.prompt).toBe('do the thing')
  })
})
