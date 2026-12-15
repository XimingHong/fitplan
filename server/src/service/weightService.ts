import type { WeightRepo } from '../repository/weightRepo.js';
import type { ProfileRepo } from '../repository/profileRepo.js';
import { AppError } from '../lib/errors.js';
import { todayString } from './profileService.js';

/**
 * 体重服务 —— 体重的【唯一写入口】（§10.3.1 规则二）
 *
 * 为什么要有唯一入口：
 *   - `weight_log` 是唯一真相源（历史序列）
 *   - `user_profile.weight_kg` 是它的缓存（首页高频读）
 *   - 两处都存体重，如果没有唯一入口，必然出现"改了 A 没改 B"的分叉
 *
 * 写入路径只有这一条：
 *   weight_log → profile.weight_kg → 标记派生缓存失效 → 重算目标
 */

export interface WeightServiceDeps {
  weightRepo: WeightRepo;
  profileRepo: ProfileRepo;
  /** 重算目标（profileService.recompute） */
  recompute: (userId: number) => void;
}

export function createWeightService(deps: WeightServiceDeps) {
  const { weightRepo, profileRepo, recompute } = deps;

  /** 记录体重 */
  const record = (
    userId: number,
    input: { date?: string; weightKg: number; bodyFatPct?: number | null; note?: string | null },
  ): void => {
    if (!(input.weightKg > 0) || input.weightKg > 500) {
      throw AppError.validation('体重必须在 0-500kg 之间');
    }
    const date = input.date ?? todayString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw AppError.validation('日期格式必须是 YYYY-MM-DD');
    }

    weightRepo.upsert(userId, date, input.weightKg, input.bodyFatPct ?? null, input.note ?? null);

    // ⚠️ 档案缓存必须等于【最新一条】体重记录，不是【刚记的这条】。
    //    补记历史日期（例：补 12-02，但最新是 12-05）时，
    //    直接写 input.weightKg 会把档案体重覆盖成旧值，
    //    连带把 BMR/TDEE/目标热量全带偏。
    const latest = weightRepo.findLatest(userId);
    profileRepo.setWeight(userId, latest?.weight_kg ?? input.weightKg);
    // 派生缓存失效 → 重算
    profileRepo.markDerivedStale(userId);
    recompute(userId);
  };

  /** 删除某天的体重记录，并把档案体重回滚到上一条 */
  const remove = (userId: number, date: string): void => {
    const changed = weightRepo.remove(userId, date);
    if (changed === 0) throw AppError.notFound(`没有 ${date} 的体重记录`);

    const latest = weightRepo.findLatest(userId);
    if (latest) {
      profileRepo.setWeight(userId, latest.weight_kg);
    } else {
      // 没有记录了 → 档案体重无从回滚，只能让派生缓存失效并提示重新填写
      profileRepo.markDerivedStale(userId);
    }
    profileRepo.markDerivedStale(userId);
    recompute(userId);
  };

  return { record, remove };
}

export type WeightService = ReturnType<typeof createWeightService>;
