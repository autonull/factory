import { describe, it, expect } from 'vitest'
import {
  render,
  continuePlanPrompt,
  CONTINUE_PLAN,
  PLAN_VAR,
} from '../packages/core/src/prompts.js'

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
    expect(PLAN_VAR).toBe('plan')
  })
})
