// The health profile: the node's health state and the worst quality among the endpoint's reported values.
import type { ValueQuality } from './types';
import { known, unknown, type ValueNormalizer } from './values';

const QUALITY_RANK: Record<ValueQuality, number> = { good: 0, uncertain: 1, unavailable: 2, fault: 3 };

export const healthStateValue: ValueNormalizer = (_raw, _read, { health }) =>
  health ? known(health.state) : unknown('not_reported');

export const valueQualityValue: ValueNormalizer = (_raw, _read, { qualities }) => {
  const reportedQualities = qualities.filter((quality): quality is ValueQuality => quality !== null);
  if (reportedQualities.length === 0) return known('unknown');
  return known(
    reportedQualities.reduce((worst, quality) => (QUALITY_RANK[quality] > QUALITY_RANK[worst] ? quality : worst)),
  );
};
