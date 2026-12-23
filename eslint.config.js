import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'prototypes/', 'docs/', 'public/', 'playwright-report/', 'test-results/', '.claude/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['scripts/**/*.mjs', '*.config.{js,ts}'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', Buffer: 'readonly', URL: 'readonly' } },
  },
  {
    // #313：換語言時 strings 的第一層鍵會換成新物件；模組頂層把 S.xxx 存成常數就會停在舊語言。
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: ":matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator[init.type='MemberExpression'][init.object.name=/^(S|strings)$/]",
          message: '不要在模組頂層把 strings 的子物件存成常數（換語言後不會更新），改成 () => S.xxx。',
        },
        {
          selector: ":matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator[init.type='MemberExpression'][init.object.object.name=/^(S|strings)$/]",
          message: '不要在模組頂層把 strings 的子物件存成常數（換語言後不會更新），改成 () => S.xxx。',
        },
        {
          selector: ':matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator > ObjectExpression > Property > MemberExpression.value[object.object.name=/^(S|strings)$/]',
          message: '不要在模組頂層把 strings 的值存進物件常數（換語言後不會更新），改成函式。',
        },
      ],
    },
  },
  {
    // hook 的呼叫順序與相依清單（#337）
    files: ['src/ui/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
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
