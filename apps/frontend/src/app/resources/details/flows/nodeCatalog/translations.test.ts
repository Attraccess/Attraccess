import { describe, expect, it } from 'vitest';
import de from './de.json';
import en from './en.json';

describe('node catalog category translations', () => {
  it('uses the approved English category labels and order', () => {
    expect(en.domains).toEqual({
      'usage-sessions': 'Usage sessions',
      'operation-activity': 'Operation & activity',
      billing: 'Billing',
      metering: 'Metering',
      'access-doors': 'Access & doors',
      'health-monitoring': 'Health monitoring',
      devices: 'Devices',
      'flow-control': 'Flow control',
    });
  });

  it('uses the approved German category labels and order', () => {
    expect(de.domains).toEqual({
      'usage-sessions': 'Nutzungssitzungen',
      'operation-activity': 'Betrieb & Aktivität',
      billing: 'Abrechnung',
      metering: 'Messung',
      'access-doors': 'Zugang & Türen',
      'health-monitoring': 'Zustandsüberwachung',
      devices: 'Geräte',
      'flow-control': 'Ablaufsteuerung',
    });
  });
});
