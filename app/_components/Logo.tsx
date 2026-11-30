export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 28 28">
      <circle cx="14" cy="14" r="14" fill="#5B3DF5" />
      <path d="M14 0a14 14 0 0 1 0 28z" fill="#FF5C39" />
      <circle cx="14" cy="14" r="5" fill="#C6F432" />
    </svg>
  );
}
