/**
 * 本项目专属的 ESLint 规则（§3.5 / §10.3.1 规则七）
 *
 * 这些规则检查的是 **TypeScript 语法结构**（函数签名、AST 节点），不是字符串内容，
 * 因此零误报、可实现。
 *
 * ⚠️ 刻意**没有**"检查 SQL 字符串里有没有 user_id"的规则 —— SQL 是字符串，
 *    正则会漏报（JOIN meals 复数表名）也会误报（WHERE id IN (SELECT ... WHERE user_id=?)），
 *    误报一大就会催生 eslint-disable，规则形同虚设。
 *    多用户隔离靠「签名规则 + 隔离视图 + 集成测试」三道防线。
 */

/** @type {import('eslint').Rule.RuleModule} */
const noSqlInRoutes = {
  meta: {
    type: 'problem',
    docs: {
      description: '禁止在 route 层直接写 SQL —— SQL 只能出现在 repository/ 层',
    },
    schema: [],
    messages: {
      noSql: 'route 层不得直接执行 SQL。请把查询移到 repository/，由 service 编排。',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') return;
        const prop = node.callee.property;
        if (prop.type !== 'Identifier') return;
        if (
          prop.name !== 'prepare' &&
          prop.name !== 'exec' &&
          prop.name !== 'all' &&
          prop.name !== 'get'
        ) {
          return;
        }
        // db.prepare(...) / db.exec(...)
        const obj = node.callee.object;
        if (obj.type !== 'Identifier') return;
        if (obj.name !== 'db' && obj.name !== 'database' && obj.name !== 'sqlite') return;

        const file = context.filename;
        if (!file.includes('/server/src/routes/')) return;

        context.report({ node, messageId: 'noSql' });
      },
    };
  },
};

/** @type {import('eslint').Rule.RuleModule} */
const requireUserIdFirstParam = {
  meta: {
    type: 'problem',
    docs: {
      description: 'repository 的查询函数第一个参数必须是 userId: number',
    },
    schema: [],
    messages: {
      requireUserId:
        'repository 查询函数的第一个参数必须是 userId: number —— 这样"忘记加用户过滤"在类型层面就做不到。',
    },
  },
  create(context) {
    const file = context.filename;
    if (!file.includes('/server/src/repository/')) return {};

    /** @param {any} fn */
    function check(fn) {
      if (!fn || (fn.type !== 'ArrowFunctionExpression' && fn.type !== 'FunctionExpression'))
        return;
      const first = fn.params[0];
      const isUserId =
        first &&
        first.type === 'Identifier' &&
        first.name === 'userId' &&
        first.typeAnnotation &&
        first.typeAnnotation.type === 'TSTypeAnnotation' &&
        first.typeAnnotation.typeAnnotation.type === 'TSNumberKeyword';

      // 允许无参的纯查询（如 selectAllDistinct）？不允许 —— 一律要求 userId
      if (!isUserId) {
        context.report({ node: fn, messageId: 'requireUserId' });
      }
    }

    // ⚠️ 只检查 VariableDeclarator（`const x = (...) => {}`）——
    //    不检查 return 对象里的 Property，否则同一个函数会被报两次，
    //    导致 eslint-disable 注释的位置对不上。
    return {
      VariableDeclarator(node) {
        if (node.init) check(node.init);
      },
    };
  },
};

/** @type {import('eslint').Rule.RuleModule} */
const noWeightWriteOutsideService = {
  meta: {
    type: 'problem',
    docs: {
      description: '体重的唯一真相源是 weight_log —— 只允许 weightService 写它和 profile.weight_kg',
    },
    schema: [],
    messages: {
      noWeightWrite:
        '体重的唯一写入口是 weightService.record()（weight_log → user_profile.weight_kg → 重算目标）。请改走该入口。',
    },
  },
  create(context) {
    const file = context.filename;
    if (!file.includes('/server/src/')) return {};
    if (file.includes('/server/src/service/weightService.ts')) return {};
    // repository 层由 repository 自己控制写入，service 层其他文件也不允许
    if (file.includes('/server/src/repository/weightRepo.ts')) return {};
    if (file.includes('/server/src/repository/profileRepo.ts')) return {};

    return {
      CallExpression(node) {
        if (node.callee.type !== 'MemberExpression') return;
        const prop = node.callee.property;
        if (prop.type !== 'Identifier') return;
        const obj = node.callee.object;
        // 只拦 weightRepo.* / profileRepo.* 的相关方法
        if (obj.type !== 'Identifier') return;
        if (obj.name !== 'weightRepo' && obj.name !== 'profileRepo') return;
        // ⚠️ 只拦【真相源写入】与【缓存同步】：
        //    weightRepo.upsert/remove 写的是唯一真相源
        //    profileRepo.setWeight 写的是缓存 —— 两者都必须经过 weightService
        const hit = ['upsert', 'remove', 'setWeight', 'markDerivedStale'];
        if (!hit.includes(prop.name)) return;

        // 允许 profileRepo.setWeight（仓库内部封装）—— 但调用点必须在 weightService
        context.report({ node, messageId: 'noWeightWrite' });
      },
    };
  },
};

export default {
  rules: {
    'no-sql-in-routes': noSqlInRoutes,
    'require-user-id-first-param': requireUserIdFirstParam,
    'no-weight-write-outside-service': noWeightWriteOutsideService,
  },
};
