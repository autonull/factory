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
}

export interface ReportData {
  objectiveId: string
  status: string
  model?: string
  session?: string
  durationMs?: number
  planProgress?: PlanProgressSummary
  probes?: ProbeSummary[]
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
      lines.push(`- ${p.probe}: ${p.passed ? 'pass' : 'fail'} (value: ${JSON.stringify(p.value)})`)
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
