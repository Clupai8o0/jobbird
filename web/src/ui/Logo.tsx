import { useState } from "react";

// Made-up sample marks from the company's name, for sample jobs without a logo link. Not the companies' real logos.
function sampleMark(name: string) {
  let h = 0;
  for (const ch of String(name)) {
    h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 9973;
  }
  const c = ["#20362c", "#345146", "#8a5a40", "#2f5d8a", "#7a3f5e", "#b0792a"][h % 6];
  switch (h % 5) {
    case 0:
      return <circle cx="16" cy="16" r="9" fill={c} />;
    case 1:
      return <path d="M16 6 27 26H5Z" fill={c} />;
    case 2:
      return <path d="M6 8h20v5H6zM6 15.500h14v5H6zM6 23h8v3H6z" fill={c} />;
    case 3:
      return (
        <>
          <rect width="32" height="32" fill={c} />
          <circle cx="16" cy="16" r="6" fill="#fff" />
        </>
      );
    default:
      return <path d="M6 6h10a10 10 0 0 1 10 10v10H16A10 10 0 0 1 6 16Z" fill={c} />;
  }
}

// A company logo. With a link (from Apify): the image, or the company's initial if it fails or has expired.
// Without one (sample data): a sample mark. Company logos only, never people's photos.
export function Logo({ name, src, large = false }: { name: string; src?: string; large?: boolean }) {
  // Which link failed, so a new company's link gets its own try.
  const [broken, setBroken] = useState<string | null>(null);
  const cls = large ? "logo logo-lg" : "logo";
  if (src !== undefined) {
    if (src && broken !== src) {
      return <img key={src} className={cls} src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(src)} />;
    }
    const initial = name.trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?";
    return (
      <span className={`${cls} logo-initial`} aria-hidden="true">
        {initial}
      </span>
    );
  }
  return (
    <span className={cls} aria-hidden="true">
      <svg viewBox="0 0 32 32">{sampleMark(name)}</svg>
    </span>
  );
}
