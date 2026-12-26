import { healthEntryPlugin } from './health-entry';

it('names the plugin of a plugin entry and nothing else', () => {
  expect(healthEntryPlugin('plugin:printers:printer-offline')).toBe('printers');
  expect(healthEntryPlugin('plugin:@attraccess/plugin-printers:printer-offline')).toBe('printers');
  expect(healthEntryPlugin('plugin:@acme/plugin-doors:open')).toBe('@acme/plugin-doors');
  expect(healthEntryPlugin('plugin:a:b:key')).toBe('a:b');
  expect(healthEntryPlugin('Power')).toBeNull();
  expect(healthEntryPlugin(undefined)).toBeNull();
});
