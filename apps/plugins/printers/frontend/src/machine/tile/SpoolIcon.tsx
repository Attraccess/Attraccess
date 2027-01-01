/** A spool from the side, in the manner of the other icons. */
export function SpoolIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="pr:size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <ellipse cx="7" cy="12" rx="3" ry="8" />
      <ellipse cx="17" cy="12" rx="3" ry="8" />
      <path d="M8.500 6h7M8.500 18h7" />
    </svg>
  );
}
