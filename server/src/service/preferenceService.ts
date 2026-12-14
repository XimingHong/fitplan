import {
  buildConstraints,
  CONDITION_RULES,
  guessConditionKey,
  type AvoidConstraint,
  type ConditionKey,
  type ConditionSeverity,
  type ExercisePreference,
  type Part,
  type Pattern,
  type UserConditionInput,
} from '@fit/shared';
import type { PreferenceRepo } from '../repository/preferenceRepo.js';
import { AppError } from '../lib/errors.js';

/**
 * 锻炼偏好 + 运动损伤 的业务逻辑
 *
 * ⚠️ **隐私红线（本模块最重要的约束）**：
 *   1. 损伤的 `description`（用户自述）**绝不进 LLM 的 facts**
 *   2. 损伤的 label / guidance **也绝不进 LLM** —— 它们描述了用户的健康状况
 *   3. 损伤相关的一切建议由**本地规则引擎**生成
 *   4. 偏好（喜欢的类型/时长/强度）不是敏感信息，可以进 LLM
 */

/** 前端需要的条件视图（不含用户自述的完整原文，但含摘要） */
export interface ConditionView {
  id: number;
  key: ConditionKey;
  label: string;
  bodyPart: string;
  severity: ConditionSeverity;
  severityLabel: string;
  /** 用户自述（前端自己展示；不进 LLM） */
  description: string | null;
  /** 该损伤的避让说明（不进 LLM） */
  guidance: string;
  alternatives: string[];
  avoidParts: Part[];
  avoidPatterns: Pattern[];
  createdAt: string;
}

export interface PreferenceServiceDeps {
  repo: PreferenceRepo;
}

