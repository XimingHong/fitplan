import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ok } from '../lib/errors.js';
import { requireOwnerId } from '../plugins/request-context.js';
import type { PreferenceService } from '../service/preferenceService.js';
import {
  CONDITION_RULES,
  INJURY_DISCLAIMER,
  PREFERENCE_PRIVACY_NOTE,
  SEVERITY_LABEL,
} from '@fit/shared';

/**
 * 锻炼偏好 + 运动损伤 路由
 *
 * ⚠️ 这些接口处理**敏感个人信息（健康信息）**：
 *   · 不写进访问日志的 body（Fastify 默认不记 body，安全）
 *   · 错误信息不回显用户自述内容
 *   · 响应里【不】返回其他用户的数据（ownerId 过滤）
 */

const PART_KEYS = [
  'chest',
  'back',
  'legs',
  'shoulders',
  'biceps',
  'triceps',
  'core',
  'full_body',
  'cardio',
  'glutes',
] as const;

const PATTERN_KEYS = [
  'squat',
  'hinge',
  'horizontal_push',
  'horizontal_pull',
  'vertical_push',
  'vertical_pull',
  'isolation',
  'rotation',
  'carry',
] as const;

const PREF_TYPES = ['strength', 'cardio', 'mobility', 'core', 'hiit', 'stretching'] as const;
const INTENSITIES = ['light', 'moderate', 'challenging'] as const;
const TIMES = ['any', 'morning', 'noon', 'afternoon', 'evening'] as const;
const EXPERIENCES = ['auto', 'newcomer', 'few_months', 'year_plus'] as const;
const SEVERITIES = ['mild', 'moderate', 'severe'] as const;
const CONDITION_KEYS = [
  'knee',
  'ankle',
  'hip',
  'lower_back',
  'neck',
  'shoulder',
  'elbow',
  'wrist',
  'core',
  'cardio',
  'recovery',
  'custom',
] as const;

const preferenceSchema = z.object({
  preferredTypes: z.array(z.enum(PREF_TYPES)).max(6).default([]),
  avoidTypes: z.array(z.enum(PREF_TYPES)).max(6).default([]),
  sessionMinutes: z.number().int().min(10).max(180).default(45),
  intensity: z.enum(INTENSITIES).default('moderate'),
  preferredTime: z.enum(TIMES).default('any'),
  experience: z.enum(EXPERIENCES).default('auto'),
  cardioMinutes: z.number().int().min(0).max(60).default(0),
  notes: z.string().max(500).nullish(),
});

export async function registerPreferenceRoutes(
  app: FastifyInstance,
  deps: { preferenceService: PreferenceService },
): Promise<void> {
  const { preferenceService } = deps;

  // ===== 锻炼偏好 =====

  app.get('/api/preferences/exercise', async (request) => {
    const ownerId = requireOwnerId(request);
    return ok({
      preference: preferenceService.getPreference(ownerId),
      privacyNote: PREFERENCE_PRIVACY_NOTE,
    });
  });

  app.put('/api/preferences/exercise', async (request) => {
    const ownerId = requireOwnerId(request);
    const body = preferenceSchema.parse(request.body);
    const saved = preferenceService.savePreference(ownerId, {
      ...body,
      ...(body.notes !== undefined ? { notes: body.notes } : {}),
    });
    return ok({ preference: saved });
  });

  // ===== 运动损伤（敏感信息）=====

  /** 全部损伤 + 免责声明 + 隐私说明 */
  app.get('/api/conditions', async (request) => {
    const ownerId = requireOwnerId(request);
    return ok({
      conditions: preferenceService.listConditions(ownerId),
      disclaimer: INJURY_DISCLAIMER,
      privacyNote: PREFERENCE_PRIVACY_NOTE,
    });
  });

  /** 可选损伤类型（前端下拉框）+ 每个类型的说明与替代方向 */
  app.get('/api/conditions/options', async (request) => {
    requireOwnerId(request);
    const options = CONDITION_KEYS.map((key) => {
      const rule = CONDITION_RULES[key];
      return {
        key,
        label: rule.label,
        bodyPart: rule.bodyPart,
        loadSummary: rule.loadSummary,
        alternatives: [...rule.alternatives],
        severityOptions: SEVERITIES.map((s) => ({
          value: s,
          label: SEVERITY_LABEL[s],
        })),
      };
    });
    return ok({ options });
  });

  app.post('/api/conditions', async (request, reply) => {
    const ownerId = requireOwnerId(request);
    const body = z
      .object({
        conditionKey: z.enum(CONDITION_KEYS).nullish(),
        description: z.string().max(300).nullish(),
        bodyPart: z.string().max(30).nullish(),
        severity: z.enum(SEVERITIES).default('mild'),
        avoidParts: z.array(z.enum(PART_KEYS)).max(10).default([]),
        avoidPatterns: z.array(z.enum(PATTERN_KEYS)).max(9).default([]),
      })
      .parse(request.body);

    const created = preferenceService.addCondition(ownerId, {
      conditionKey: body.conditionKey ?? null,
      description: body.description ?? null,
      severity: body.severity,
      avoidParts: body.avoidParts,
      avoidPatterns: body.avoidPatterns,
      ...(body.bodyPart !== undefined ? { bodyPart: body.bodyPart } : {}),
    });
    return reply.status(201).send(ok(created));
  });

  app.patch('/api/conditions/:id', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const body = z
      .object({
        // ⚠️ 类型可改 —— 前端允许重新选择，改了就得真的生效
        conditionKey: z.enum(CONDITION_KEYS).optional(),
        severity: z.enum(SEVERITIES).optional(),
        description: z.string().max(300).nullish(),
        avoidParts: z.array(z.enum(PART_KEYS)).max(10).optional(),
        avoidPatterns: z.array(z.enum(PATTERN_KEYS)).max(9).optional(),
      })
      .parse(request.body);

    return ok(
      preferenceService.updateCondition(ownerId, params.id, {
        ...(body.conditionKey !== undefined ? { conditionKey: body.conditionKey } : {}),
        ...(body.severity !== undefined ? { severity: body.severity } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.avoidParts !== undefined ? { avoidParts: body.avoidParts } : {}),
        ...(body.avoidPatterns !== undefined ? { avoidPatterns: body.avoidPatterns } : {}),
      }),
    );
  });

  app.delete('/api/conditions/:id', async (request) => {
    const ownerId = requireOwnerId(request);
    const params = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const removed = preferenceService.removeCondition(ownerId, params.id);
    return ok({ removed });
  });

  /** 一键清空全部健康数据（隐私指引要求提供删除入口） */
  app.delete('/api/conditions', async (request) => {
    const ownerId = requireOwnerId(request);
    const deleted = preferenceService.clearConditions(ownerId);
    return ok({ deleted });
  });

  /** 预览：当前避让约束会排除哪些动作（不进 LLM） */
  app.get('/api/conditions/constraints', async (request) => {
    const ownerId = requireOwnerId(request);
    const constraints = preferenceService.getConstraints(ownerId);
    return ok({
      constraints: constraints.map((c) => ({
        key: c.key,
        label: c.label,
        severity: c.severity,
        avoidParts: c.avoidParts,
        avoidPatterns: c.avoidPatterns,
        avoidEquipment: c.avoidEquipment,
        maxDifficulty: c.maxDifficulty,
        guidance: c.guidance,
        alternatives: c.alternatives,
      })),
    });
  });

  return undefined;
}
