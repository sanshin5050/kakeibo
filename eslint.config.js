import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'samples/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'dangerouslySetInnerHTML is forbidden.',
        },
      ],
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'innerHTML is forbidden.' },
        { property: 'outerHTML', message: 'outerHTML is forbidden.' },
        { object: 'window', property: 'localStorage', message: 'Do not persist tokens or data in browser storage.' },
        { object: 'window', property: 'sessionStorage', message: 'Do not persist tokens or data in browser storage.' },
        { object: 'window', property: 'indexedDB', message: 'Do not persist tokens or data in browser storage.' },
        { object: 'globalThis', property: 'localStorage', message: 'Do not persist tokens or data in browser storage.' },
        { object: 'globalThis', property: 'sessionStorage', message: 'Do not persist tokens or data in browser storage.' },
        { object: 'globalThis', property: 'indexedDB', message: 'Do not persist tokens or data in browser storage.' },
        { object: 'document', property: 'cookie', message: 'Do not persist tokens or data in cookies.' },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'Do not persist tokens or data in browser storage.' },
        { name: 'sessionStorage', message: 'Do not persist tokens or data in browser storage.' },
        { name: 'indexedDB', message: 'Do not persist tokens or data in browser storage.' },
      ],
    },
  },
);
