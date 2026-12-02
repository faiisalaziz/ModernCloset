// Image rules shared by the uploader (quick check in the browser) and the server
// (the real check, using what Cloudinary reports about the stored file).

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_FORMATS = ['jpg', 'png', 'webp'] as const;
export const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** Returns why an uploaded asset must be rejected, or null when it's fine. */
export function imageProblem(asset: { format: string; bytes: number; resourceType?: string }): string | null {
  if (asset.resourceType && asset.resourceType !== 'image') return 'Only images can be uploaded.';
  const format = asset.format.toLowerCase() === 'jpeg' ? 'jpg' : asset.format.toLowerCase();
  if (!(ALLOWED_IMAGE_FORMATS as readonly string[]).includes(format)) return 'Only JPG, PNG and WebP images are allowed.';
  if (!Number.isFinite(asset.bytes) || asset.bytes <= 0) return 'The file is empty.';
  if (asset.bytes > MAX_IMAGE_BYTES) return 'Images must be 5 MB or smaller.';
  return null;
}

/** Cloudinary delivery URL with resizing, e.g. thumbnails: imageUrl(url, 'w_160,h_200,c_fill'). */
export function imageUrl(secureUrl: string, transform: string) {
  return secureUrl.includes('/image/upload/') ? secureUrl.replace('/image/upload/', `/image/upload/${transform},f_auto,q_auto/`) : secureUrl;
}

/** Browser-side pre-check of a picked file (the server checks again). */
export function fileProblem(file: { type: string; size: number }): string | null {
  if (!(ALLOWED_IMAGE_MIME as readonly string[]).includes(file.type)) return 'Only JPG, PNG and WebP images are allowed.';
  if (file.size > MAX_IMAGE_BYTES) return 'Images must be 5 MB or smaller.';
  if (file.size === 0) return 'The file is empty.';
  return null;
}
