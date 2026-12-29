import cloudflare from '@cloudflare/oxlint-config'
import { defineConfig } from 'oxlint'

// The preset also turns on type-aware rules and type checking, so `oxlint` replaces `tsc`.
export default defineConfig({
  extends: [cloudflare],
  env: { builtin: true, es2024: true, node: true },
  ignorePatterns: [...cloudflare.ignorePatterns, '.agents/skills/**'],
  rules: {
    // Prints over pi's UI. Use `ctx.ui.notify()`.
    'no-console': 'error',
    // Kills the user's pi without cleaning up. Use `ctx.shutdown()`.
    'unicorn/no-process-exit': 'error',

    // Stricter than the preset, which ignores unused arguments. Only those after the last used
    // one count, so a tool's `execute(toolCallId, params, signal, onUpdate, ctx)` is fine.
    'no-unused-vars': [
      'error',
      {
        args: 'after-used',
        argsIgnorePattern: '^_',
        fix: { imports: 'safe-fix', variables: 'off' },
        varsIgnorePattern: '^_',
      },
    ],
  },
})
