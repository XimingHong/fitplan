import type { Difficulty, EquipmentType, ExerciseSeed, Part, Pattern } from './training.js';

/**
 * 运动损伤 / 功能损伤的避让规则（§新增）
 *
 * ⚠️ **这不是医疗建议，也不是诊断工具。**
 *    这里做的是"保守的动作筛选"：把已知会加重某部位负担的动作模式排掉，
 *    换成同训练目的但负荷更低的替代动作。它**不能**判断用户的伤情，
 *    也不能替代康复师/医生的判断。
 *
 * ⚠️ **隐私红线**：本模块的产出（含 guidance、label）**绝不进入 LLM 的 facts**。
 *    运动损伤属于《个人信息保护法》定义的敏感个人信息（健康信息），
 *    发给第三方模型 = 向第三方传输敏感个人信息，需要单独同意。
 *    所以带损伤的建议一律由本地规则引擎生成（见 adviceService 的 rule 分支）。
 */

/** 预设损伤类型 */
export type ConditionKey =
  | 'knee'
  | 'ankle'
  | 'hip'
  | 'lower_back'
  | 'neck'
  | 'shoulder'
  | 'elbow'
  | 'wrist'
  | 'core'
  | 'cardio'
  | 'recovery'
  | 'custom';

/** 严重程度 */
export type ConditionSeverity = 'mild' | 'moderate' | 'severe';

/**
 * 预设规则表
 *
 * ⚠️ 规则粒度是【训练部位 + 动作模式】，不是具体动作 —— 因为同一个模式里
 *    有安全动作也有危险动作（例：hinge 里"臀桥"对膝盖安全，"硬拉"就不安全）。
 *    所以我们**只避让明确有风险的模式**（深蹲/负重旋转/过头推拉），
 *    并且把"同模式内的替代动作"交给编排器的 alternatives 链去处理。
 */
export interface ConditionRule {
  key: ConditionKey;
  /** 中文名（展示用） */
  label: string;
  /** 受影响的部位（展示用） */
  bodyPart: string;
  /** 一句话说明这个部位在训练里主要受什么负荷 */
  loadSummary: string;
  /** 避开的动作模式 */
  avoidPatterns: Pattern[];
  /** 避开的训练部位（整组排除） */
  avoidParts: Part[];
  /** 避开的器械 */
  avoidEquipment: EquipmentType[];
  /** 强度上限（null = 不限制） */
  maxDifficulty: Difficulty | null;
  /** 替代方向（中文，给用户看的） */
  alternatives: string[];
  /** 训练建议（不含诊断、不含治疗） */
  guidance: string;
}

/**
 * 预设规则表（12 种）
 *
 * ⚠️ 每条 guidance 都刻意写成"训练层面"的措辞（避开什么、换成什么），
 *    不写任何诊断/治疗建议 —— 那是医生的活。
 */
