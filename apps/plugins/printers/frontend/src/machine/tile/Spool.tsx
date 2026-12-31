import { COLOR_PATTERN } from '../../../../shared/filament/filaments';
import { INK, OUTLINE, UNKNOWN } from './drawing';

const CORE = 13;
const FULL = 28;
/** Drawn when the printer does not tell how much is left. */
const USUAL_PERCENT = 70;

/** A spool with its filament in its colour, wound as thick as there is left of it. */
export function Spool({
  color,
  percent,
  isEmpty,
  className,
}: {
  color: string | null;
  percent?: number | null;
  isEmpty?: boolean;
  className?: string;
}) {
  const share = Math.min(100, Math.max(0, percent ?? USUAL_PERCENT)) / 100;
  const height = CORE + (FULL - CORE) * share;
  const isKnown = !!color && COLOR_PATTERN.test(color.toLowerCase());
  return (
    <svg viewBox="0 0 72 70" className={className} aria-hidden>
      <ellipse cx="53" cy="35" rx="11" ry="31" fill={OUTLINE} />
      <rect x="19" y="25" width="34" height="20" fill={INK} />
      {!isEmpty && (
        <path
          d={`M19 ${35 - height}H53A7 ${height} 0 0 1 53 ${35 + height}H19z`}
          fill={isKnown ? color : UNKNOWN}
          stroke={OUTLINE}
        />
      )}
      <ellipse cx="19" cy="35" rx="11" ry="31" fill={INK} />
      <ellipse cx="19" cy="35" rx="3.500" ry="9" fill="var(--surface)" />
    </svg>
  );
}
