// Which battery notices to send for one reading, as a pure function of the reading, the levels and what was already
// sent (ATT-1548 D5, D6). The notifier persists the returned state before it sends, so a restart never sends again.

export type BatteryLevels = { warningPercent: number; criticalPercent: number };

/** What one Power Source endpoint reports, already normalized: a value is null when unknown. */
export type BatteryReading = {
  /** 0–100. */
  percent: number | null;
  chargeLevel: 'ok' | 'warning' | 'critical' | null;
  replacementNeeded: boolean | null;
  chargingFault: boolean | null;
};

export type NoticeState = {
  warningSent: boolean;
  criticalSent: boolean;
  replacementSent: boolean;
  faultSent: boolean;
  lastPercent: number | null;
  replacedAt: string | null;
};

export type BatteryNotice = 'warning' | 'critical' | 'replacement' | 'fault';

export const NO_NOTICES: NoticeState = {
  warningSent: false,
  criticalSent: false,
  replacementSent: false,
  faultSent: false,
  lastPercent: null,
  replacedAt: null,
};

/** Defaults of the settings form. */
export const DEFAULT_LEVELS: BatteryLevels = { warningPercent: 20, criticalPercent: 10 };
/** Re-arm only this many points above a level, so a value hovering around it does not flap. */
export const REARM_MARGIN = 5;
/** A rise of this many points is a replacement or recharge. */
export const REPLACEMENT_JUMP = 30;

/** Valid levels: 0 < critical < warning ≤ 100, whole percent. */
export function validLevels(levels: BatteryLevels): boolean {
  const { warningPercent: warning, criticalPercent: critical } = levels;
  return (
    Number.isInteger(warning) && Number.isInteger(critical) && critical > 0 && critical < warning && warning <= 100
  );
}

/** The charge band of a reading: by percent when known, otherwise by the device's own charge level. */
function bandOf(reading: BatteryReading, levels: BatteryLevels): 'ok' | 'warning' | 'critical' | null {
  if (reading.percent !== null) {
    if (reading.percent <= levels.criticalPercent) return 'critical';
    return reading.percent <= levels.warningPercent ? 'warning' : 'ok';
  }
  return reading.chargeLevel;
}

/** Whether a sent level notice re-arms: back to threshold + margin, or without a percent the level is `ok` again. */
function rearms(reading: BatteryReading, threshold: number): boolean {
  if (reading.percent !== null) return reading.percent >= threshold + REARM_MARGIN;
  return reading.chargeLevel === 'ok';
}

export function decide(
  previous: NoticeState,
  reading: BatteryReading,
  levels: BatteryLevels,
  now: string,
): { next: NoticeState; send: BatteryNotice[] } {
  const next = { ...previous };
  const send: BatteryNotice[] = [];
  let replaced = false;

  // Re-arm first, so a battery that went from critical to full and straight back down notifies again.
  if (next.criticalSent && rearms(reading, levels.criticalPercent)) {
    next.criticalSent = false;
    replaced = true;
  }
  if (next.warningSent && rearms(reading, levels.warningPercent)) {
    next.warningSent = false;
    replaced = true;
  }
  if (next.replacementSent && reading.replacementNeeded === false) {
    next.replacementSent = false;
    replaced = true;
  }
  if (next.faultSent && reading.chargingFault === false) next.faultSent = false;

  const band = bandOf(reading, levels);
  // Critical after warning notifies again; warning after critical does not.
  if (band === 'critical' && !next.criticalSent) {
    send.push('critical');
    next.criticalSent = true;
    next.warningSent = true;
  } else if (band === 'warning' && !next.warningSent) {
    send.push('warning');
    next.warningSent = true;
  }
  if (reading.replacementNeeded === true && !next.replacementSent) {
    send.push('replacement');
    next.replacementSent = true;
  }
  if (reading.chargingFault === true && !next.faultSent) {
    send.push('fault');
    next.faultSent = true;
  }

  if (reading.percent !== null) {
    if (previous.lastPercent !== null && reading.percent - previous.lastPercent >= REPLACEMENT_JUMP) replaced = true;
    next.lastPercent = reading.percent;
  }
  if (replaced) next.replacedAt = now;
  return { next, send };
}
