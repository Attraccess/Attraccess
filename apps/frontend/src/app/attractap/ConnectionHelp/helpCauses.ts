/**
 * Everything the connection help can explain. The codes up to `reader-module` are the firmware's
 * (src/connection_help/cause.hpp); all of them are anchors on the documentation page attractap/connection-help.
 */
export const HELP_CAUSES = [
  'network',
  'address',
  'unreachable',
  'proxy-websocket',
  'server-down',
  'ssl-mismatch',
  'certificate',
  'server-untrusted',
  'session-failed',
  'reader-module',
  'older-firmware',
  'dark',
  'restarting',
] as const;

export type HelpCause = (typeof HELP_CAUSES)[number];

export function toHelpCause(code: string | null | undefined): HelpCause | null {
  return HELP_CAUSES.find((cause) => cause === code) ?? null;
}

export type ReaderKind = 'touch' | 'lite' | 'bridge';

/** Something a person can see on the reader, and what it can mean. */
export interface Sign {
  id: string;
  causes: readonly HelpCause[];
}

const TOUCH_TITLES = HELP_CAUSES.slice(0, HELP_CAUSES.indexOf('older-firmware'));
const NO_PICTURE: readonly Sign[] = [
  { id: 'dark', causes: ['dark'] },
  { id: 'restarting', causes: ['restarting'] },
];

/** The Touch shows the cause as the title of its error screen; the Lite blinks red, as in the firmware's blinkCount. */
export const SIGNS: Record<ReaderKind, readonly Sign[]> = {
  touch: [
    ...TOUCH_TITLES.map((cause) => ({ id: cause, causes: [cause] })),
    { id: 'searching', causes: ['older-firmware'] },
    // What the connecting screen can say before the error screen comes, and all that older firmware says.
    { id: 'wifi', causes: ['network'] },
    { id: 'old-session', causes: ['session-failed'] },
    { id: 'old-untrusted', causes: ['server-untrusted'] },
    ...NO_PICTURE,
  ],
  lite: [
    { id: 'blink1', causes: ['unreachable', 'server-down'] },
    { id: 'blink2', causes: ['proxy-websocket', 'address', 'ssl-mismatch', 'session-failed', 'server-untrusted'] },
    { id: 'blink3', causes: ['certificate'] },
    { id: 'blink4', causes: ['network'] },
    { id: 'blink5', causes: ['reader-module'] },
    ...NO_PICTURE,
  ],
  bridge: [
    {
      id: 'bridgeOffline',
      causes: ['network', 'address', 'unreachable', 'proxy-websocket', 'server-down', 'ssl-mismatch', 'certificate'],
    },
    ...NO_PICTURE,
  ],
};
