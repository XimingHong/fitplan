import { apiUrl } from '@/config';

/**
 * 图片上传（multipart）
 *
 * ⚠️ H5 端的坑：`uni.uploadFile` 只给 Blob URL 的话，
 *    发出去的 multipart 没有文件名 → 后端拿不到扩展名 → 无法判断 MIME。
 *    所以 H5 必须先 fetch 成 File 对象（保留 name/type）再上传。
 *
 * ⚠️ 条件编译块里的变量【不能重名】—— vue-tsc 看的是未预处理���源码，
 *    两个分支的同名 const 会报 "Cannot redeclare block-scoped variable"。
 *    所以每个平台用独立的函数，函数名不重复。
 */

/** 后端统一响应约定 */
interface UploadResponse<T> {
  code: number;
  msg: string;
  data: T | null;
}

/** 解析后端响应，失败抛错 */
function parseResponse<T>(raw: string): T {
  const body = JSON.parse(raw) as UploadResponse<T>;
  if (body.code !== 0) throw new Error(body.msg || '上传失败');
  return body.data as T;
}

/** 小程序端上传：直接传 tempFilePath */
function uploadMp<T>(filePath: string, url: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    uni.uploadFile({
      url,
      filePath,
      name: 'file',
      header: { 'content-type': 'multipart/form-data' },
      success: (r) => {
        try {
          resolve(parseResponse<T>(String(r.data)));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      },
      fail: (err: unknown) => reject(err instanceof Error ? err : new Error(String(err))),
    });
  });
}

/** H5 端上传：必须先转成 File 对象（保留 name 和 type） */
async function uploadH5<T>(filePath: string, url: string): Promise<T> {
  const blob = await (await fetch(filePath)).blob();
  const file = new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' });
  const form = new FormData();
  form.append('file', file);

  const res = await fetch(url, { method: 'POST', body: form });
  const text: string = await res.text();
  return parseResponse<T>(text);
}

/** 上传图片并返回解析后的业务数据 */
export async function uploadImage<T>(filePath: string): Promise<T> {
  const url = apiUrl('/api/recognize/photo');

  // #ifdef MP-WEIXIN
  return uploadMp<T>(filePath, url);
  // #endif

  // #ifndef MP-WEIXIN
  return uploadH5<T>(filePath, url);
  // #endif
}
