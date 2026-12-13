const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * A whole number whose digits roll to a new value like an odometer (Full and Calm; at Off the value just changes).
 * The strips are hidden from assistive technology, the plain number is exposed once.
 */
export function RollingNumber({ value, className }: Readonly<{ value: number; className?: string }>) {
  const digits = String(Math.max(0, Math.trunc(value))).split('');
  return (
    <span className={className} data-cy="rolling-number">
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="inline-flex h-[1.15em] overflow-hidden align-bottom leading-[1.15em]">
        {digits.map((digit, index) => (
          // Keyed from the right, so the ones digit keeps its strip when a digit is added in front.
          <span key={digits.length - index} className="relative inline-block h-[1.15em] w-[0.62em] text-center">
            <span className="motion-roll-strip" style={{ translate: `0 ${-Number(digit) * 10}%` }}>
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}
