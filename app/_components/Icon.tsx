// Small stroke icons used in buttons. Always decorative: the visible text carries the meaning.
const PATHS = {
  back: 'M19 12H5 M12 19l-7-7 7-7',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M21 21l-4.3-4.3',
  star: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z',
  external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6 M15 3h6v6 M10 14L21 3',
  send: 'M22 2L11 13 M22 2l-7 20-4-9-9-4 20-7z',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6',
  check: 'M20 6L9 17l-5-5',
  // "again": an arrow circling back
  again: 'M3 12a9 9 0 1 0 3-6.7 M3 4v5h5',
  speaker: 'M11 5L6 9H2v6h4l5 4z M15.5 8.5a5 5 0 0 1 0 7 M18.5 5.5a9 9 0 0 1 0 13',
  stop: 'M6 6h12v12H6z',
  // "archive": a storage box with its lid
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
  // "share": an arrow leaving an open box, as on iPhone
  share: 'M8 9H6a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-2 M12 15V3 M8 7l4-4 4 4',
} as const;

export function Icon({ name, size = 16, filled = false }: { name: keyof typeof PATHS; size?: number; filled?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
