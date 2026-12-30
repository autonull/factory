/*
guards.ts — self-grading guard for the plan loop (TODO6 D3).

Captures a baseline before the loop runs (checked/unchecked plan item ids,
test files and `it(`/`test(` case counts). After each LM step the guard
re-checks the plan and test files; any violation fails the step, records a
measured `Observation` and an `escalate` `Decision`, and prevents the
objective from becoming `achieved`.

Guard rules:
  - Checked items stay checked and present (no unchecking, no deletion).
  - Unchecked items stay present (not removed; additions allowed).
  - Test files are not deleted and test-case count does not shrink.
*/

import * as fs from 'node:fs'
import * as path from 'node:path'
import { parsePlanProgress, type PlanProgress } from './plan.js'
import { newObservation, newDecision, type Observation, type Decision } from './types.js'

const TEST_FILE_PATTERNS = [
  /\.test\.(ts|js|mjs|cjs)$/,
  /\.spec\.(ts|js|mjs|cjs)$/,
  /tests?[/\\].*\.ts$/,
]

const IT_TEST_PATTERN = /\b(it|test)\s*\(/g

export interface GuardBaseline {
  checkedItems: string[]      // text of checked checkbox items
  uncheckedItems: string[]    // text of unchecked checkbox items
  testFiles: string[]         // absolute paths of test files
  testCaseCount: number       // total it(/test( calls across test files
}

export interface GuardViolation {
  kind: 'unchecked-box' | 'removed-item' | 'deleted-test-file' | 'shrunk-test-count'
  detail: string
}

/** Capture the baseline before the loop starts. */
export function captureGuardBaseline(repoDir: string, planAbs: string): GuardBaseline {
  let planText = ''
  try {
    planText = fs.readFileSync(planAbs, 'utf8')
  } catch {
    planText = ''
  }

  const checkedItems: string[] = []
  const uncheckedItems: string[] = []
  const CHECKBOX = /^\s*[-*]\s+\[([ xX])\] (.*)$/
  for (const line of planText.split(/\r?\n/)) {
    const m = CHECKBOX.exec(line)
    if (!m) continue
    if (m[1] !== ' ') {
      checkedItems.push(m[2])
    } else {
      uncheckedItems.push(m[2])
    }
  }

  const testFiles = findTestFiles(repoDir)
  let testCaseCount = 0
  for (const tf of testFiles) {
    try {
      const content = fs.readFileSync(tf, 'utf8')
      const matches = content.match(IT_TEST_PATTERN)
      testCaseCount += matches ? matches.length : 0
    } catch {
      // ignore unreadable files
    }
  }

  return { checkedItems, uncheckedItems, testFiles, testCaseCount }
}

/** Re-check the plan and test files against the baseline. Returns violations. */
export function checkGuard(
  baseline: GuardBaseline,
  repoDir: string,
  planAbs: string,
): GuardViolation[] {
  const violations: GuardViolation[] = []

  let planText = ''
  try {
    planText = fs.readFileSync(planAbs, 'utf8')
  } catch {
    planText = ''
  }

  const currentChecked: string[] = []
  const currentUnchecked: string[] = []
  const CHECKBOX = /^\s*[-*]\s+\[([ xX])\] (.*)$/
  for (const line of planText.split(/\r?\n/)) {
    const m = CHECKBOX.exec(line)
    if (!m) continue
    if (m[1] !== ' ') {
      currentChecked.push(m[2])
    } else {
      currentUnchecked.push(m[2])
    }
  }

  // Checked items must still be checked and present
  for (const item of baseline.checkedItems) {
    if (!currentChecked.includes(item)) {
      violations.push({
        kind: 'unchecked-box',
        detail: `previously checked item is now unchecked or removed: ${item}`,
      })
    }
  }

  // Unchecked items must still be present (not removed; additions allowed)
  for (const item of baseline.uncheckedItems) {
    if (!currentChecked.includes(item) && !currentUnchecked.includes(item)) {
      violations.push({
        kind: 'removed-item',
        detail: `previously unchecked item was removed: ${item}`,
      })
    }
  }

  // Test files must not be deleted
  const currentTestFiles = findTestFiles(repoDir)
  for (const tf of baseline.testFiles) {
    if (!currentTestFiles.includes(tf)) {
      violations.push({
        kind: 'deleted-test-file',
        detail: `test file deleted: ${tf}`,
      })
    }
  }

  // Test-case count must not shrink
  let currentTestCaseCount = 0
  for (const tf of currentTestFiles) {
    try {
      const content = fs.readFileSync(tf, 'utf8')
      const matches = content.match(IT_TEST_PATTERN)
      currentTestCaseCount += matches ? matches.length : 0
    } catch {
      // ignore unreadable files
    }
  }
  if (currentTestCaseCount < baseline.testCaseCount) {
    violations.push({
      kind: 'shrunk-test-count',
      detail: `test-case count shrank from ${baseline.testCaseCount} to ${currentTestCaseCount}`,
    })
  }

  return violations
}

function findTestFiles(repoDir: string): string[] {
  const results: string[] = []
  try {
    walk(repoDir, results)
  } catch {
    // ignore
  }
  return results.sort()
}

function walk(dir: string, results: string[]): void {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, results)
    } else if (TEST_FILE_PATTERNS.some((re) => re.test(entry.name))) {
      results.push(full)
    }
  }
}
