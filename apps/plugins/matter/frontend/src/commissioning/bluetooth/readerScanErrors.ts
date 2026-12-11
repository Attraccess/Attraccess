// The texts for a reader scan that failed and a reader list that could not be read (ReaderDevicePicker,
// ReaderListNotice): the error code's own advice where it has one, else a generic text.

const SCAN_ERRORS = new Set([
  'reader_busy',
  'reader_offline',
  'reader_firmware',
  'reader_access_denied',
  'ble_unavailable',
]);

/** `carrier_reader_busy` → `reader_busy`; anything else reads as a generic scan failure. */
export const scanErrorKey = (code: string) => {
  const key = code.replace(/^carrier_/, '');
  return SCAN_ERRORS.has(key) ? key : 'carrier_error';
};

/** The scan error text that also explains a failed reader list, or null when only the generic title fits. */
export const listErrorKey = (code: string) => {
  const key = scanErrorKey(code);
  return key === 'carrier_error' ? null : key;
};
