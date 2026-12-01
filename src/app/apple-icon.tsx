import { ImageResponse } from 'next/og';

/** The Home screen icon on an iPhone (2026-12-01). */
export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#3a56d4', color: '#ffffff', fontSize: 100, fontWeight: 700 }}>
        ₹
      </div>
    ),
    size,
  );
}
