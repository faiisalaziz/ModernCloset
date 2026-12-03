import { ImageResponse } from 'next/og';

// Home-screen icon (and the logo in Organization structured data). Built at build time with next/og.
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#e8641c', color: '#f4f3ef', fontSize: 84, fontWeight: 700, letterSpacing: -4 }}>
      MC.
    </div>,
    size,
  );
}
