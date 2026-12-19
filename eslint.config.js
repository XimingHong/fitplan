import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import vue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';
import tsParser from '@typescript-eslint/parser';
import prettier from 'eslint-config-prettier';
import fitplanRules from './eslint-rules/index.js';

/**
 * ESLint flat config —— 本项目专属的分层边界规则（§3.5 / §10.3.1 规则七）
 *
 * 8 条自定义规则：
 *   1. 禁 any
 *   2. 禁 @ts-ignore
 *   3. shared/ 不得 import server/（分层方向）
 *   4. route 层不得直接写 SQL              → fitplan/no-sql-in-routes
 *   5. 禁 console.log（用 pino）
 *   6. shared/ 不得引入 node: 模块（零运行时依赖）
 *   7. repository 查询函数首参必须是 userId  → fitplan/require-user-id-first-param
 *   8. 体重只能由 weightService 写           → fitplan/no-weight-write-outside-service
 *
 * ⚠️ 刻意**没有**"检查 SQL 字符串里有没有 user_id"的规则。SQL 是字符串，
 *    正则会漏报也会误报，误报一大就会催生 eslint-disable，规则形同虚设。
 *    多用户隔离靠「签名规则 + 隔离视图 + 集成测试」三道防线。
 */

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/unpackage/**',
      '**/.hbuilderx/**',
      'server/src/db/seed/data/**',
      // 开发者工具的软链接（仓库根的小程序入口，指向 web/dist）
      'app.js',
      'app.json',
      'app.wxss',
      'project.config.json',
      'pages/**',
      'components/**',
      'api/**',
      'common/**',
      'config/**',
      'stores/**',
      'utils/**',
      'static/**',
      // 环境声明文件（.d.ts）由 TS 负责，不是业务代码
      '**/*.d.ts',
    ],
  },

  // ===== 基础 TS 规则 =====
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { fitplan: fitplanRules },
  },

  // ===== shared/：纯 TS，零依赖，零平台 API =====
  {
    files: ['shared/src/**/*.ts'],
    languageOptions: {
      globals: { ...globals.es2023 },
    },
    rules: {
      // 规则 3 + 6：分层方向 + 禁 node: 模块
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'node:fs', 'path', 'node:path', 'os', 'node:os', 'crypto'],
              message: 'shared/ 必须保持零运行时依赖、跨端可移植。请把 IO 逻辑放到 server/。',
            },
            {
              group: ['**/server/**', '../server/*', '../../server/*'],
              message: 'shared/ 不得 import server/ —— 依赖方向必须是 web/server → shared。',
            },
          ],
        },
      ],
    },
  },

  // ===== server/：Node 环境 =====
  {
    files: ['server/src/**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      // 规则 4：route 层不得直接写 SQL
      'fitplan/no-sql-in-routes': 'error',
      // 规则 7：repository 查询函数首参必须是 userId
      'fitplan/require-user-id-first-param': 'error',
      // 规则 8：体重只能由 weightService 写
      'fitplan/no-weight-write-outside-service': 'error',
    },
  },

  // ===== web/：浏览器 + uni-app =====
  // ⚠️ vue.configs['flat/recommended'] 在 eslint-plugin-vue v10 是【数组】，
  //    必须作为独立的配置元素展开，不能塞进 rules 里
  ...vue.configs['flat/recommended'],
  {
    files: ['web/src/**/*.vue'],
    languageOptions: {
      // ⚠️ .vue 必须由 vue-eslint-parser 解析，并把类型信息转发给 @typescript-eslint/parser，
      //    否则 typed rules（如 await-thenable）会报"没有类型信息"
      parser: vueParser,
      parserOptions: {
        // ⚠️ 顶层开了 projectService，这里显式给 project 时必须关掉它
        projectService: false,
        parser: tsParser,
        project: './web/tsconfig.json',
        extraFileExtensions: ['.vue'],
      },
      globals: { ...globals.browser },
    },
  },
  {
    files: ['web/src/**/*.{ts,vue}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        // uni-app 的全局 API（uni.xxx）
        uni: 'readonly',
        wx: 'readonly',
      },
    },
    plugins: { vue },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/html-self-closing': 'off',
      'vue/attributes-order': 'off',
      'vue/require-default-prop': 'off',
    },
  },

  // ===== 全局自定义规则 =====
  {
    files: ['**/*.ts', '**/*.vue'],
    rules: {
      // 规则 1：禁 any
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',

      // 规则 2：禁 ts-ignore
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-expect-error': 'allow-with-description', 'ts-ignore': true, 'ts-nocheck': true },
      ],

      // 规则 5：禁 console.log
      'no-console': ['error', { allow: ['error', 'warn'] }],

      '@typescript-eslint/require-await': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'no-implicit-coercion': ['error', { boolean: false }],
    },
  },

  // ===== scripts/：开发工具，输出到 stdout 是本意 =====
  {
    files: ['scripts/**/*.ts'],
    rules: {
      'no-console': 'off',
      // 脚本要打印 JSON 响应，天然是 any
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'no-useless-assignment': 'off',
    },
  },

  // ===== Fastify 路由：handler 约定是 async，即便当前没有 await =====
  // ⚠️ 必须放在【全局块之后】—— flat config 里最后匹配的块覆盖前面的
  {
    files: ['server/src/routes/**/*.ts', 'server/src/plugins/**/*.ts'],
    rules: {
      // ⚠️ plugins/ 里的 async 是【必须的】——
      //    fastify-plugin 的 fp() 收到非 Promise 返回值会当成 callback 风格并等待 done()
      '@typescript-eslint/require-await': 'off',
    },
  },

  // ===== ESLint 插件自身：操作的是未类型化的 AST 节点 =====
  {
    files: ['eslint-rules/**/*.js'],
    rules: {
      // ESLint 规则实现天然要访问 any 类型的 AST，这里豁免类型安全类规则
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  // prettier 必须放最后
  prettier,
);
