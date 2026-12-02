/**
 * 跨端媒体操作（拍照 / 选图）
 *
 * ⚠️ 为什么不用条件编译：
 *    ① `uni.chooseMedia` 在 uni-h5 产物里出现 0 次 —— 只有微信的 wx.chooseMedia。
 *    ② 但 `uni.chooseImage` 在两端都能用（小程序端是 wx.chooseImage 的封装），
 *       `sourceType: ['camera']` 同样能强制调起相机。
 *    ③ 条件编译块里的变量不能重名 —— vue-tsc 看的是【未预处理】的源码，
 *       两个分支同名 const 会报 "Cannot redeclare block-scoped variable"。
 *    所以统一走 uni.chooseImage，代码一份、类型安全、行为一致。
 */

/** 选图结果 */
export interface PickedImage {
  /** 本地临时路径（H5 是 blob: URL） */
  path: string;
  /** 原始文件名 */
  name: string;
  /** 文件大小（字节），部分平台拿不到时为 0 */
  size: number;
}

/** 来源 */
export type ImageSource = 'camera' | 'album';

/**
 * 拍照或选图
 *
 * @param sourceType 'camera' 只拍照 | 'album' 只选图 | 数组则都可以
 */
export async function pickImage(
  sourceType: ImageSource | ImageSource[] = ['camera', 'album'],
): Promise<PickedImage | null> {
  const types = Array.isArray(sourceType) ? sourceType : [sourceType];

  const result = await new Promise<{
    tempFilePaths: string[];
    tempFiles?: Array<{ size?: number }>;
  }>((resolve, reject) => {
    uni.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: types,
      success: (r) => resolve(r as never),
      fail: (err) => {
        // 用户取消不算错误
        const msg = String((err as { errMsg?: string })?.errMsg ?? '');
        if (msg.includes('cancel')) {
          resolve({ tempFilePaths: [] });
          return;
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    });
  });

  const path = result.tempFilePaths[0];
  if (!path) return null;

  return {
    path,
    name: 'photo.jpg',
    size: result.tempFiles?.[0]?.size ?? 0,
  };
}

/** 只拍照 */
export function takePhoto(): Promise<PickedImage | null> {
  return pickImage('camera');
}

/** 只从相册选 */
export function pickFromAlbum(): Promise<PickedImage | null> {
  return pickImage('album');
}
