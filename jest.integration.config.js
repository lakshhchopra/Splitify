const { projects } = require('./jest.config');

/** Needs a running Supabase (`supabase start`), so it is not part of `npm test`. */
module.exports = {
  ...projects.find(({ displayName }) => displayName === 'database'),
  displayName: 'integration',
  testMatch: ['<rootDir>/supabase/tests/integration/*.test.ts'],
};
