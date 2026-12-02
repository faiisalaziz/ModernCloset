'use client';

import Image from 'next/image';
import { cloudinaryLoader, isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';

/** Product photo in a fixed 4:5 frame (width and height set, so the grid never jumps while loading). */
export function ProductImage({
  src,
  alt,
  className,
  priority = false,
  sizes = '(max-width: 760px) 50vw, (max-width: 1100px) 33vw, 25vw',
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
  /** Which width the image is shown at, so the browser downloads the right size. */
  sizes?: string;
}) {
  const cloud = isCloudinaryUrl(src);
  return (
    <Image
      src={src}
      alt={alt}
      width={800}
      height={1000}
      className={className}
      sizes={sizes}
      loader={cloud ? cloudinaryLoader : undefined}
      unoptimized={!cloud}
      preload={priority}
      loading={priority ? 'eager' : undefined}
    />
  );
}
