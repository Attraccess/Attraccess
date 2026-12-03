/** A stored commissioning session row for WAGO live-update authorization specs. */
export function commissioningSession(id: number) {
  return {
    id,
    hardwareId: `cc100-${id}`,
    mqttServerId: 2,
    targetHost: '192.168.1.10',
    hostKeyFingerprint: 'fingerprint',
    firmwareBaseline: 'baseline',
    state: 'awaiting_delivery' as const,
    auditLog: '[]',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}