export function createPreferenceService(deps: PreferenceServiceDeps) {
  const { repo } = deps;

  // ===== 偏好 =====

  const getPreference = (userId: number): ExercisePreference => repo.getOrDefault(userId);

  const savePreference = (userId: number, pref: ExercisePreference): ExercisePreference => {
    repo.save(userId, pref);
    return repo.getOrDefault(userId);
  };

  // ===== 运动损伤 =====

  const listConditions = (userId: number): ConditionView[] =>
    repo.listConditions(userId).map((row) => {
      const rule = CONDITION_RULES[row.condition_key as ConditionKey] ?? CONDITION_RULES.custom;
      return {
        id: row.id,
        key: row.condition_key as ConditionKey,
        label: rule.label,
        bodyPart: row.body_part,
        severity: row.severity as ConditionSeverity,
        severityLabel: severityLabel(row.severity as ConditionSeverity),
        description: row.description,
        guidance: rule.guidance,
        alternatives: [...rule.alternatives],
        avoidParts: parseArray(row.avoid_parts) as Part[],
        avoidPatterns: parseArray(row.avoid_patterns) as Pattern[],
        createdAt: row.created_at,
      };
    });

  /**
   * 新增损伤
   *
   * ⚠️ 允许用户自由输入 —— 用关键词猜类型，猜不到就按 'custom' 存，
   *    并让用户显式勾选要避开的部位/模式。
   *    宁可让用户多勾一次，也不要猜错部位然后排错动作。
   */
  const addCondition = (
    userId: number,
    input: {
      /** 预设 key；用户自由输入时传 null */
      conditionKey?: ConditionKey | null | undefined;
      /** 用户自由输入的描述（用来猜类型） */
      description?: string | null | undefined;
      bodyPart?: string | null | undefined;
      severity?: ConditionSeverity | undefined;
      avoidParts?: Part[] | undefined;
      avoidPatterns?: Pattern[] | undefined;
    },
  ): ConditionView => {
    const description = input.description?.trim() ?? '';

    let key: ConditionKey;
    if (input.conditionKey && CONDITION_RULES[input.conditionKey]) {
      key = input.conditionKey;
    } else if (description.length > 0) {
      key = guessConditionKey(description) ?? 'custom';
    } else {
      throw AppError.validation('请选择损伤类型或填写描述');
    }

    const rule = CONDITION_RULES[key];
    const severity = input.severity ?? 'mild';

    // custom 且用户没显式指定 → 至少要有一个避让条件，否则这条记录没有意义
    if (key === 'custom') {
      const hasAvoid =
        (input.avoidParts?.length ?? 0) > 0 || (input.avoidPatterns?.length ?? 0) > 0;
      if (!hasAvoid) {
        throw AppError.validation('自定义损伤需要至少指定一个要避开的部位或动作类型');
      }
    }

    const id = repo.addCondition(userId, {
      conditionKey: key,
      bodyPart: input.bodyPart?.trim() || rule.bodyPart,
      severity,
      description: description.length > 0 ? description : null,
      avoidParts: input.avoidParts ?? [],
      avoidPatterns: input.avoidPatterns ?? [],
    });

    const created = repo.findCondition(userId, id);
    if (!created) throw AppError.notFound('损伤记录创建失败');
    return listConditions(userId).find((c) => c.id === id) as ConditionView;
  };

  const updateCondition = (
    userId: number,
    id: number,
    input: {
      conditionKey?: ConditionKey | undefined;
      bodyPart?: string | undefined;
      severity?: ConditionSeverity | undefined;
      description?: string | null | undefined;
      avoidParts?: Part[] | undefined;
      avoidPatterns?: Pattern[] | undefined;
    },
  ): ConditionView => {
    // ⚠️ 改类型时 body_part 要跟着变（它是由规则表推导的展示字段）
    const bodyPart =
      input.bodyPart ??
      (input.conditionKey
        ? (CONDITION_RULES[input.conditionKey] ?? CONDITION_RULES.custom).bodyPart
        : undefined);

    const ok = repo.updateCondition(userId, id, { ...input, bodyPart });
    if (!ok) throw AppError.notFound('损伤记录不存在');
    return listConditions(userId).find((c) => c.id === id) as ConditionView;
  };

  const removeCondition = (userId: number, id: number): boolean => {
    const ok = repo.removeCondition(userId, id);
    if (!ok) throw AppError.notFound('损伤记录不存在');
    return ok;
  };

  /** 清空全部损伤（隐私指引里的"删除全部健康数据"入口） */
  const clearConditions = (userId: number): number => repo.clearConditions(userId);

  /**
   * 取当前用户的避让约束（给编排器用）
   *
   * ⚠️ 返回值会进入训练计划的编排过程，但**不会**进入 LLM。
   */
  const getConstraints = (userId: number): AvoidConstraint[] => {
    const rows = repo.listConditions(userId);
    const inputs: UserConditionInput[] = rows.map((row) => ({
      key: row.condition_key as ConditionKey,
      severity: row.severity as ConditionSeverity,
      ...(row.description ? { description: row.description } : {}),
      avoidParts: parseArray(row.avoid_parts) as Part[],
      avoidPatterns: parseArray(row.avoid_patterns) as Pattern[],
    }));
    return buildConstraints(inputs);
  };

  /** 是否有任何损伤（前端用来决定要不要显示安全提示） */
  const hasConditions = (userId: number): boolean => repo.listConditions(userId).length > 0;

  /**
   * 最近一条损伤记录的时间
   *
   * ⚠️ 用途：判断【现有训练计划是不是在用户添加损伤之前生成的】——
   *    那样的话计划里还留着不安全的动作，光提示"避开 N 个动作"是不够的，
   *    得告诉用户"建议重新生成"。
   */
  const latestConditionAt = (userId: number): string | null => {
    const rows = repo.listConditions(userId);
    if (rows.length === 0) return null;
    let latest = '';
    for (const r of rows) {
      if (r.updated_at > latest) latest = r.updated_at;
    }
    return latest.length > 0 ? latest : null;
  };

  return {
    getPreference,
    savePreference,
    listConditions,
    addCondition,
    updateCondition,
    removeCondition,
    clearConditions,
    getConstraints,
    hasConditions,
    latestConditionAt,
  };
}

export type PreferenceService = ReturnType<typeof createPreferenceService>;

function severityLabel(s: ConditionSeverity): string {
  return s === 'severe' ? '较重' : s === 'moderate' ? '中等' : '轻微';
}

function parseArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
