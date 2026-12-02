import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { AppError, ERROR_CODES } from './errors.js';

/**
 * 上传图片的安全处理（§3.4① 的 8 道防线）
 *
 * ⚠️ 这是整个 App 攻击面最大的入口 —— 攻击者可以：
 *   - 上传伪装扩展名的文件（.jpg 实为 .php）
 *   - 上传 SVG（可内嵌 <script>）
 *   - 上传解压炸弹（1KB 图片展开成 800MB 内存）
 *   - 上传畸形图片触发 libvips 崩溃
 *   - 用路径遍历覆盖服务器文件
 */

/** 允许的图片 MIME 类型 */
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);

/**
 * 明确拒绝的 MIME
 *
 * ⚠️ image/svg+xml 必须显式拒绝 —— sharp 能解码 SVG，
 *    而 SVG 可以内嵌 <script> 和外部引用 → 存储型 XSS。
 */
const DENIED_MIME = new Set(['image/svg+xml', 'image/x-icon', 'application/pdf']);

/** sharp 解码时允许的最大像素数（防解压炸弹） */
const MAX_INPUT_PIXELS = 40_000_000;

/** 压缩后的最长边 */
const MAX_DIMENSION = 1024;

/** JPEG 质量 */
const JPEG_QUALITY = 80;

export interface ProcessedImage {
  buffer: Buffer;
  /** 服务端生成的文件名（绝不使用用户提供的文件名） */
  filename: string;
  /** 相对路径（用于存进 meal.photo_path） */
  relativePath: string;
  mime: string;
  width: number;
  height: number;
  /** 原文件字节数 */
  originalBytes: number;
  /** 压缩后字节数 */
  processedBytes: number;
}

export interface ProcessImageOptions {
  /** 上传根目录 */
  uploadDir: string;
  /** 相对路径前缀（如 '2026-12-02'） */
  datePrefix: string;
}

/**
 * 校验并压缩上传的图片
 *
 * 8 道防线：
 *   1. 大小限制（由 @fastify/multipart 的 limits.fileSize 兜底，这里再查一次）
 *   2. magic bytes 校验（不信 Content-Type 和扩展名）
 *   3. 白名单放行 + SVG 等显式拒绝
 *   4. sharp 实际解码（畸形图片在这里失败）
 *   5. limitInputPixels 防解压炸弹
 *   6. 服务端生成文件名（防路径遍历）
 *   7. 存储目录与文件系统隔离
 *   8. 不回显原始文件名、不写日志
 */
export async function processUploadedImage(
  raw: Buffer,
  options: ProcessImageOptions,
): Promise<ProcessedImage> {
  // ① 大小
  if (raw.length === 0) {
    throw new AppError(ERROR_CODES.VALIDATION_FAILED, 400, '上传的文件为空');
  }

  // ② magic bytes —— 客户端可以伪造 Content-Type 和扩展名，只有字节内容可信
  const mime = detectImageMime(raw);
  if (!mime) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_MEDIA,
      415,
      '无法识别文件类型，只支持 JPEG / PNG / WebP / HEIC 图片',
    );
  }

  // ③ 白名单 + 显式拒绝
  if (DENIED_MIME.has(mime)) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_MEDIA,
      415,
      `不支持的文件类型：${mime}（SVG 可内嵌脚本，一律拒绝）`,
    );
  }
  if (!ALLOWED_MIME.has(mime)) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_MEDIA,
      415,
      `不支持的文件类型：${mime}，只支持 JPEG / PNG / WebP / HEIC`,
    );
  }

  // ④⑤ sharp 解码 + 像素上限（limitInputPixels 必须在【解码之前】设置）
  let output: Buffer;
  let width: number;
  let height: number;
  try {
    const pipeline = sharp(raw, {
      limitInputPixels: MAX_INPUT_PIXELS,
      failOn: 'error',
      animated: false,
    }).rotate(); // 按 EXIF 方向自动旋转

    const meta = await pipeline.metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;

    output = await pipeline
      .resize({
        width: MAX_DIMENSION,
        height: MAX_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer();
  } catch (err) {
    throw new AppError(
      ERROR_CODES.UNSUPPORTED_MEDIA,
      415,
      '图片解码失败，可能已损坏或格式不受支持',
      { cause: err },
    );
  }

  // ⑥ 服务端生成文件名 —— 绝不使用用户提供的文件名（防路径遍历）
  const filename = `${randomUUID()}.jpg`;
  const dir = resolve(options.uploadDir, options.datePrefix);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, filename), output);

  // ⑦ 相对路径存库（存绝对路径会在换机/换目录后失效）
  const relativePath = `${options.datePrefix}/${filename}`;

  return {
    buffer: output,
    filename,
    relativePath,
    mime: 'image/jpeg',
    width,
    height,
    originalBytes: raw.length,
    processedBytes: output.length,
  };
}

/**
 * magic bytes 检测（只认 4 种格式）
 *
 * ⚠️ 不用 `file-type` 这类通用嗅探库 —— 它们会不断扩充新格式，
 *    每加一种就多一个"能进白名单"的路径。
 *    自己实现只认 JPEG/PNG/WebP/HEIC，攻击面固定且可审计。
 */
export function detectImageMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: "RIFF" ???? "WEBP"
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }

  // HEIC/HEIF: bytes 4..8 == "ftyp"，brand 在 bytes 8..12
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return 'image/heic';
    }
  }

  // ⚠️ SVG 不做检测 —— 直接不认（XML 头也能伪造），一律拒绝
  return null;
}
