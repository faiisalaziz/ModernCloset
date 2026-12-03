import { ImageResponse } from 'next/og';

// Default share image (WhatsApp, Instagram, X, search). Product pages use their own photo instead.
export const alt = "Modern Closet: men's clothing for the way you actually live";
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#f4f3ef', color: '#1d1d1b' }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '64px 72px' }}>
        <div style={{ display: 'flex', fontSize: 22, letterSpacing: 4, textTransform: 'uppercase', color: '#5c5b57' }}>Clothing store · Since 2026</div>
        <div style={{ display: 'flex', flexDirection: 'column', fontSize: 132, fontWeight: 700, lineHeight: 0.92, letterSpacing: -5 }}>
          <span>Modern</span>
          <span style={{ color: '#e8641c' }}>Closet.</span>
        </div>
        <div style={{ display: 'flex', fontSize: 30, color: '#5c5b57' }}>Men’s clothing for the way you actually live.</div>
      </div>
      <div style={{ width: 360, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', background: '#e8641c', color: '#f4f3ef', fontSize: 150, fontWeight: 700, paddingBottom: 40, letterSpacing: -6 }}>MC.</div>
    </div>,
    size,
  );
}
