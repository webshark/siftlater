// The error pages' picture: the brand's dots resting on a sieve. On "not found" one small dot falls
// through; when something breaks, all of them do. Pure CSS motion, stopped for reduced motion.
const DOTS = [30, 22, 36, 26, 32];

export function Sieve({ broke = false }: { broke?: boolean }) {
  return (
    <div className={broke ? 'sieve sieve--broke' : 'sieve'} aria-hidden="true">
      <div className="sieve__dots">
        {DOTS.map((size, i) => (
          <span key={i} style={{ width: size, height: size }} />
        ))}
      </div>
      <div className="sieve__mesh" />
      {!broke && <span className="sieve__drop" />}
    </div>
  );
}
