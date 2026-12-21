// The mockup's icon set (a7-field-guide.html ~1091), as inner SVG markup. Stroke icons, 24x24, styled by `.ic`.
export const ICONS = {
  lock: '<rect x="5" y="11" width="14" height="9" rx="1"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="M4 12.5 9.500 18 20 6.500"/>',
  x: '<path d="M6 6 18 18M18 6 6 18"/>',
  skip: '<path d="M5 12h13M13 6.500 18.500 12 13 17.500"/>',
  open: '<path d="M14 5h5v5M19 5l-8.500 8.500M11 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5"/>',
  undo: '<path d="M8.500 5 4 9.500 8.500 14M4 9.500h10a5.500 5.500 0 0 1 0 11h-3"/>',
  note: '<path d="M5 19h3.500L19 8.500 15.500 5 5 15.500zM13 7.500l3.500 3.500"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"/>',
  saved: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/>',
  leaf: '<path d="M5 19C5 10 11 5 20 4c0 9-5 15-13 15M5 20c2-5 5-8 9-10"/>',
  doc: '<path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v4h4M9 12h6M9 16h6"/>',
  ring: '<circle cx="12" cy="12" r="7"/>',
  coin: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.500 10.500h3.800a1.500 1.500 0 0 1 0 3H10"/>',
  grip: '<circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="15" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="15" cy="18" r="1" fill="currentColor"/>',
  fold: '<path d="M11 6 5 12l6 6M19 6l-6 6 6 6"/>',
  unfold: '<path d="m5 6 6 6-6 6M13 6l6 6-6 6"/>',
  max: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  min: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  people: '<circle cx="9" cy="8" r="3.500"/><path d="M3 20c.500-4 3-6 6-6s5.500 2 6 6M15.500 5a3.500 3.500 0 0 1 0 6.500M17.500 14c2 .700 3.200 2.800 3.500 6"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.010M4 12h.010M4 18h.010"/>',
  chart: '<path d="M5 20v-7M12 20V5M19 20v-10"/>',
  warn: '<path d="M12 4 21 20H3zM12 10v4M12 17.200v.010"/>',
} as const;

export type IconName = keyof typeof ICONS;

// One icon. Decorative by default: the button or link it sits in carries the words.
export function Icon({ name, className = "ic" }: { name: IconName; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