export const CONDITION_RULES: Readonly<Record<ConditionKey, ConditionRule>> = {
  knee: {
    key: 'knee',
    label: '膝关节',
    bodyPart: '膝盖',
    loadSummary: '深蹲、弓步等动作会让膝关节承受数倍体重的压力',
    avoidPatterns: ['squat'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: [
      '臀桥（髋主导，膝压力小）',
      '靠墙静蹲（浅幅度）',
      '坐姿腿举（轻重量）',
      '低冲击有氧',
    ],
    guidance:
      '避免大重量深蹲与弓步类动作。把腿日的主项换成臀桥或坐姿腿举，' +
      '股四头肌和臀肌照样练得到，膝关节的冲击却小得多。',
  },
  ankle: {
    key: 'ankle',
    label: '踝关节',
    bodyPart: '脚踝',
    loadSummary: '深蹲与单腿动作需要踝关节大幅背屈，脚踝扭伤史尤其明显',
    avoidPatterns: ['squat'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: ['髋铰链类（臀桥）', '划船与推举（上肢为主）', '游泳或骑行（有氧）'],
    guidance:
      '避免需要脚踝深蹲位背屈的动作，也避免单腿站立类动作。' +
      '改成以髋铰链和上肢为主的动作，训练效果保留，踝关节不用反复压在活动末端。',
  },
  hip: {
    key: 'hip',
    label: '髋关节',
    bodyPart: '髋部',
    loadSummary: '大重量髋铰链和深蹲会显著增加髋关节的剪切力',
    avoidPatterns: ['hinge', 'squat'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: ['中等重量髋铰链（轻负荷）', '水平推拉动作', '核心与上肢训练'],
    guidance:
      '避免大重量髋铰链和深蹲。把强度降下来、幅度收小，' +
      '用水平推拉和核心动作补上训练量，髋部负荷可控。',
  },
  lower_back: {
    key: 'lower_back',
    label: '腰椎/下背',
    bodyPart: '腰部',
    loadSummary: '负重脊柱屈伸与旋转会明显增加椎间盘压力',
    avoidPatterns: ['hinge', 'rotation'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: [
      '死虫式、鸟狗式（中性脊柱核心）',
      '臀桥（脊柱中立）',
      '水平推拉动作',
      '平板支撑',
    ],
    guidance:
      '避免负重俯身、硬拉和负重旋转这些"腰椎屈伸+旋转"叠加的动作。' +
      '核心训练改成死虫式、鸟狗式这类脊柱保持中性的动作 —— 练的核心一样，腰痛不加重。',
  },
  neck: {
    key: 'neck',
    label: '颈椎',
    bodyPart: '颈部',
    loadSummary: '过头动作与引体向上会让颈椎承受全身体重',
    avoidPatterns: ['vertical_push', 'vertical_pull'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: ['中立握划船', '肩胛稳定训练', '低位划船（不后仰）'],
    guidance:
      '避免需要"手臂过头 + 身体后仰"的动作（过头推举、引体向上）。' +
      '背部训练改用中立握划船和肩胛稳定类动作，颈椎不用承重。',
  },
  shoulder: {
    key: 'shoulder',
    label: '肩关节',
    bodyPart: '肩膀',
    loadSummary: '过头推举、卧推的肩前侧受压，以及过头位的手臂动作',
    avoidPatterns: ['vertical_push', 'vertical_pull'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: ['中立握划船', '弹力带肩外旋', '低位面拉（不痛范围内）'],
    guidance:
      '避免过头推举和引体向上这类肩关节被推到活动末端的动作。' +
      '肩部训练改成中立握和弹力带外旋，肩袖力量能练到，关节不被挤压。',
  },
  elbow: {
    key: 'elbow',
    label: '肘关节',
    bodyPart: '肘部',
    loadSummary: '推拉类动作时肘关节是主要传力点，网球肘/高尔夫肘多源于此',
    avoidPatterns: ['horizontal_push', 'horizontal_pull'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: ['中立握（对握）推拉', '肩胛稳定训练', '核心与下肢训练'],
    guidance:
      '避免大重量窄握的推拉动作（肘伸展负荷最大）。' +
      '改成中立握或对握，肘关节压力显著下降，训练目的不受影响。',
  },
  wrist: {
    key: 'wrist',
    label: '腕关节',
    bodyPart: '手腕',
    loadSummary: '俯卧撑、划船时手腕要支撑整个身体重量',
    avoidPatterns: ['horizontal_push', 'horizontal_pull'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: ['中立握器械（不屈腕）', '弹力带划船', '肩背激活训练'],
    guidance:
      '避免手腕需要极度伸展的动作（标准俯卧撑、杠铃划船）。' +
      '用中立握器械或弹力带，腕关节保持中立位也能完成同样的训练。',
  },
  core: {
    key: 'core',
    label: '腹部/核心',
    bodyPart: '腹部',
    loadSummary: '腹直肌分离或腹部术后，卷腹类的腰椎屈伸负荷会加重症状',
    avoidPatterns: ['rotation', 'hinge'],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: ['死虫式', '鸟狗式', '侧平板（腹横肌为主）', '臀桥'],
    guidance:
      '避免卷腹、仰卧起坐这类"反复卷起脊柱"的动作，也避免负重旋转。' +
      '改练死虫式、鸟狗式这类脊柱不动的核心动作 —— 更安全，而且对深层核心更有效。',
  },
  cardio: {
    key: 'cardio',
    label: '心血管/血压',
    bodyPart: '心肺',
    loadSummary: '大重量需要屏气用力（Valsalva），会瞬间抬高血压',
    avoidPatterns: [],
    avoidParts: [],
    avoidEquipment: ['barbell'],
    maxDifficulty: 'intermediate',
    alternatives: ['中低强度有氧（快走、骑行）', '轻重量多次数', '避免屏气用力的动作'],
    guidance:
      '避免大重量憋气用力的动作 —— 举重时屏气会瞬间抬高血压。' +
      '训练时呼气发力、重量降一档，有氧改成快走或骑行这类中低强度项目。',
  },
  recovery: {
    key: 'recovery',
    label: '术后/恢复期',
    bodyPart: '全身',
    loadSummary: '任何超出医嘱范围的动作都可能影响恢复',
    avoidPatterns: ['squat', 'hinge', 'rotation', 'carry'],
    avoidParts: [],
    avoidEquipment: ['barbell', 'machine'],
    maxDifficulty: 'beginner',
    alternatives: ['徒手活动度训练', '呼吸与轻度拉伸', '按医嘱进行的康复动作'],
    guidance:
      '恢复期只做医嘱范围内的动作。这里生成的计划只保留低强度徒手活动，' +
      '具体能不能加量，请以你的康复师或医生的意见为准。',
  },
  custom: {
    key: 'custom',
    label: '自定义',
    bodyPart: '自定义',
    loadSummary: '由你自己指定要避开的部位和动作',
    avoidPatterns: [],
    avoidParts: [],
    avoidEquipment: [],
    maxDifficulty: null,
    alternatives: [],
    guidance: '已按你指定的部位和动作模式排除了相关动作。',
  },
};

/** 严重程度对规则的影响 */
export interface SeverityEffect {
  /** 是否启用「避让模式」 */
  usePatterns: boolean;
  /** 是否启用「避让部位」 */
  useParts: boolean;
  /** 是否启用强度上限 */
  useDifficulty: boolean;
}

/**
 * 严重程度 → 规则启用范围
 *
 * - mild（轻微）：只避开最明确的��险模式
 * - moderate（中等）：模式 + 部位 + 强度上限
 * - severe（较重）：模式 + 部位 + 更严格的强度上限
 */
export const SEVERITY_EFFECT: Readonly<Record<ConditionSeverity, SeverityEffect>> = {
  mild: { usePatterns: true, useParts: false, useDifficulty: false },
  moderate: { usePatterns: true, useParts: true, useDifficulty: true },
  severe: { usePatterns: true, useParts: true, useDifficulty: true },
};

/**
 * 严重程度 → 统一的难度上限
 *
 * ⚠️ 规则表里多数规则的 maxDifficulty 是 null（那个损伤不影响动作难度，只影响模式）。
 *    但"较重"这个程度本身就应该收紧强度 —— 所以这里给每个严重程度一个统一的封顶，
 *    再与规则自身的上限取更严的那个。
 */
export const SEVERITY_DIFFICULTY_CAP: Readonly<Record<ConditionSeverity, Difficulty | null>> = {
  mild: null,
  moderate: 'intermediate',
  severe: 'beginner',
};

/** 用户自填的损伤 */
export interface UserConditionInput {
  /** 预设 key，或 'custom' */
  key: ConditionKey;
  severity: ConditionSeverity;
  /** 用户自述（敏感信息，绝不进 LLM） */
  description?: string;
  /** 自定义时用户显式指定的避让部位 */
  avoidParts?: Part[];
  /** 自定义时用户显式指定的避让模式 */
  avoidPatterns?: Pattern[];
}

/** 编排器用的避让约束 */
export interface AvoidConstraint {
  key: string;
  label: string;
  severity: ConditionSeverity;
  avoidParts: Part[];
  avoidPatterns: Pattern[];
  avoidEquipment: EquipmentType[];
  maxDifficulty: Difficulty | null;
  guidance: string;
  alternatives: string[];
}

/**
 * 构建避让约束
 *
 * ⚠️ 相同部位的多个损伤会合并（避免重复排除、避免重复提示）
 */
export function buildConstraints(conditions: readonly UserConditionInput[]): AvoidConstraint[] {
  // ⚠️ 先【按类型分组、取最严的严重程度】，再统一构建
  //
  //    之前的写法是"边遍历边合并"：第一次登记时按当时的 severity 算出
  //    maxDifficulty，后来只把 severity 字段提上去，**没有重算**。
  //    结果同样两条数据，登记顺序不同结果不同：
  //      先 mild 后 severe → maxDifficulty = null（漏了封顶）
  //      先 severe 后 mild → maxDifficulty = beginner
  //    分组后再构建就与顺序无关了。
  interface Group {
    severity: ConditionSeverity;
    inputs: UserConditionInput[];
  }
  const groups = new Map<ConditionKey, Group>();

  for (const cond of conditions) {
    const key = (CONDITION_RULES[cond.key] ?? CONDITION_RULES.custom).key;
    const cur = groups.get(key);
    if (!cur) {
      groups.set(key, { severity: cond.severity, inputs: [cond] });
      continue;
    }
    cur.inputs.push(cond);
    if (rankSeverity(cond.severity) > rankSeverity(cur.severity)) {
      cur.severity = cond.severity;
    }
  }

  const rank: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
  const out: AvoidConstraint[] = [];

  for (const [key, group] of groups) {
    const rule = CONDITION_RULES[key] ?? CONDITION_RULES.custom;
    const severity = group.severity;
    const effect = SEVERITY_EFFECT[severity] ?? SEVERITY_EFFECT.mild;

    const avoidPatterns = effect.usePatterns ? [...rule.avoidPatterns] : [];
    const avoidParts = effect.useParts ? [...rule.avoidParts] : [];

    // ⚠️ 用户【显式勾选】的部位/模式一律生效 —— 不只是"自定义"类型。
    //    用户在预设类型下额外勾了"要避开胸部"，那是明确表达，不能被静默丢掉。
    for (const cond of group.inputs) {
      if (cond.avoidPatterns) avoidPatterns.push(...cond.avoidPatterns);
      if (cond.avoidParts) avoidParts.push(...cond.avoidParts);
    }

    // 难度上限 = 严重程度统一封顶 与 规则自身上限，取更严的
    const caps: Array<Difficulty | null> = effect.useDifficulty
      ? [SEVERITY_DIFFICULTY_CAP[severity], rule.maxDifficulty]
      : [];
    const present = caps.filter((d): d is Difficulty => d !== null);
    const maxDifficulty: Difficulty | null =
      present.length === 0 ? null : present.reduce((acc, d) => (rank[d] < rank[acc] ? d : acc));

    out.push({
      key: rule.key,
      label: rule.label,
      severity,
      avoidParts: [...new Set(avoidParts)],
      avoidPatterns: [...new Set(avoidPatterns)],
      avoidEquipment: [...rule.avoidEquipment],
      maxDifficulty,
      guidance: rule.guidance,
      alternatives: [...rule.alternatives],
    });
  }

  return out;
}

function rankSeverity(s: ConditionSeverity): number {
  return s === 'severe' ? 2 : s === 'moderate' ? 1 : 0;
}

/**
 * 这个动作是否被某条约束排除
 *
 * @returns 命中的约束（没被排除则 null）
 */
export function findViolatingConstraint(
  ex: Pick<ExerciseSeed, 'part' | 'pattern' | 'equipment'>,
  constraints: readonly AvoidConstraint[],
): AvoidConstraint | null {
  for (const c of constraints) {
    if (c.avoidParts.includes(ex.part)) return c;
    if (c.avoidPatterns.includes(ex.pattern)) return c;
    if (c.avoidEquipment.includes(ex.equipment)) return c;
  }
  return null;
}

/** 动作是否被排除 */
export function isExcluded(
  ex: Pick<ExerciseSeed, 'part' | 'pattern' | 'equipment'>,
  constraints: readonly AvoidConstraint[],
): boolean {
  return findViolatingConstraint(ex, constraints) !== null;
}

/**
 * 约束给出的最高允许难度（多条约束取最严）
 */
export function difficultyLimit(constraints: readonly AvoidConstraint[]): Difficulty | null {
  const limits = constraints.map((c) => c.maxDifficulty).filter((d): d is Difficulty => d !== null);
  if (limits.length === 0) return null;

  const rank: Record<Difficulty, number> = { beginner: 0, intermediate: 1, advanced: 2 };
  return limits.reduce((min, d) => (rank[d] < rank[min] ? d : min));
}

/**
 * 从用户自由输入里猜损伤类型
 *
 * ⚠️ 只做关键词匹配，猜不到就返回 null（让用户自己选）——
 *    宁可让用户明确选择，也不要猜错部位然后排错动作。
 */
export function guessConditionKey(text: string): ConditionKey | null {
  const t = text.trim();
  if (t.length === 0) return null;

  const table: Array<[ConditionKey, string[]]> = [
    ['knee', ['膝', '半月板', '前交叉', '髌骨', '十字韧带']],
    ['ankle', ['踝', '脚踝']],
    ['hip', ['髋']],
    ['lower_back', ['腰', '腰椎', '椎间盘', '下背']],
    ['neck', ['颈', '颈椎']],
    ['shoulder', ['肩', '肩袖', '肩峰']],
    ['elbow', ['肘', '网球肘', '高尔夫肘']],
    ['wrist', ['腕', '手腕']],
    ['core', ['腹', '核心', '腹直肌', '分离']],
    ['cardio', ['心', '血压', '心脏', '心血管']],
    ['recovery', ['术后', '康复', '恢复期', '手术']],
  ];

  for (const [key, words] of table) {
    if (words.some((w) => t.includes(w))) return key;
  }
  return null;
}

/**
 * 全局免责声明（所有涉及损伤的场景都要展示）
 *
 * ⚠️ 这段文案会出现在：损伤设置页、计划页、训练页、建议页。
 *    措辞刻意避免任何"诊断/治疗/疗效"的暗示 —— 那是医疗器械的监管范畴。
 */
export const INJURY_DISCLAIMER =
  '本功能提供的训练建议仅基于你填写的部位与动作类型做【保守筛选】，' +
  '不构成医疗建议、诊断或康复方案，也不能替代医生或康复师的专业评估。' +
  '运动中出现疼痛、麻木、眩晕或不适请立即停止该动作；' +
  '症状持续或加重请及时就医，并在获得专业意见后再恢复训练。';

/** 严重程度对应的附加提示 */
export const SEVERITY_LABEL: Readonly<Record<ConditionSeverity, string>> = {
  mild: '轻微',
  moderate: '中等',
  severe: '较重',
};
