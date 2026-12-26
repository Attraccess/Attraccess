// Why a whole flow stays with the replaced device.
import type { ReplacementConflictDto } from './device-replacement.dto';

export type NamedConflict = ReplacementConflictDto;

const flowConflict = (code: string, en: string, de: string): NamedConflict => ({
  nodeId: null,
  nodeType: null,
  code,
  text: { en, de },
});

export const STOPPED = flowConflict(
  'stopped',
  'The flow is stopped and waits for its repair.',
  'Der Flow ist angehalten und wartet auf seine Reparatur.',
);
export const EDITED = flowConflict(
  'being_edited',
  'Somebody is editing the flow. Try again when they are done.',
  'Jemand bearbeitet den Flow. Versuchen Sie es erneut, wenn die Bearbeitung beendet ist.',
);
export const IN_USE = flowConflict(
  'session_running',
  'The resource is in use. Try again when the session is over.',
  'Die Ressource wird gerade benutzt. Versuchen Sie es erneut, wenn die Sitzung beendet ist.',
);
export const CHANGED = flowConflict('changed', 'The flow changed meanwhile.', 'Der Flow wurde inzwischen geändert.');
export const DELETED = flowConflict(
  'deleted',
  'The flow was deleted meanwhile.',
  'Der Flow wurde inzwischen gelöscht.',
);
export const FAILED = flowConflict(
  'failed',
  'The flow could not be changed. The log of the server says why.',
  'Der Flow konnte nicht geändert werden. Den Grund nennt das Protokoll des Servers.',
);
/** What passes by itself: another try can change the flow without anybody repairing it. */
export const PASSING: readonly string[] = [EDITED, IN_USE, CHANGED].map(({ code }) => code);

export const MESSAGE_DATA = flowConflict(
  'message_data',
  'A later step reads the data of the MQTT message or reply. The replacement device sends other data.',
  'Ein späterer Schritt liest die Daten der MQTT-Nachricht oder Antwort. Das Ersatzgerät sendet andere Daten.',
);

/** `{{json this}}`, or data that goes to flows nobody can name beforehand. */
export const ALL_READ = flowConflict(
  'result_read',
  'A later step uses all data of the run at once, or sends it to other flows by name. The replacement device puts something else there. Change that step, then check again.',
  'Ein späterer Schritt nutzt alle Daten des Laufs auf einmal oder sendet sie über einen Namen an andere Flows. Beim Ersatzgerät steht dort etwas anderes. Ändern Sie diesen Schritt und prüfen Sie erneut.',
);

/** `field` as the later step writes it, such as `press.event`. */
export const resultRead = (field: string) =>
  flowConflict(
    'result_read',
    `A later step reads "${field}", and the replacement device puts something else there. Change that step, then check again.`,
    `Ein späterer Schritt liest „${field}“, und beim Ersatzgerät steht dort etwas anderes. Ändern Sie diesen Schritt und prüfen Sie erneut.`,
  );
