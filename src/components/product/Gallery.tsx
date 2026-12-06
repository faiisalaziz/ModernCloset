'use client';

/* eslint-disable @next/next/no-img-element -- the full-screen viewer shows one large Cloudinary image */
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { imageUrl } from '@/lib/catalog/image-rules';
import { isCloudinaryUrl } from '@/lib/catalog/cloudinary-loader';
import { ProductImage } from '@/components/shop/ProductImage';
import styles from './product.module.css';

export type GalleryImage = { url: string; alt: string };

/**
 * Product photos. Desktop: every photo in a two-column stack (hover zooms where the mouse is). Phones and
 * tablets: a full-width swipeable row (scroll snap) with dots; tap opens a full-screen viewer, tap again to zoom.
 */
export function Gallery({ images, name }: { images: GalleryImage[]; name: string }) {
  const track = useRef<HTMLDivElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState<number | null>(null);
  const [viewerZoom, setViewerZoom] = useState(false);

  // A new colour brings new images: start from the first one.
  const key = images.map((i) => i.url).join('|');
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) {
    setLastKey(key);
    setActive(0);
  }
  useEffect(() => {
    track.current?.scrollTo({ left: 0, behavior: 'instant' as ScrollBehavior });
  }, [key]);

  const goTo = useCallback((i: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth });
    setActive(i);
  }, []);

  const onScroll = () => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    setActive(Math.round(el.scrollLeft / el.clientWidth));
  };

  const onMove = (e: MouseEvent<HTMLButtonElement>) => {
    const img = e.currentTarget.querySelector('img');
    if (!img) return;
    const r = e.currentTarget.getBoundingClientRect();
    img.style.transformOrigin = `${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`;
  };

  const openViewer = () => {
    // Desktop already zooms on hover; the viewer is for touch screens.
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    setViewerZoom(false);
    viewer.current?.showModal();
  };

  if (images.length === 0) {
    return (
      <div className={styles.gallery} style={{ gridTemplateColumns: '1fr' }}>
        <div className={styles.placeholder} role="img" aria-label={`${name}: photo coming soon`}>
          MC.
        </div>
      </div>
    );
  }

  const current = images[Math.min(active, images.length - 1)]!;
  const big = isCloudinaryUrl(current.url) ? imageUrl(current.url, 'w_1600') : current.url;

  return (
    <div className={styles.gallery} aria-roledescription="carousel" aria-label={`${name} photos`}>
      <div className={styles.thumbs} role="tablist" aria-label="Choose a photo">
        {images.map((img, i) => (
          <button
            key={img.url}
            type="button"
            role="tab"
            className={styles.thumb}
            aria-current={i === active}
            aria-selected={i === active}
            aria-label={`Photo ${i + 1} of ${images.length}`}
            onClick={() => goTo(i)}
          >
            <ProductImage src={img.url} alt="" sizes="76px" />
          </button>
        ))}
      </div>

      <div className={styles.stage}>
        <div ref={track} className={styles.track} onScroll={onScroll}>
          {images.map((img, i) => (
            <button
              key={img.url}
              type="button"
              className={styles.slide}
              data-zoom={hovered === i}
              aria-label={`${img.alt}, photo ${i + 1} of ${images.length}. Open larger view`}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
              onMouseMove={onMove}
              onClick={openViewer}
            >
              <ProductImage src={img.url} alt={img.alt} priority={i === 0} sizes="(max-width: 900px) 100vw, 30vw" />
            </button>
          ))}
        </div>
        {images.length > 1 && (
          <div className={styles.dots} aria-hidden="true">
            {images.map((img, i) => (
              <span key={img.url} data-on={i === active} />
            ))}
          </div>
        )}
      </div>

      <dialog ref={viewer} className={styles.viewer} aria-label={`${name}, enlarged photo`} onClose={() => setViewerZoom(false)}>
        <button type="button" className={styles.viewerClose} onClick={() => viewer.current?.close()} aria-label="Close">
          ×
        </button>
        <div className={styles.viewerScroll} data-zoom={viewerZoom}>
          <img src={big} alt={current.alt} onClick={() => setViewerZoom((z) => !z)} />
        </div>
      </dialog>
    </div>
  );
}
