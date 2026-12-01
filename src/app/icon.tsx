import { ImageResponse } from 'next/og';

/** The app's icon: the ₹ mark on the brand blue, at the sizes phones ask for (2026-12-01). */
export function generateImageMetadata() {
  return [192, 512].map((size) => ({ id: String(size), size: { width: size, height: size }, contentType: 'image/png' }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const size = Number(await id);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#3a56d4', color: '#ffffff', fontSize: size * 0.56, fontWeight: 700 }}>
        ₹
      </div>
    ),
    { width: size, height: size },
  );
}
