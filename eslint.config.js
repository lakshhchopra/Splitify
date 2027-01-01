const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

/** Money and permission rules must stay pure, so that they can be tested and ported to SQL. */
const DOMAIN_FORBIDDEN = [
  'react',
  'react/*',
  'react-native',
  'react-native-*',
  'expo',
  'expo-*',
  '@supabase/*',
  'drizzle-orm',
  'drizzle-orm/*',
  '@/*',
  '!@/domain/*',
];

module.exports = defineConfig([
  globalIgnores(['node_modules', 'android', 'ios', 'dist', 'coverage', '.expo', 'expo-env.d.ts']),
  expoConfig,
  {
    rules: { 'no-console': 'error' },
  },
  {
    // A promise that nobody waits for hides failures, above all in tests.
    files: ['**/*.{ts,tsx}'],
    languageOptions: { parserOptions: { projectService: true } },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: DOMAIN_FORBIDDEN, message: 'Domain code must be pure TypeScript.' },
            {
              regex: '^(\\.\\./)+(app|components|data|features|platform|theme)(/|$)',
              message: 'Domain code must not depend on outer layers.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['app/**/*.tsx', 'src/components/**/*.tsx', 'src/features/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'lucide-react-native',
              message: "Import 'lucide-react-native/icons/<name>', or every icon is bundled.",
            },
          ],
          patterns: [
            {
              group: ['@supabase/*', 'expo-sqlite', 'expo-secure-store'],
              message: 'Use the adapters in src/data and src/platform.',
            },
          ],
        },
      ],
    },
  },
]);
