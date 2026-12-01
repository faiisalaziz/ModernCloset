import type { CSSProperties } from 'react';
import pufferShade from '../assets/puffer-shade.webp';

// The hero puffer jacket, recoloured live.
// A solid colour layer is masked to the jacket's silhouette, then a greyscale
// shading map (generated from the original photo) is hard-light blended on top,
// so folds, quilting and highlights survive in any colour.
export function Puffer({ color = 'var(--accent)', className = '' }: { color?: string; className?: string }) {
  return (
    <div
      className={`puffer ${className}`}
      style={{ '--puffer': color } as CSSProperties}
      role="img"
      aria-label="Puffer jacket"
    >
      <div className="puffer__fill" />
      {/* eslint-disable-next-line @next/next/no-img-element -- blended shading layer, must stay a plain img */}
      <img className="puffer__shade" src={pufferShade.src} alt="" draggable="false" />
    </div>
  );
}

export const jacketColors = [
  { name: 'Ember', hex: '#e8641c' },
  { name: 'Cobalt', hex: '#2f62d6' },
  { name: 'Forest', hex: '#2e7d4f' },
  { name: 'Crimson', hex: '#cf2f3c' },
  { name: 'Plum', hex: '#7b3fb0' },
  { name: 'Onyx', hex: '#3a3a3c' },
] as const;
