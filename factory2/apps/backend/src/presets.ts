export interface PromptPreset {
  id: string;
  name: string;
  /** Prompt contains `{{plan}}`; substitute the selected plan file. */
  needsPlan: boolean;
  template: string;
}

/**
 * Prompt templates from the manual OpenCode TUI workflow
 * (the shared "prompts" doc). The wrapper substitutes {{plan}},
 * queues the text as a prompt task, and continues the lane session.
 */
export const PROMPT_PRESETS: PromptPreset[] = [
  {
    id: 'continue-plan',
    name: 'Continue plan + commit',
    needsPlan: true,
    template: `Continue implementing the \`{{plan}}\` plan
- After completing work:
  - Update the plan to track progress and facilitate/clarify remaining work
  - git commit

- Minimize/batch unnecessary/redundant test executions, saving time/energy`,
  },
  {
    id: 'continue-plan-agents',
    name: 'Continue plan (AGENTS + README)',
    needsPlan: true,
    template: `Continue implementing the \`{{plan}}\` plan
- Follow \`AGENTS.md\` code guidelines and principles
- \`README.md\` for overview/reference
- When complete, update the plan file with:
    - progress made
    - notes facilitating/clarifying remaining work
    - new improvement opportunities
- Commit after successful task completion
- Minimize unnecessary/redundant test executions to save time and energy`,
  },
  {
    id: 'refactor',
    name: 'Refactor / cleanup',
    needsPlan: false,
    template: `Perform refactoring/cleanup throughout the codebase.
- Apply \`AGENTS.md\` guidelines/principles, especially:
  - Reduce code size and complexity
- First survey the codebase to prioritize the most valuable/highest-impact opportunities
- In the process, consider valuable/low-effort opportunities to: improve, fix, expand functionality
- After completion: commit the changes`,
  },
  {
    id: 'cleanup',
    name: 'Code cleanup (foundational)',
    needsPlan: false,
    template: `Code cleanup and refactoring
- Follow \`AGENTS.md\` guidelines
- Focus on foundational code
- Focus on significant impact
- Consider unifying/deduplicating redundant functionality
- Consider optimizations not introducing significant additional complexity
- See \`README.md\` for background knowledge
- When finished, commit the changes`,
  },
  {
    id: 'profile',
    name: 'Profile tests / hot paths',
    needsPlan: false,
    template: `Profile the tests / hot paths to find low-effort/high-impact cpu/memory optimization opportunities that don't significantly complexify the architecture.  Choose the best ones and apply them, committing when finished.`,
  },
  {
    id: 'revise-plan',
    name: 'Revise / perfect plan & results',
    needsPlan: false,
    template: `Revise/perfect/enhance/complete the plan and its results
- Achieve results effectively/efficiently 
- Freely refactor
- Ensure capabilities retained or grow
- Resourcefully consider ways to unify and repurpose components
- Enable further improvements`,
  },
  {
    id: 'ui-ux',
    name: 'Audit / improve UI/UX',
    needsPlan: false,
    template: `Audit/Improve UI/UX:


- Read the documentation (\`README.md\`, etc...) to understand the system's purpose, potential, and implemented functionality.
- Understand all functionality. Consider how a user can smoothly achieve results in each use-case.


- Optimize usability
- Optimize ergonomics
- Optimize aesthetics


- Examine the screenshots.  Use them for visual feedback.


- Follow \`AGENTS.md\` guidelines and principles.
- Don't allow brittle tests to slow development agility; disable or relax broken tests, especially if the functionality is covered by other tests.





- UI Refactoring: Consider progressive disclosure, and other ways to simplify UI without sacrificing capability.
- Consider each widget's importance in user's current task: sizes, font-size, color, etc...`,
  },
];
