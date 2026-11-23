// ESLint v9 flat config
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactPlugin from 'eslint-plugin-react';
import noUnsanitized from 'eslint-plugin-no-unsanitized';

export default tseslint.config(
  // Ignore build output and config files
  {
    ignores: ['dist/**', 'node_modules/**'],
  },

  // typescript-eslint recommended (includes parser + plugin setup)
  ...tseslint.configs.recommended,

  // React flat/recommended (sets JSX version settings, recommended rules)
  // jsx-runtime disables the stale react/react-in-jsx-scope rule (React 17+ new transform)
  reactPlugin.configs.flat.recommended,
  reactPlugin.configs.flat['jsx-runtime'],

  // Override React version detection (we use 18)
  {
    settings: {
      react: { version: '18' },
    },
  },

  // react-hooks rules
  {
    plugins: { 'react-hooks': reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },

  // Security rules: dangerouslySetInnerHTML, innerHTML, eval, new Function
  {
    plugins: { 'no-unsanitized': noUnsanitized },
    rules: {
      'react/no-danger': 'error',
      'no-unsanitized/method': 'error',
      'no-unsanitized/property': 'error',
      'no-eval': 'error',
      'no-new-func': 'error',
    },
  },
);
