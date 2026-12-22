/** Signal strength in words: from -65 dBm strong, from -80 dBm medium, below weak. */
export const signalOf = (rssi: number | undefined): 'strong' | 'medium' | 'weak' | 'unknown' => {
  if (rssi === undefined) return 'unknown';
  if (rssi >= -65) return 'strong';
  return rssi >= -80 ? 'medium' : 'weak';
};
