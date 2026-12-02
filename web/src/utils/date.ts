/**
 * 日期工具
 *
 * ⚠️ 一律用【本地时区的 YYYY-MM-DD】，不要用 toISOString()（那是 UTC，会差一天）。
 */

/** 本地日期 YYYY-MM-DD */
export function today(): string {
  return toDateString(new Date());
}

/** 日期 → YYYY-MM-DD（本地时区） */
export function toDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** YYYY-MM-DD → Date（本地 00:00，避免 UTC 偏移） */
export function parseDate(s: string): Date {
  const [y, m, d] = s.split('-').map((x) => Number.parseInt(x, 10));
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

/** 相对今天偏移 n 天 */
export function shiftDate(dateStr: string, days: number): string {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

/** 展示用的中文日期，如 "11月29日 周六" */
export function displayDate(dateStr: string): string {
  const d = parseDate(dateStr);
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${d.getMonth() + 1}月${d.getDate()}日 ${week[d.getDay()] ?? ''}`;
}

/** 展示用的相对日期，如 "今天" / "昨天" */
export function relativeDate(dateStr: string): string {
  const t = today();
  if (dateStr === t) return '今天';
  if (dateStr === shiftDate(t, -1)) return '昨天';
  if (dateStr === shiftDate(t, 1)) return '明天';
  return displayDate(dateStr);
}
