import type { DeviceText } from '@attraccess/plugins-backend-sdk';

/** Why something a device announces was not taken over. */
export const UNSUPPORTED = {
  component: {
    en: 'This kind of entity is not supported.',
    de: 'Diese Art von Entität wird nicht unterstützt.',
  },
  template: {
    en: 'The value is calculated with a template. Only a plain value or a place in a JSON text can be taken over.',
    de: 'Der Wert wird mit einem Template berechnet. Nur ein einfacher Wert oder eine Stelle in einem JSON-Text lässt sich übernehmen.',
  },
  command_template: {
    en: 'The message is calculated with a template. Only a template that puts in the value can be taken over.',
    de: 'Die Nachricht wird mit einem Template berechnet. Nur ein Template, das den Wert einsetzt, lässt sich übernehmen.',
  },
  incomplete: {
    en: 'The announcement is incomplete: a topic or the choices are missing or not valid.',
    de: 'Die Ankündigung ist unvollständig: Ein Topic oder die Auswahlwerte fehlen oder sind ungültig.',
  },
  encoding: {
    en: 'The device does not send plain text.',
    de: 'Das Gerät sendet keinen einfachen Text.',
  },
  off_delay: {
    en: 'The device never reports "off" itself. Use its topic as an event instead.',
    de: 'Das Gerät meldet „aus“ nie selbst. Verwenden Sie sein Topic stattdessen als Ereignis.',
  },
  code: {
    en: 'The lock asks for a code.',
    de: 'Das Schloss verlangt einen Code.',
  },
  light_commands: {
    en: 'The light is controlled with templates or only through its brightness.',
    de: 'Das Licht wird über Templates oder nur über seine Helligkeit gesteuert.',
  },
  light_colors: {
    en: 'Colours, white tones and effects are not taken over.',
    de: 'Farben, Weißtöne und Effekte werden nicht übernommen.',
  },
  tilt: {
    en: 'The tilt of the slats is not taken over.',
    de: 'Die Neigung der Lamellen wird nicht übernommen.',
  },
  unreadable: {
    en: 'The announcement cannot be read.',
    de: 'Die Ankündigung ist nicht lesbar.',
  },
} as const satisfies Record<string, DeviceText>;

export type UnsupportedReason = keyof typeof UNSUPPORTED;

/** Something that cannot be taken over as it was announced. */
export class UnsupportedError extends Error {
  constructor(readonly reason: UnsupportedReason) {
    super(reason);
    this.name = 'UnsupportedError';
  }
}
