import type { Config } from '@jest/types'
import fs from 'fs'
import JSON5 from 'json5'
import path from 'path'
import { pathsToModuleNameMapper } from 'ts-jest'
import type { CompilerOptions } from 'typescript'

const tsconfigFile = path.join(__dirname, './tsconfig.json')
const tsconfigContent = fs.readFileSync(tsconfigFile, 'utf-8')
const { compilerOptions } = JSON5.parse<{ compilerOptions: CompilerOptions }>(tsconfigContent)
const tsconfigPaths = compilerOptions.paths!

export default (): Config.InitialOptions => ({
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  testMatch: ['<rootDir>/__tests__/**/*.spec.ts', '<rootDir>/__tests__/**/*.spec.tsx'],
  moduleNameMapper: {
    '\\.css\\?raw$': '<rootDir>/__tests__/mocks/raw-css.ts',
    '^~icons/(.*)\\?raw$': '<rootDir>/__tests__/mocks/mdi-icon.ts',
    '.*/ts-worker-spawner$': '<rootDir>/extension/src/ui/shared/ext-ts-worker-spawner.ts',
    '^marked$': '<rootDir>/node_modules/marked/lib/marked.umd.js',
    '^@/ui/(.*)$': '<rootDir>/preset/src/ui/$1',
    '^@/helpers/(.*)$': '<rootDir>/preset/src/helpers/$1',
    // Root Next.js `services/*` must win over preset `@/services/*` (same alias prefix).
    '^@/services/(2fa|ai|artifacts|auth|context|curl|extension|fetch|gist|git|oauth-login|rules|runtime|scripts|security|skills|tampermonkey|turso|vault)(/.*)?$':
      '<rootDir>/services/$1$2',
    '^@/services/(.*)$': '<rootDir>/preset/src/services/$1',
    ...pathsToModuleNameMapper(tsconfigPaths, {
      prefix: '<rootDir>',
    }),
    '^@ext/(.*)$': '<rootDir>/extension/src/$1',
  },
})
