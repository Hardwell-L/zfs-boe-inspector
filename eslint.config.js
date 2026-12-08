import eslint from '@eslint/js';
import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', 'release/**'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.{ts,vue}'],
    languageOptions: {
      globals: {
        Blob: 'readonly',
        URL: 'readonly',
        chrome: 'readonly',
        clearInterval: 'readonly',
        document: 'readonly',
        process: 'readonly',
        setInterval: 'readonly',
        window: 'readonly',
      },
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
      },
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/max-attributes-per-line': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: ['**/*.vue'],
    rules: {
      'no-useless-assignment': 'off',
    },
  },
  {
    files: ['packages/shared-types/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          '@zfs-boe-inspector/core',
          '@zfs-boe-inspector/rule-base',
          '@zfs-boe-inspector/adapter-vue3',
          '@zfs-boe-inspector/adapter-vue3/*',
          '**/apps/extension/**',
        ],
      }],
    },
  },
  {
    files: ['packages/core/src/**/*.ts', 'packages/rule-base/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          '@zfs-boe-inspector/adapter-vue3',
          '@zfs-boe-inspector/adapter-vue3/*',
          '**/apps/extension/**',
        ],
      }],
    },
  },
  {
    files: ['packages/adapter-vue3/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: ['**/apps/extension/**'],
      }],
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
      },
    },
  },
);
