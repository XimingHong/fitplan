import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api, type Profile, type ProfileInput, type Targets } from '@/api';

/**
 * 档案 store
 *
 * ⚠️ 持久化用 pinia-plugin-persistedstate + 自定义 storage（适配 uni.setStorageSync）
 */

export const useProfileStore = defineStore(
  'profile',
  () => {
    const profile = ref<Profile | null>(null);
    const targets = ref<Targets | null>(null);
    const loading = ref(false);

    /** 是否有档案（决定首页显示引导还是数据） */
    const hasProfile = computed(() => profile.value !== null);

    /** 今日目标热量 */
    const targetKcal = computed(() => targets.value?.targetKcal ?? 0);

    const load = async (): Promise<void> => {
      loading.value = true;
      try {
        const view = await api.profile.get();
        profile.value = view.profile;
        targets.value = view.targets;
      } catch {
        // 还没有档案 —— 不算错误
        profile.value = null;
        targets.value = null;
      } finally {
        loading.value = false;
      }
    };

    const save = async (input: ProfileInput): Promise<void> => {
      const view = await api.profile.save(input);
      profile.value = view.profile;
      targets.value = view.targets;
    };

    /** 体重变化后刷新目标（不重新拉档案） */
    const refreshTargets = async (): Promise<void> => {
      const view = await api.profile.get();
      profile.value = view.profile;
      targets.value = view.targets;
    };

    return { profile, targets, loading, hasProfile, targetKcal, load, save, refreshTargets };
  },
  {
    persist: {
      // ⚠️ v4 用 pick（不是 paths）
      pick: ['profile', 'targets'],
    },
  },
);
