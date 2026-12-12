// Shared by the test files; not a test file itself.

// The kit types `on`, `$` and a drawing per component and surface; the helpers in the tests serve
// every component, so they take those values untyped.
export type Untyped = any

export type Surface = 'terminal' | 'desktop' | 'mobile' | 'vscode'

// Equal to `name` in .claude-plugin/plugin.json.
export const PLUGIN = 'team-lead-view'

export const LONG = `${'The person and the model talk here. '.repeat(170)}END-OF-REPLY`
