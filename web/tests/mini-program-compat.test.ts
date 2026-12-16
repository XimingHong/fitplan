import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 小程序端兼容性静态检查
 *
 * ⚠️ 这些问题【编译器和类型检查都发现不了】，只在真机/模拟器上才暴露：
 *   - `:style` 绑对象 → 微信小程序只支持字符串 → 进度条宽度/颜色全都不生效
 *   - `v-for` 缺 key → 列表复用错乱
 *   - `v-html` → 小程序没有 innerHTML
 *   - 浏览器专属 API（window/localStorage/document）→ 小程序没有 DOM
 *
 * 放在单测里跑，每次 CI 都会拦一遍。
 */

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(WEB_ROOT, 'src');

/** 递归列出所有 .vue / .ts 文件 */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (/\.(vue|ts)$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

const FILES = sourceFiles(SRC);

describe('小程序端兼容性', () => {
  it('⚠️ :style 不能绑对象（微信小程序只支持字符串）', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const src = readFileSync(file, 'utf-8');
      // 匹配 :style="{ ... }"（对象形式）
      const re = /:style\s*=\s*"\{[^"]*:/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        const line = src.slice(0, m.index).split('\n').length;
        offenders.push(`${relative(WEB_ROOT, file)}:${line}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('⚠️ 不能用 v-html（小程序没有 innerHTML）', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const src = readFileSync(file, 'utf-8');
      if (src.includes('v-html')) offenders.push(relative(WEB_ROOT, file));
    }
    expect(offenders).toEqual([]);
  });

  it('⚠️ 不能用浏览器专属 API（window / localStorage / document）', () => {
    const offenders: string[] = [];
    // 只查代码，不查注释（注释里提到 localStorage 是合理的说明）
    for (const file of FILES) {
      const src = readFileSync(file, 'utf-8');
      const code = src
        .split('\n')
        .filter((l) => !l.trimStart().startsWith('*') && !l.trimStart().startsWith('//'))
        .join('\n');
      for (const api of ['window.', 'localStorage', 'sessionStorage', 'document.']) {
        if (code.includes(api)) {
          offenders.push(`${relative(WEB_ROOT, file)} → ${api}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('⚠️ v-for 必须有 key', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      if (!file.endsWith('.vue')) continue;
      const src = readFileSync(file, 'utf-8');
      // 匹配带 v-for 的标签（可能跨行）
      const re = /<([\w-]+)\b[^>]*?v-for="[^"]*"[^>]*>/gs;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        if (!m[0].includes(':key')) {
          const line = src.slice(0, m.index).split('\n').length;
          offenders.push(`${relative(WEB_ROOT, file)}:${line}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('⚠️ canvas 必须有 canvas-id（小程序端靠它定位节点）', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      if (!file.endsWith('.vue')) continue;
      const src = readFileSync(file, 'utf-8');
      const re = /<canvas\b[^>]*>/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        if (!m[0].includes('canvas-id')) {
          const line = src.slice(0, m.index).split('\n').length;
          offenders.push(`${relative(WEB_ROOT, file)}:${line}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('条件编译的 #ifdef / #ifndef 必须成对', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const src = readFileSync(file, 'utf-8');
      const ifdef = (src.match(/^\s*\/\/ #ifdef/gm) ?? []).length;
      const ifndef = (src.match(/^\s*\/\/ #ifndef/gm) ?? []).length;
      const endif = (src.match(/^\s*\/\/ #endif/gm) ?? []).length;
      if (ifdef + ifndef !== endif) {
        offenders.push(
          `${relative(WEB_ROOT, file)}: #ifdef=${ifdef} #ifndef=${ifndef} #endif=${endif}`,
        );
      }
    }
    expect(offenders).toEqual([]);
  });
});
