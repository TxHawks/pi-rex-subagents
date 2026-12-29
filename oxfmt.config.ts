import type { OxfmtConfig } from 'oxfmt'

export default {
  ignorePatterns: [
    // Installed from other repos and checked against skills-lock.json
    '.agents/skills/**',
    'skills-lock.json',
    // Written by pi
    '.pi/settings.json',
  ],
  semi: false,
  singleQuote: true,
} satisfies OxfmtConfig
