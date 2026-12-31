import { describe, it, expect } from 'vitest'
import {
  render,
  renderFeedbackContext,
  continuePlanPrompt,
  continuePlanDeltaPrompt,
  CONTINUE_PLAN,
  CONTINUE_PLAN_DELTA,
  PLAN_VAR,
  PROMPT_PRESETS,
  getPreset,
  renderPreset,
} from '../packages/core/src/prompts.js'
import { newFeedback } from '../packages/core/src/types.js'

describe('render', () => {
  it('replaces {{plan}} with the given plan', () => {
    expect(render('{{plan}} tail', { plan: 'HEAD' })).toBe('HEAD tail')
  })

  it('replaces multiple occurrences', () => {
    expect(render('a{{plan}}b{{plan}}c', { plan: 'X' })).toBe('aXbXc')
  })

  it('leaves unknown variables unchanged', () => {
    expect(render('{{plan}} {{nope}}', { plan: 'P' })).toBe('P {{nope}}')
  })

  it('escapes nothing; plain text passes through', () => {
    expect(render('no vars here', {})).toBe('no vars here')
  })
})

describe('continuePlanPrompt', () => {
  it('inserts the plan and references AGENTS.md / verify', () => {
    const out = continuePlanPrompt('- [x] done\n- [ ] next\n', 'TODO.md')
    expect(out).toContain('- [x] done')
    expect(out).toContain('- [ ] next')
    expect(out).toContain('AGENTS.md')
    expect(out).toContain('TODO.md')
    expect(out).not.toContain('TODO5.md')
    expect(out).toContain('pnpm verify')
  })

  it('CONTINUE_PLAN contains the plan and planPath variables', () => {
    expect(CONTINUE_PLAN).toContain('{{plan}}')
    expect(CONTINUE_PLAN).toContain('{{planPath}}')
    expect(CONTINUE_PLAN).toContain('{{feedback}}')
    expect(PLAN_VAR).toBe('plan')
  })

  it('renders feedback context into the continue-plan prompt', () => {
    const feedback = [
      newFeedback('voluntary', 'review', { verdict: 'revise', comment: 'smaller' }),
    ]
    const context = renderFeedbackContext(feedback)
    expect(context).toContain('voluntary/review')
    expect(context).toContain('smaller')
    expect(renderFeedbackContext([])).toBe('none')
    const out = continuePlanPrompt('- [ ] next\n', 'TODO.md', context)
    expect(out).toContain('RECENT FEEDBACK:')
    expect(out).toContain('smaller')
  })

  it('CONTINUE_PLAN includes HANDOFF NOTES section with required fields', () => {
    expect(CONTINUE_PLAN).toContain('HANDOFF NOTES (required)')
    expect(CONTINUE_PLAN).toContain('Progress notes')
    expect(CONTINUE_PLAN).toContain('Outcome')
    expect(CONTINUE_PLAN).toContain('Remaining work')
    expect(CONTINUE_PLAN).toContain('{{planPath}}')
  })

  it('CONTINUE_PLAN_DELTA includes HANDOFF NOTES section with required fields', () => {
    expect(CONTINUE_PLAN_DELTA).toContain('HANDOFF NOTES (required)')
    expect(CONTINUE_PLAN_DELTA).toContain('Progress notes')
    expect(CONTINUE_PLAN_DELTA).toContain('Outcome')
    expect(CONTINUE_PLAN_DELTA).toContain('Remaining work')
    expect(CONTINUE_PLAN_DELTA).toContain('{{planPath}}')
  })

  it('continuePlanPrompt output includes HANDOFF NOTES', () => {
    const out = continuePlanPrompt('- [ ] next\n', 'TODO16.md')
    expect(out).toContain('HANDOFF NOTES (required)')
    expect(out).toContain('Progress notes')
    expect(out).toContain('Outcome')
    expect(out).toContain('Remaining work')
    expect(out).toContain('TODO16.md')
  })

  it('continuePlanDeltaPrompt output includes HANDOFF NOTES', () => {
    const out = continuePlanDeltaPrompt({
      planPath: 'TODO16.md',
      next: 'S6 models CLI ordering',
      done: '4',
      total: '7',
      branch: 'main',
      dirty: 'clean',
      lastVerify: 'pass',
    })
    expect(out).toContain('HANDOFF NOTES (required)')
    expect(out).toContain('Progress notes')
    expect(out).toContain('Outcome')
    expect(out).toContain('Remaining work')
    expect(out).toContain('TODO16.md')
  })
})

describe('prompt presets', () => {
  it('exposes the ported preset ids with required fields', () => {
    const ids = PROMPT_PRESETS.map((p) => p.id)
    expect(ids).toEqual([
      'continue-plan', 'continue-plan-agents', 'refactor',
      'cleanup', 'profile', 'revise-plan', 'ui-ux',
    ])
    for (const p of PROMPT_PRESETS) {
      expect(typeof p.name).toBe('string')
      expect(typeof p.needsPlan).toBe('boolean')
      expect(typeof p.template).toBe('string')
    }
    expect(getPreset('continue-plan')?.needsPlan).toBe(true)
    expect(getPreset('nope')).toBeUndefined()
  })

  it('renderPreset substitutes {{plan}} for plan presets', () => {
    const preset = getPreset('continue-plan')!
    const out = renderPreset(preset, { plan: 'TODO8.md' })
    expect(out).toContain('TODO8.md')
    expect(out).not.toContain('{{plan}}')
  })

  it('non-plan presets need no plan substitution', () => {
    const out = renderPreset(getPreset('refactor')!)
    expect(out).toContain('AGENTS.md')
    expect(out).not.toContain('{{plan}}')
  })
})
