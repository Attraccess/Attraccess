// Which numbers are counters that only go up, so that a session can be billed from them.
const UNIT = /^[kM]?(Wh|VArh)$/i;
const ENERGY = /(?:^|_)(energy|summ|heat)(?:_|$)/;
/** Counters that start again, and numbers in kWh that are no counters. */
const NO_COUNTER = new Set([
  ...['today', 'yesterday', 'hour', 'day', 'daily', 'week', 'weekly', 'month', 'monthly', 'year', 'yearly', 'annual'],
  ...[
    'previous',
    'last',
    'current',
    'now',
    'session',
    'start',
    'period',
    'interval',
    'history',
    'statistics',
    'average',
  ],
  ...['min', 'max', 'limit', 'threshold', 'rating', 'capacity', 'budget', 'target', 'cost', 'price', 'calibration'],
  // Goes down as well, or is what a person still may use.
  ...['balance', 'net', 'combined', 'charge', 'remaining', 'left', 'purchase', 'prepaid', 'reset'],
]);

/** `name` and `property` as the device exposes them. */
export function isEnergyCounter(name: string, property: string, unit: string | null): boolean {
  if (/^(produced_)?energy$/.test(name)) return true;
  const words = `${name}_${property}`.toLowerCase();
  return UNIT.test(unit ?? '') && ENERGY.test(words) && !words.split('_').some((word) => NO_COUNTER.has(word));
}
