/** Marks today where the day or month is also the chosen one: a ring inside the fill, away from its edge. */
export function TodayInFill() {
  return (
    <span
      aria-hidden="true"
      className="rv:pointer-events-none rv:absolute rv:inset-1 rv:rounded-full rv:border-2 rv:border-accent-foreground"
      data-cy="reservations-today-in-fill"
    />
  );
}
