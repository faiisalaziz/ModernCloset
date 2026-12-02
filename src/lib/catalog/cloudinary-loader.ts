import type { ImageLoaderProps } from 'next/image';

/** True for Cloudinary delivery URLs we can resize on the fly. */
export function isCloudinaryUrl(src: string) {
  return /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(src);
}

/**
 * next/image loader for product photos: Cloudinary crops to 4:5, resizes to the width the
 * browser asks for and serves WebP/AVIF (f_auto) at an automatic quality.
 */
export function cloudinaryLoader({ src, width, quality }: ImageLoaderProps) {
  const t = `w_${width},ar_4:5,c_fill,g_auto,f_auto,q_${quality ?? 'auto'}`;
  return src.replace('/image/upload/', `/image/upload/${t}/`);
}
