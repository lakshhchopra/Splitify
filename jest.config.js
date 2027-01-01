/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: 'domain',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/domain/**/*.test.ts'],
      transform: { '\\.[jt]s$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
      // These packages ship only as ES modules.
      transformIgnorePatterns: ['/node_modules/(?!(fast-check|pure-rand)/)'],
      collectCoverageFrom: ['src/domain/**/*.ts', '!**/index.ts', '!**/__tests__/**'],
    },
    {
      // Runs the real migrations in an embedded PostgreSQL.
      displayName: 'database',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/supabase/tests/*.test.ts'],
      moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
      transform: { '\\.[jt]s$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
      transformIgnorePatterns: ['/node_modules/(?!(fast-check|pure-rand)/)'],
      collectCoverageFrom: [],
    },
    {
      displayName: 'app',
      preset: 'jest-expo/android',
      testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
      testPathIgnorePatterns: ['/node_modules/', '<rootDir>/src/domain/'],
      moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
        '^@react-native-vector-icons/material-design-icons$':
          '<rootDir>/test-support/material-design-icons.js',
      },
      collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/domain/**', '!**/__tests__/**'],
    },
  ],
  coverageThreshold: {
    './src/domain/': { lines: 98, branches: 95 },
  },
};
