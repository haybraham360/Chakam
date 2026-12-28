const { defineConfig, globalIgnores } = require('eslint/config');
const expo = require('eslint-config-expo/flat');

module.exports = defineConfig([
  globalIgnores(['**/node_modules/**', '**/.expo/**', '**/dist/**', 'design/**']),
  expo,
  {
    // The "@/" alias is defined in the mobile app's tsconfig, not at the root.
    files: ['apps/mobile/**/*.{ts,tsx}'],
    settings: {
      'import/resolver': {
        typescript: { project: require.resolve('./apps/mobile/tsconfig.json') },
      },
    },
  },
  {
    // Maestro gives its scripts these. NAIRA comes from the test that runs the script.
    files: ['apps/mobile/maestro/scripts/*.js'],
    languageOptions: {
      globals: Object.fromEntries(
        ['http', 'json', 'output', 'maestro', 'NAIRA'].map((name) => [name, 'readonly']),
      ),
    },
  },
]);
