import { SystemSettingsDto } from './dto/system-settings.dto';
import { systemSettingChanges } from './settings-administration.service';

const withOrigins = (trustedOrigins: string[]) =>
  ({
    app: {},
    smtp: {},
    server: { trustedOrigins, trustProxy: '', mcpOauthClients: '' },
  }) as unknown as SystemSettingsDto;

describe('systemSettingChanges', () => {
  const many = Array.from({ length: 20 }, (_, index) => `https://space-${index}.example.org`);

  it('records both lists when they are short', () => {
    expect(systemSettingChanges(withOrigins([]), withOrigins(many.slice(0, 2)))).toEqual([
      ['server.trustedOrigins', '', 'https://space-0.example.org, https://space-1.example.org'],
    ]);
  });

  it('records what changed in a long list, without words of one language', () => {
    expect(systemSettingChanges(withOrigins(many), withOrigins(many.slice(0, -1)))).toEqual([
      ['server.trustedOrigins', '-1: https://space-19.example.org', '+0'],
    ]);
  });
});
