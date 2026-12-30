/*
plan.ts — parse a TODO*.md plan file into progress numbers.

Pure parsing (no process, no fs) for `parsePlanProgress`; `findTodoPlans`
touches the filesystem only to list a repo's top-level TODO*.md files.

Checkbox grammar (TODO5 §7/M1.2):
  - unchecked: "- [ ]"
  - checked  : "- [x]" or "- [X]"
Leading whitespace is allowed (indented list items still count). Everything
after the checkbox marker is the item text.

Result:
  done      number of checked items
  total     number of checkbox items
  next      text of the first unchecked item, or undefined
  complete  total > 0 && done === total
*/

import * as fs from 'node:fs'
import * as path from 'node:path'

const CHECKBOX = /^\s*[-*]\s+\[([ xX])\] (.*)$/

export interface PlanProgress {
  done: number
  total: number
  next: string | undefined
  complete: boolean
}

export function parsePlanProgress(text: string): PlanProgress {
  let done = 0
  let total = 0
  let next: string | undefined

  for (const line of text.split(/\r?\n/)) {
    const m = CHECKBOX.exec(line)
    if (!m) continue
    total++
    if (m[1] !== ' ') {
      done++
    } else if (next === undefined) {
      next = m[2]
    }
  }

  return { done, total, next, complete: total > 0 && done === total }
}

export function readPlanProgress(planPath: string): PlanProgress {
  const text = fs.readFileSync(planPath, 'utf8')
  return parsePlanProgress(text)
}

/* ---------- TODO*.md detection ---------- */

const TODO_PLAN = /^TODO.*\.md$/
// OpenCode handoff notes (`TODO8.oc.md`) are context for an assistant, not
// factory plans; they must not be parsed or counted in plan.progress.
const OC_NOTE = /\.oc\.md$/i

export function findTodoPlans(repoDir: string): string[] {
  let names: string[]
  try {
    names = fs.readdirSync(repoDir)
  } catch {
    return []
  }
  return names
    .filter((n) => TODO_PLAN.test(n) && !OC_NOTE.test(n))
    .sort()
    .map((n) => path.join(repoDir, n))
}
