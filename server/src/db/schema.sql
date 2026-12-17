-- ============ A. 用户 ============
CREATE TABLE IF NOT EXISTS schema_migration (
  version    INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS user (
  id            INTEGER PRIMARY KEY,          -- 1 起
  username      TEXT    UNIQUE,               -- 可空：将来微信登录的用户没有本地用户名
  display_name  TEXT    NOT NULL,
  is_default    INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
INSERT OR IGNORE INTO user (id,username,display_name,is_default) VALUES (1,'me','我',1);
-- 最多一个默认用户（单用户模式用它兜底；将来多用户时改由 token 解析）
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_single_default ON user(is_default) WHERE is_default = 1;

-- ============ 登录身份与会话（多用户 / 微信小程序）============
-- 登录身份：把「外部账号」映射到内部 user
--   provider = 'wechat' | 'phone' | 'local'
--   provider_user_id = 微信 openid / 手机号
-- ⚠️ 与 user 表【分离】是刻意的：user 是内部身份，identity 是登录方式。
--    一个用户可以有多个登录方式（微信 + 手机号），一个登录方式只属于一个用户。
CREATE TABLE IF NOT EXISTS user_identity (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  provider          TEXT    NOT NULL,
  provider_user_id  TEXT    NOT NULL,
  union_id          TEXT,
  extra_json        TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (provider, provider_user_id),
  UNIQUE (user_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_user_identity_user ON user_identity(user_id);

-- 会话 token（随机串，可撤销）
CREATE TABLE IF NOT EXISTS auth_session (
  token       TEXT    PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  provider    TEXT    NOT NULL,
  expires_at  TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_auth_session_user ON auth_session(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_session_exp  ON auth_session(expires_at);

-- ============ B. 全局参考数据（无 user_id） ============
CREATE TABLE IF NOT EXISTS food (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           INTEGER NULL REFERENCES user(id) ON DELETE CASCADE,  -- NULL=内置全局
  name              TEXT    NOT NULL,
  category          TEXT    NOT NULL
                    CHECK (category IN ('protein','carb','vegetable','fruit','fat','seasoning','other')),
                    -- 【功能分组】不是 CFCT 原始一级类；映射表见 §4.3
                    -- 细分类（肉/禽/鱼/蛋/奶/豆/谷/薯/坚果/油…）放 food_subcategory，不污染本字段
  kcal              REAL    NOT NULL CHECK (kcal >= 0),     -- 上界 900 放 zod 校验（见 §3.4）
  protein_g         REAL    NOT NULL DEFAULT 0 CHECK (protein_g >= 0),
  carbs_g           REAL    NOT NULL DEFAULT 0 CHECK (carbs_g   >= 0),
  fat_g             REAL    NOT NULL DEFAULT 0 CHECK (fat_g     >= 0),
  fiber_g           REAL,
  sodium_mg         REAL,
  edible_ratio      REAL    NOT NULL DEFAULT 1.0 CHECK (edible_ratio >= 0 AND edible_ratio <= 1),
  source            TEXT    NOT NULL DEFAULT 'cfct'
                    CHECK (source IN ('cfct','recipe','fastfood','custom','llm')),
  estimated         INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0,1)),
                    -- 1 = 本行含未测定/计算值（如 CFCT 的 '—'/'Tr'/'899*'）
  verified          INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0,1)),
                    -- 1 = 通过能量自洽校验（见 §4.3）
  created_at        TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
-- 部分唯一索引：内置条目与用户条目可同名，各自内部唯一
CREATE UNIQUE INDEX IF NOT EXISTS uq_food_global_name ON food(name)          WHERE user_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_food_user_name   ON food(name, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_food_category ON food(category);
CREATE INDEX IF NOT EXISTS idx_food_user     ON food(user_id);

CREATE TABLE IF NOT EXISTS food_alias (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  food_id INTEGER NOT NULL REFERENCES food(id) ON DELETE CASCADE,
  alias   TEXT    NOT NULL,
  source  TEXT    NOT NULL DEFAULT 'builtin'
          CHECK (source IN ('builtin','user','llm')),
  status  TEXT    NOT NULL DEFAULT 'active'
          CHECK (status IN ('active','candidate','rejected')),
  UNIQUE (food_id, alias)
);
CREATE INDEX IF NOT EXISTS idx_food_alias_alias ON food_alias(alias);

CREATE TABLE IF NOT EXISTS food_subcategory (
  food_id      INTEGER NOT NULL REFERENCES food(id) ON DELETE CASCADE,
  subcategory  TEXT    NOT NULL
               CHECK (subcategory IN (
                 'meat','poultry','fish','shellfish','egg','dairy','soy','legume',
                 'grain','tuber','starch','nut','oil','animal_fat','fruit','veg','mushroom','other')),
  PRIMARY KEY (food_id, subcategory)
);
CREATE INDEX IF NOT EXISTS idx_food_subcat ON food_subcategory(subcategory);

CREATE TABLE IF NOT EXISTS food_unit (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  food_id    INTEGER NOT NULL REFERENCES food(id) ON DELETE CASCADE,
  unit_name  TEXT    NOT NULL,          -- '个' | '碗' | '杯' | '罐' | '勺' | '份'
  grams      REAL    NOT NULL CHECK (grams > 0),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  UNIQUE (food_id, unit_name)
);

CREATE TABLE IF NOT EXISTS recipe (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  category    TEXT    NOT NULL CHECK (category IN ('dish','staple','soup')),
  yield_ratio REAL    NOT NULL CHECK (yield_ratio > 0 AND yield_ratio <= 2),
  oil_grams   REAL    NOT NULL DEFAULT 0 CHECK (oil_grams >= 0),
  note        TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_recipe_name ON recipe(name);
CREATE TABLE IF NOT EXISTS recipe_ingredient (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id INTEGER NOT NULL REFERENCES recipe(id) ON DELETE CASCADE,
  food_id   INTEGER NOT NULL REFERENCES food(id) ON DELETE RESTRICT,
  grams     REAL    NOT NULL CHECK (grams > 0),
  role      TEXT    NOT NULL DEFAULT 'ingredient'
            CHECK (role IN ('ingredient','seasoning')),
  UNIQUE (recipe_id, food_id, role)
);


CREATE TABLE IF NOT EXISTS exercise (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  name_en       TEXT,
  part          TEXT    NOT NULL CHECK (part IN ('chest','back','legs','shoulders','biceps','triceps','core','full_body','cardio','glutes')),
  sub_part      TEXT,
  equipment     TEXT    NOT NULL CHECK (equipment IN ('bodyweight','dumbbell','barbell','machine','band','kettlebell','cardio')),
  difficulty    TEXT    NOT NULL CHECK (difficulty IN ('beginner','intermediate','advanced')),
  pattern       TEXT    NOT NULL CHECK (pattern IN ('squat','hinge','horizontal_push','horizontal_pull','vertical_push','vertical_pull','isolation','rotation','carry')),
  sets          INTEGER NOT NULL DEFAULT 3 CHECK (sets BETWEEN 1 AND 10),
  reps          TEXT    NOT NULL DEFAULT '8-12',
  rest_sec      INTEGER NOT NULL DEFAULT 90 CHECK (rest_sec BETWEEN 0 AND 600),
  tempo         TEXT,
  key_points    TEXT    NOT NULL DEFAULT '[]',
  mistakes      TEXT    NOT NULL DEFAULT '[]',
  unilateral    INTEGER NOT NULL DEFAULT 0 CHECK (unilateral IN (0,1)),
  alternatives TEXT    NOT NULL DEFAULT '[]'
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_exercise_name ON exercise(name);
CREATE INDEX IF NOT EXISTS idx_exercise_part ON exercise(part, equipment, difficulty);

-- ============ C. 用户直接拥有的实体 ============
CREATE TABLE IF NOT EXISTS user_profile (
  user_id          INTEGER PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  sex              TEXT    NOT NULL CHECK (sex IN ('male','female')),
  age              INTEGER NOT NULL CHECK (age BETWEEN 10 AND 100),
  height_cm        REAL    NOT NULL CHECK (height_cm BETWEEN 100 AND 250),
  weight_kg        REAL    NOT NULL CHECK (weight_kg BETWEEN 10 AND 300),
                    -- 当前体重【缓存】；唯一真相源是 weight_log 最新一条，由 weightService 唯一写入口维护（§10.3.1 规则二）
  target_weight_kg REAL    CHECK (target_weight_kg IS NULL OR target_weight_kg BETWEEN 10 AND 300),
  activity_level   TEXT    NOT NULL CHECK (activity_level IN ('sedentary','light','moderate','high','athlete')),
  goal             TEXT    NOT NULL CHECK (goal IN ('cut','maintain','bulk')),
  training_freq    INTEGER NOT NULL CHECK (training_freq BETWEEN 0 AND 7),
  equipment        TEXT    NOT NULL CHECK (equipment IN ('home','gym')),
  bmi_standard     TEXT    NOT NULL DEFAULT 'cn' CHECK (bmi_standard IN ('cn','who')),
  -- 派生缓存（反范式 #2）：computed_at IS NULL 表示已失效需重算
  bmi REAL, bmi_category TEXT, bmr REAL, tdee REAL, pal_total REAL,
  target_kcal REAL, target_protein_g REAL, target_carbs_g REAL, target_fat_g REAL,
  goal_weight_kg REAL, clamp_reason TEXT, computed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ============ 锻炼偏好（一般个人信息）============
-- ⚠️ 与「运动损伤」分开：偏好是"我想怎么练"，损伤是"我不能怎么练"。
--    偏好不是敏感信息，可以进 LLM 的 facts；损伤是。
CREATE TABLE IF NOT EXISTS user_exercise_pref (
  user_id          INTEGER PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  preferred_types  TEXT    NOT NULL DEFAULT '[]',   -- JSON: ['strength','cardio',...]
  avoid_types      TEXT    NOT NULL DEFAULT '[]',   -- JSON
  session_minutes  INTEGER NOT NULL DEFAULT 45 CHECK (session_minutes BETWEEN 10 AND 180),
  intensity        TEXT    NOT NULL DEFAULT 'moderate'
                   CHECK (intensity IN ('light','moderate','challenging')),
  preferred_time   TEXT    NOT NULL DEFAULT 'any'
                   CHECK (preferred_time IN ('any','morning','noon','afternoon','evening')),
  -- 训练经验（用户自填）→ 决定难度上限的基础档
  experience       TEXT    NOT NULL DEFAULT 'newcomer'
                   CHECK (experience IN ('auto','newcomer','few_months','year_plus')),
  cardio_minutes   INTEGER NOT NULL DEFAULT 0 CHECK (cardio_minutes BETWEEN 0 AND 60),
  notes            TEXT,
  updated_at       TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- ============ 运动损伤 / 功能损伤（【敏感个人信息】· 健康信息）============
-- ⚠️ 用户直接拥有的实体 → 带 user_id（符合 3NF）
-- ⚠️ description 是用户自述，属于健康信息：
--    · 只存本地 SQLite（文件权限 0600）
--    · 绝不进入 LLM 的 facts（避免向第三方传输敏感个人信息）
--    · 绝不进日志
CREATE TABLE IF NOT EXISTS user_condition (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  condition_key   TEXT    NOT NULL,        -- 'knee' | 'ankle' | ... | 'custom'
  body_part       TEXT    NOT NULL,        -- 展示用：膝盖 / 腰部 / ...
  severity        TEXT    NOT NULL DEFAULT 'mild'
                  CHECK (severity IN ('mild','moderate','severe')),
  description     TEXT,                   -- 用户自述（敏感）
  avoid_parts     TEXT    NOT NULL DEFAULT '[]',   -- 自定义时用户显式指定
  avoid_patterns  TEXT    NOT NULL DEFAULT '[]',
  created_at      TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_user_condition_user ON user_condition(user_id);

CREATE TABLE IF NOT EXISTS weight_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  log_date     TEXT    NOT NULL,
  weight_kg    REAL    NOT NULL CHECK (weight_kg > 0),
  body_fat_pct REAL,
  note         TEXT,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (user_id, log_date)
);
CREATE INDEX IF NOT EXISTS idx_weight_log_date ON weight_log(user_id, log_date DESC);

CREATE TABLE IF NOT EXISTS meal (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  meal_date  TEXT    NOT NULL,
  slot       TEXT    NOT NULL CHECK (slot IN ('breakfast','lunch','dinner','snack','custom')),
  name       TEXT    NOT NULL DEFAULT '',
  photo_path TEXT,
  source     TEXT    NOT NULL DEFAULT 'manual'
             CHECK (source IN ('manual','photo','text','plan')),
  note       TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_meal_user_date ON meal(user_id, meal_date DESC);

CREATE TABLE IF NOT EXISTS training_plan (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,
  split_type    TEXT    NOT NULL CHECK (split_type IN ('full_body_ab','push_pull_leg','upper_lower','ppl_full','bro_split','custom')),
  freq_per_week INTEGER NOT NULL CHECK (freq_per_week BETWEEN 1 AND 7),
  equipment     TEXT    NOT NULL CHECK (equipment IN ('home','gym')),
  focus         TEXT    NOT NULL DEFAULT 'general' CHECK (focus IN ('general','strength','hypertrophy','fatloss')),
  is_active     INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0,1)),
  generated_by  TEXT    NOT NULL DEFAULT 'template' CHECK (generated_by IN ('template','llm','manual')),
  notes         TEXT,
  -- 生成计划时【当时的损伤记录时间戳】快照
  -- ⚠️ 用来判断计划是否过期（用户后来又加了损伤）。
  --    不能用"创建时间先后"比 —— 秒级时间戳分不清同一秒内的两个事件。
  conditions_snapshot TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_plan_user_active ON training_plan(user_id, is_active, created_at DESC);

CREATE TABLE IF NOT EXISTS workout_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  plan_id      INTEGER REFERENCES training_plan(id) ON DELETE SET NULL,
  day_index    INTEGER,
              -- 【快照】当时的第几天；plan 被删后仍能显示（反范式 #4）
  log_date     TEXT    NOT NULL,
  completed    INTEGER NOT NULL DEFAULT 1 CHECK (completed IN (0,1)),
  duration_min INTEGER CHECK (duration_min IS NULL OR duration_min >= 0),
  feel         TEXT,
  notes        TEXT,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_workout_user_date ON workout_log(user_id, log_date DESC);

CREATE TABLE IF NOT EXISTS diet_plan (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  plan_date    TEXT    NOT NULL,
  goal         TEXT    NOT NULL CHECK (goal IN ('cut','maintain','bulk')),
  target_kcal  REAL    NOT NULL,
  slots_json   TEXT    NOT NULL,        -- JSON: [{ slot, targetKcal, targetProtein, foods:[{name,grams,kcal,protein,carbs,fat}] }]
  source       TEXT    NOT NULL DEFAULT 'calc' CHECK (source IN ('calc','llm','manual')),
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_diet_plan_user_date ON diet_plan(user_id, plan_date DESC);

CREATE TABLE IF NOT EXISTS advice_cache (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  advice_date  TEXT    NOT NULL,
  source       TEXT    NOT NULL CHECK (source IN ('llm','local_rule')),
              -- 'cached' 是【读取态】不是生成态，由 service 层在返回 DTO 时动态填，不入库
  payload_json TEXT    NOT NULL,
  input_hash   TEXT    NOT NULL,
  model        TEXT,
  error_note   TEXT,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (user_id, advice_date, input_hash)
);

CREATE TABLE IF NOT EXISTS recognition_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  input_type   TEXT    NOT NULL CHECK (input_type IN ('photo','text')),
  raw_input    TEXT,
  raw_response TEXT,
  parsed_json  TEXT,
  latency_ms   INTEGER,
  model        TEXT,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_recog_user_time ON recognition_log(user_id, created_at DESC);

-- ============ D. 隔离视图（单用户部署的数据库层兜底）============
-- ⚠️ 这些视图按【默认用户】过滤，只能给单用户部署用；
--    多用户部署时必须用显式 `WHERE user_id = ?`（§10.3.1 规则三）。
--    视图的价值是：repository 只准查视图 → ESLint 规则退化成纯字符串白名单（零误报）。
CREATE VIEW IF NOT EXISTS v_my_food AS
  SELECT * FROM food
  WHERE user_id IS NULL OR user_id = (SELECT id FROM user WHERE is_default = 1);

CREATE VIEW IF NOT EXISTS v_my_meal AS
  SELECT * FROM meal
  WHERE user_id = (SELECT id FROM user WHERE is_default = 1);

CREATE VIEW IF NOT EXISTS v_my_meal_item AS
  SELECT mi.* FROM meal_item mi JOIN meal m ON m.id = mi.meal_id
  WHERE m.user_id = (SELECT id FROM user WHERE is_default = 1);

CREATE VIEW IF NOT EXISTS v_my_weight_log AS
  SELECT * FROM weight_log
  WHERE user_id = (SELECT id FROM user WHERE is_default = 1);

CREATE VIEW IF NOT EXISTS v_my_food_alias AS
  SELECT fa.* FROM food_alias fa JOIN food f ON f.id = fa.food_id
  WHERE f.user_id IS NULL OR f.user_id = (SELECT id FROM user WHERE is_default = 1);

-- ============ D. 子表（无 user_id，归属靠父表 JOIN）============
CREATE TABLE IF NOT EXISTS meal_item (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  meal_id      INTEGER NOT NULL REFERENCES meal(id) ON DELETE CASCADE,
  food_id      INTEGER REFERENCES food(id) ON DELETE SET NULL,
  display_name TEXT    NOT NULL,
  weight_g     REAL    NOT NULL CHECK (weight_g > 0),
  -- 营养快照（反范式 #1：历史不被食物库改动影响）
  kcal         REAL    NOT NULL CHECK (kcal >= 0),
  protein_g    REAL    NOT NULL CHECK (protein_g >= 0),
  carbs_g      REAL    NOT NULL CHECK (carbs_g >= 0),
  fat_g        REAL    NOT NULL CHECK (fat_g >= 0),
  estimated    INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0,1)),
  match_score  REAL CHECK (match_score IS NULL OR (match_score >= 0 AND match_score <= 1)),
  llm_kcal REAL, llm_protein_g REAL, llm_carbs_g REAL, llm_fat_g REAL,
  confidence   REAL CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_meal_item_pos   ON meal_item(meal_id, position);
CREATE INDEX        IF NOT EXISTS idx_meal_item_meal  ON meal_item(meal_id, position);
CREATE INDEX        IF NOT EXISTS idx_meal_item_food  ON meal_item(food_id);
CREATE INDEX        IF NOT EXISTS idx_meal_item_est   ON meal_item(estimated);

CREATE TABLE IF NOT EXISTS training_day (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id       INTEGER NOT NULL REFERENCES training_plan(id) ON DELETE CASCADE,
  day_index     INTEGER NOT NULL CHECK (day_index >= 0),
  name          TEXT    NOT NULL,
  focus_parts   TEXT    NOT NULL DEFAULT '[]',
  position_note TEXT,
  -- 因运动损伤而被跳过的动作（JSON: [{name, reason, role}]）
  -- ⚠️ 这是【生成时的快照】—— 展示给用户看"为什么今天没有深蹲"
  skipped_json  TEXT    NOT NULL DEFAULT '[]',
  -- 这一天的说明（如"因运动损伤调整为通用训练"）
  day_note      TEXT,
  -- 非空 = 这天是休息日及原因
  rest_reason   TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (plan_id, day_index)
);

CREATE TABLE IF NOT EXISTS training_day_exercise (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  day_id      INTEGER NOT NULL REFERENCES training_day(id) ON DELETE CASCADE,
  exercise_id INTEGER NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  sets        INTEGER NOT NULL DEFAULT 3 CHECK (sets BETWEEN 1 AND 10),
  reps        TEXT    NOT NULL DEFAULT '8-12',
  rest_sec    INTEGER NOT NULL DEFAULT 90,
  weight_kg   REAL,
  key_points  TEXT,
  is_custom   INTEGER NOT NULL DEFAULT 0 CHECK (is_custom IN (0,1)),
  UNIQUE (day_id, position)
);

CREATE TABLE IF NOT EXISTS workout_set (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  workout_log_id INTEGER NOT NULL REFERENCES workout_log(id) ON DELETE CASCADE,
  exercise_id    INTEGER NOT NULL REFERENCES exercise(id) ON DELETE CASCADE,
  set_index      INTEGER NOT NULL CHECK (set_index >= 0),
  reps_done      INTEGER NOT NULL CHECK (reps_done >= 0),
  weight_kg      REAL    NOT NULL CHECK (weight_kg >= 0),
  is_completed   INTEGER NOT NULL DEFAULT 1 CHECK (is_completed IN (0,1)),
  UNIQUE (workout_log_id, exercise_id, set_index)
);
CREATE INDEX IF NOT EXISTS idx_workout_set_ex ON workout_set(exercise_id, workout_log_id);

CREATE TABLE IF NOT EXISTS recognition_correction (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  recognition_id   INTEGER NOT NULL REFERENCES recognition_log(id) ON DELETE CASCADE,
  meal_item_id     INTEGER REFERENCES meal_item(id) ON DELETE SET NULL,
  model_food_name  TEXT    NOT NULL,
  user_food_id     INTEGER REFERENCES food(id) ON DELETE SET NULL,
  user_food_name   TEXT    NOT NULL,
  match_score      REAL,
  created_at       TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_correction_name ON recognition_correction(model_food_name);
