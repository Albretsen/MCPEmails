/* Decorative: the badge label next to it carries the meaning. Coordinates are
   rounded so server and browser markup match. */
const STARS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i * Math.PI) / 6;
  return `translate(${(13.5 + 6 * Math.cos(angle)).toFixed(2)} ${(9 + 6 * Math.sin(angle)).toFixed(2)})`;
});

export function EuFlag() {
  return (
    <svg viewBox="0 0 27 18" width={24} height={16} aria-hidden="true" focusable="false">
      <rect width="27" height="18" rx="2" fill="#003399"/>
      {STARS.map((at) => (
        <path key={at} transform={at} fill="#ffcc00" d="M0-1.1.25-.34H1.05L.4.13.65.89 0 .42-.65.89-.4.13-1.05-.34H-.25Z"/>
      ))}
    </svg>
  );
}
