/*
reports.ts — write report.md for an objective (TODO5 §7/M1.5).

The report records status, model, session, duration, plan progress and the
probe results so a human or the self-build loop can read the outcome without
digging through the JSONL logs.
*/

import * as fs from 'node:fs'
import * as path from 'node:path'

export interface PlanProgressSummary {
  done: number
  total: number
  next: string | undefined
  complete: boolean
}

export interface ProbeSummary {
  probe: string
  passed: boolean
  value: unknown
  before?: unknown
}

export interface ReportUsage {
  tokens?: number
  seconds?: number
  usd?: number
  maxTokens?: number
  maxUsd?: number
  maxWallclockSec?: number
}

export interface ReportArtifact {
  kind: string
  path: string
  durable?: boolean
  keep?: boolean
}

export interface ReportData {
  objectiveId: string
  status: string
  model?: string
  session?: string
  durationMs?: number
  planProgress?: PlanProgressSummary
  probes?: ProbeSummary[]
  diffstat?: string
  usage?: ReportUsage
  artifacts?: ReportArtifact[]
}

export function writeReport(objectiveDir: string, data: ReportData): string {
  const lines: string[] = []
  lines.push('# Verification Report', '')
  lines.push(`Objective: ${data.objectiveId}`)
  lines.push(`Status: ${data.status}`)
  if (data.model) lines.push(`Model: ${data.model}`)
  if (data.session) lines.push(`Session: ${data.session}`)
  if (data.durationMs !== undefined) lines.push(`Duration: ${data.durationMs} ms`)
  lines.push('')

  if (data.planProgress) {
    const { done, total, next, complete } = data.planProgress
    lines.push('## Plan progress')
    lines.push(`- done: ${done} / ${total}`)
    lines.push(`- complete: ${complete}`)
    if (next) lines.push(`- next: ${next}`)
    lines.push('')
  }

  if (data.probes && data.probes.length > 0) {
    lines.push('## Probes')
    for (const p of data.probes) {
      const detail = p.before !== undefined
        ? `before: ${JSON.stringify(p.before)}; after: ${JSON.stringify(p.value)}`
        : `value: ${JSON.stringify(p.value)}`
      lines.push(`- ${p.probe}: ${p.passed ? 'pass' : 'fail'} (${detail})`)
    }
    lines.push('')
  }

  if (data.diffstat) {
    lines.push('## Diffstat', '', '```', data.diffstat, '```', '')
  }

  if (data.usage) {
    const u = data.usage
    lines.push('## Usage')
    if (u.tokens !== undefined || u.maxTokens !== undefined) {
      lines.push(`- tokens: ${u.tokens ?? 0}${u.maxTokens !== undefined ? ` / ${u.maxTokens}` : ''}`)
    }
    if (u.seconds !== undefined || u.maxWallclockSec !== undefined) {
      lines.push(`- seconds: ${u.seconds ?? 0}${u.maxWallclockSec !== undefined ? ` / ${u.maxWallclockSec}` : ''}`)
    }
    if (u.usd !== undefined || u.maxUsd !== undefined) {
      lines.push(`- usd: ${u.usd ?? 0}${u.maxUsd !== undefined ? ` / ${u.maxUsd}` : ''}`)
    }
    lines.push('')
  }

  if (data.artifacts && data.artifacts.length > 0) {
    lines.push('## Artifacts')
    for (const artifact of data.artifacts) {
      const meta = artifact.durable ? 'durable' : 'scratch'
      const keep = artifact.keep === false ? ' [discarded]' : ''
      lines.push(`- ${artifact.kind}: ${artifact.path} (${meta})${keep}`)
    }
    lines.push('')
  }

  lines.push(`_Generated ${new Date().toISOString()}_`)
  const content = lines.join('\n') + '\n'

  const reportPath = path.join(objectiveDir, 'report.md')
  fs.mkdirSync(path.dirname(reportPath), { recursive: true })
  fs.writeFileSync(reportPath, content, 'utf8')
  return reportPath
}
