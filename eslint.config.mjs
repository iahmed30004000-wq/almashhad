import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'capture-out/**', 'media/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { process: 'readonly', console: 'readonly', setInterval: 'readonly', clearInterval: 'readonly' } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['scripts/**', 'server/**', 'tests/**'],
    languageOptions: { globals: { URL: 'readonly', fetch: 'readonly', window: 'readonly', document: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', getComputedStyle: 'readonly', CSSAnimation: 'readonly', OfflineAudioContext: 'readonly', btoa: 'readonly', Buffer: 'readonly', TextEncoder: 'readonly', location: 'readonly', AbortSignal: 'readonly', URLSearchParams: 'readonly' } },
    rules: { 'no-console': 'off' },
  },
);
