import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'prototypes/', 'docs/', 'public/', 'playwright-report/', 'test-results/', '.claude/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs', '*.config.{js,ts}'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', Buffer: 'readonly', URL: 'readonly' } },
  },
  {
    // 統計核心必須是不依賴瀏覽器的純函式（硬規則 7）
    files: ['src/core/**/*.ts', 'src/editor/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'sessionStorage', 'navigator'],
    },
  },
  {
    // 插入 HTML 字串只能透過 SafeSvg（#347）
    files: ['src/**/*.tsx'],
    ignores: ['src/ui/parts/SafeSvg.tsx'],
    rules: {
      'no-restricted-syntax': ['error', { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: '請改用 <SafeSvg>（src/ui/parts/SafeSvg.tsx），不要直接用 dangerouslySetInnerHTML。' }],
    },
  },
);
