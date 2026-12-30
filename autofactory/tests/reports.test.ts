import { describe, it, expect, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { writeReport, type ReportData } from '../packages/core/src/reports.js'

const root = fs.mkdtempSync(path.join(tmpdir(), 'af-reports-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('writeReport', () => {
  it('writes report.md with status, model, session, duration', () => {
    const data: ReportData = {
      objectiveId: 'obj-1',
      status: 'achieved',
      model: 'fake/m',
      session: 'ses-fake-abc',
      durationMs: 1234,
    }
    const reportPath = writeReport(root, data)
    expect(reportPath).toBe(path.join(root, 'report.md'))
    const content = fs.readFileSync(reportPath, 'utf8')
    expect(content).toContain('Objective: obj-1')
    expect(content).toContain('Status: achieved')
    expect(content).toContain('Model: fake/m')
    expect(content).toContain('Session: ses-fake-abc')
    expect(content).toContain('Duration: 1234 ms')
  })

  it('includes plan progress and probes when provided', () => {
    const data: ReportData = {
      objectiveId: 'obj-2',
      status: 'failed',
      planProgress: { done: 2, total: 4, next: 'write tests', complete: false },
      probes: [
        { probe: 'plan.progress', passed: false, value: { complete: false } },
        { probe: 'verify', passed: true, value: { exitCode: 0 } },
      ],
    }
    const content = fs.readFileSync(writeReport(root, data), 'utf8')
    expect(content).toContain('## Plan progress')
    expect(content).toContain('done: 2 / 4')
    expect(content).toContain('next: write tests')
    expect(content).toContain('## Probes')
    expect(content).toContain('plan.progress: fail')
    expect(content).toContain('verify: pass')
  })

  it('renders probe before/after, diffstat, usage and artifacts', () => {
    const data: ReportData = {
      objectiveId: 'obj-3',
      status: 'achieved',
      probes: [
        { probe: 'verify', passed: true, before: { exitCode: 1 }, value: { exitCode: 0 } },
      ],
      diffstat: ' 1 file changed, 2 insertions(+)',
      usage: { tokens: 100, maxTokens: 1000, seconds: 2, usd: 0.01, maxUsd: 1 },
      artifacts: [
        { kind: 'log', path: '/tmp/run.log', durable: false, keep: true },
        { kind: 'screenshot', path: '/repo/artifacts/ui.png', durable: true, keep: false },
      ],
    }
    const content = fs.readFileSync(writeReport(root, data), 'utf8')
    expect(content).toContain('before: {"exitCode":1}; after: {"exitCode":0}')
    expect(content).toContain('## Diffstat')
    expect(content).toContain('1 file changed, 2 insertions(+)')
    expect(content).toContain('## Usage')
    expect(content).toContain('tokens: 100 / 1000')
    expect(content).toContain('usd: 0.01 / 1')
    expect(content).toContain('## Artifacts')
    expect(content).toContain('log: /tmp/run.log (scratch)')
    expect(content).toContain('screenshot: /repo/artifacts/ui.png (durable) [discarded]')
  })
})
