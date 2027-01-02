// Why something was not done: a stable code with a text in both languages, the HTTP status follows from the code.
import type { DeviceText } from '@attraccess/plugins-backend-sdk';

const FAILURES = {
  not_allowed: [403, 'You may not do this.', 'Das dürfen Sie nicht.'],
  no_session: [403, 'Start a session on the resource first.', 'Starten Sie zuerst eine Sitzung an der Ressource.'],
  no_printer: [404, 'No printer found.', 'Kein Drucker gefunden.'],
  not_supported: [409, 'This printer cannot do this.', 'Dieser Drucker kann das nicht.'],
  status_only: [
    409,
    'The printer only reports its status. An administrator has to allow control.',
    'Der Drucker meldet nur seinen Status. Ein Administrator muss die Steuerung erlauben.',
  ],
  offline: [409, 'The printer is not reachable.', 'Der Drucker ist nicht erreichbar.'],
  busy: [409, 'The printer is busy.', 'Der Drucker ist belegt.'],
  not_printing: [409, 'Nothing is printing.', 'Es wird nicht gedruckt.'],
  bed_not_confirmed: [
    400,
    'Confirm that the print bed is empty and clean.',
    'Bestätigen Sie, dass das Druckbett leer und sauber ist.',
  ],
  file_missing: [404, 'The file does not exist.', 'Die Datei gibt es nicht.'],
  file_type: [400, 'This printer cannot print this type of file.', 'Diesen Dateityp kann der Drucker nicht drucken.'],
  // Where nobody chose a printer.
  file_type_unknown: [400, 'No printer takes this type of file.', 'Kein Drucker nimmt diesen Dateityp an.'],
  file_not_sliced: [400, 'The file is not sliced.', 'Die Datei ist nicht geslict.'],
  file_unreadable: [400, 'The file cannot be read.', 'Die Datei kann nicht gelesen werden.'],
  file_empty: [400, 'The file is empty.', 'Die Datei ist leer.'],
  file_too_large: [
    413,
    'The file is too large. At most {max} MB are allowed.',
    'Die Datei ist zu groß. Erlaubt sind höchstens {max} MB.',
  ],
  upload_running: [409, 'Wait until your other upload is finished.', 'Warten Sie, bis Ihr anderer Upload fertig ist.'],
  too_many_files: [400, 'Delete some of your files first.', 'Löschen Sie zuerst einige Ihrer Dateien.'],
  file_outdated: [
    409,
    'The file or the printer’s settings changed since it was sliced. Slice it again.',
    'Die Datei oder die Einstellungen des Druckers haben sich seit dem Slicen geändert. Slicen Sie sie erneut.',
  ],
  result_no_room: [
    400,
    'There is no room for the result. Delete some of your files and slice again.',
    'Für das Ergebnis ist kein Platz. Löschen Sie einige Ihrer Dateien und slicen Sie erneut.',
  ],
  wrong_model: [
    400,
    'The file was sliced for another printer model.',
    'Die Datei wurde für ein anderes Druckermodell geslict.',
  ],
  plate_missing: [400, 'The file has no such plate.', 'Die Datei hat keine solche Platte.'],
  mixed_spools: [
    400,
    'A print takes either the external spool or the AMS, not both.',
    'Ein Druck verwendet entweder die externe Spule oder das AMS, nicht beides.',
  ],
  developer_mode_required: [
    409,
    'The printer refused the command. Switch on LAN mode and Developer Mode at the printer.',
    'Der Drucker hat den Befehl abgelehnt. Schalten Sie am Drucker den LAN-Modus und den Entwicklermodus ein.',
  ],
  mapping_needed: [
    400,
    'Choose which material slot to use for each colour.',
    'Wählen Sie für jede Farbe einen Materialplatz.',
  ],
  upload_failed: [
    502,
    'The file could not be sent to the printer.',
    'Die Datei konnte nicht an den Drucker gesendet werden.',
  ],
  rejected: [
    502,
    'The printer refused. Look at the printer’s screen.',
    'Der Drucker hat abgelehnt. Sehen Sie auf den Bildschirm des Druckers.',
  ],
  rejected_because: [502, 'The printer refused: {text} ({code})', 'Der Drucker hat abgelehnt: {text} ({code})'],
  rejected_code: [502, 'The printer refused with error {code}.', 'Der Drucker hat mit Fehler {code} abgelehnt.'],
  rejected_status: [502, 'The printer refused (HTTP {status}).', 'Der Drucker hat abgelehnt (HTTP {status}).'],
  rejected_credentials: [
    502,
    'The printer refused the stored credentials.',
    'Der Drucker hat die gespeicherten Zugangsdaten abgelehnt.',
  ],
  unconfirmed: [
    502,
    'The printer did not confirm it. Look at the printer before trying again.',
    'Der Drucker hat es nicht bestätigt. Sehen Sie am Drucker nach, bevor Sie es erneut versuchen.',
  ],
  printer_error: [
    409,
    'The printer reports an error. Look at the printer first.',
    'Der Drucker meldet einen Fehler. Sehen Sie zuerst am Drucker nach.',
  ],
  not_while_paused: [
    409,
    'This is not possible while a print is paused.',
    'Das geht nicht, während ein Druck pausiert ist.',
  ],
  filament_running: [
    409,
    'The printer is working on the filament. Wait until it is done.',
    'Der Drucker arbeitet gerade am Filament. Warten Sie, bis er fertig ist.',
  ],
  drying_running: [
    409,
    'Filament is being dried. Stop drying first.',
    'Es wird gerade Filament getrocknet. Beenden Sie zuerst das Trocknen.',
  ],
  slot_missing: [400, 'The printer has no such material slot.', 'Diesen Materialplatz hat der Drucker nicht.'],
  slot_active: [409, 'This filament is loaded already.', 'Dieses Filament ist bereits geladen.'],
  slot_empty: [409, 'There is no filament in this slot.', 'In diesem Materialplatz ist kein Filament.'],
  unload_first: [
    409,
    'Unload the filament that is in the print head first.',
    'Entladen Sie zuerst das Filament, das im Druckkopf ist.',
  ],
  nothing_loaded: [409, 'No filament is loaded.', 'Es ist kein Filament geladen.'],
  spool_identified: [
    409,
    'The printer knows this spool by its tag. Its material and colour cannot be changed.',
    'Der Drucker erkennt diese Spule an ihrem Chip. Material und Farbe können nicht geändert werden.',
  ],
  material_unknown: [400, 'Choose a material from the list.', 'Wählen Sie ein Material aus der Liste.'],
  color_invalid: [400, 'Choose a colour.', 'Wählen Sie eine Farbe.'],
  temperature_range: [
    400,
    'Enter a temperature from {min} to {max} °C.',
    'Geben Sie eine Temperatur von {min} bis {max} °C ein.',
  ],
  heat_range: [
    400,
    'Enter 0 to switch the heater off, or a temperature from {min} to {max} °C.',
    'Geben Sie 0 ein, um die Heizung auszuschalten, oder eine Temperatur von {min} bis {max} °C.',
  ],
  drying_hours: [400, 'Enter {min} to {max} hours.', 'Geben Sie {min} bis {max} Stunden ein.'],
  drying_no_power: [
    409,
    'The changer needs its own power supply for drying.',
    'Zum Trocknen braucht der Materialwechsler sein eigenes Netzteil.',
  ],
  drying_filament_out: [
    409,
    'There is still filament in the outlet of the changer. Unload it first.',
    'Im Ausgang des Materialwechslers ist noch Filament. Entladen Sie es zuerst.',
  ],
  drying_blocked: [409, 'The changer cannot dry now.', 'Der Materialwechsler kann gerade nicht trocknen.'],
  not_drying: [409, 'Nothing is being dried.', 'Es wird nichts getrocknet.'],
  filament_waiting: [
    409,
    'The printer is waiting for help with the filament. Answer it under Filament first.',
    'Der Drucker wartet auf Hilfe beim Filament. Antworten Sie ihm zuerst unter „Filament“.',
  ],
  no_filament_problem: [409, 'The printer is not waiting for anything.', 'Der Drucker wartet auf nichts.'],
  nozzle_cold: [
    409,
    'The nozzle is too cold. Heat it to at least {min} °C first.',
    'Die Düse ist zu kalt. Heizen Sie sie zuerst auf mindestens {min} °C.',
  ],
  not_homed: [409, 'Home the printer first.', 'Fahren Sie den Drucker zuerst in die Grundstellung.'],
  distance_invalid: [400, 'This distance is not possible.', 'Diese Strecke ist nicht möglich.'],
  operation_invalid: [400, 'The command is not complete.', 'Der Befehl ist nicht vollständig.'],
  not_done: [
    502,
    'The printer did not do it. Look at the printer for the reason.',
    'Der Drucker hat es nicht ausgeführt. Den Grund sehen Sie am Drucker.',
  ],
  mapping_failed: [
    502,
    'The material changer did not accept the chosen slots. The print was not started.',
    'Der Materialwechsler hat die gewählten Materialplätze nicht angenommen. Der Druck wurde nicht gestartet.',
  ],
  start_open: [
    409,
    'The printer has not confirmed the last start. Look at the printer. If it does not print, try again in a few minutes.',
    'Der Drucker hat den letzten Start nicht bestätigt. Sehen Sie am Drucker nach. Wenn er nicht druckt, versuchen Sie es in einigen Minuten erneut.',
  ],
  slicer_off: [409, 'No slicer is set up.', 'Es ist kein Slicer eingerichtet.'],
  slicer_unavailable: [503, 'The slicer is currently not available.', 'Der Slicer ist gerade nicht verfügbar.'],
  slicer_settings: [409, 'The slicer settings cannot be used.', 'Die Slicer-Einstellungen sind nicht verwendbar.'],
  slicer_locked: [
    409,
    'The deployment provides the slicer connection; change it there.',
    'Die Slicer-Verbindung kommt aus der Installation und wird dort geändert.',
  ],
  slicer_url: [
    400,
    'Enter an https address, or http to this computer.',
    'Geben Sie eine https-Adresse ein, oder http zu diesem Rechner.',
  ],
  slicer_token: [400, 'Enter the token again for this address.', 'Geben Sie das Token für diese Adresse erneut ein.'],
  slicer_token_missing: [400, 'Enter the token.', 'Geben Sie das Token ein.'],
  slicer_token_format: [
    400,
    'The token has 32 to 512 characters without spaces.',
    'Das Token hat 32 bis 512 Zeichen ohne Leerzeichen.',
  ],
  slicing_disabled: [403, 'You may not slice for this printer.', 'Für diesen Drucker dürfen Sie nicht slicen.'],
  no_profile: [
    409,
    'No slicing profile is set up for this printer.',
    'Für diesen Drucker ist kein Slicing-Profil eingerichtet.',
  ],
  profile_unknown: [
    409,
    'A slicing profile of this printer is not available any more. A manager has to choose it again.',
    'Ein Slicing-Profil dieses Druckers ist nicht mehr verfügbar. Verantwortliche müssen es neu wählen.',
  ],
  profile_invalid: [400, 'This is not an OrcaSlicer profile.', 'Das ist kein OrcaSlicer-Profil.'],
  profile_parent_unknown: [
    400,
    'The profile "{name}" is based on a profile the slicer does not have. Export it again from a current OrcaSlicer.',
    'Das Profil „{name}“ baut auf einem Profil auf, das der Slicer nicht hat. Exportieren Sie es erneut aus einem aktuellen OrcaSlicer.',
  ],
  profile_bed_invalid: [
    400,
    'The printer profile has no usable build volume.',
    'Das Druckerprofil hat keinen verwendbaren Bauraum.',
  ],
  profile_incompatible: [
    400,
    'The profile "{name}" is not made for this printer. Choose one that fits the printer profile.',
    'Das Profil „{name}“ ist nicht für diesen Drucker gemacht. Wählen Sie eines, das zum Druckerprofil passt.',
  ],
  nozzle_no_filament: [
    400,
    'None of the selected filaments fits "{name}". Select one that does, or offer all filaments.',
    'Keines der ausgewählten Filamente passt zu „{name}“. Wählen Sie ein passendes aus oder bieten Sie alle Filamente an.',
  ],
  nozzle_gone: [
    409,
    'The chosen nozzle is no longer offered for this printer. Choose another one.',
    'Die gewählte Düse wird für diesen Drucker nicht mehr angeboten. Wählen Sie eine andere.',
  ],
  plate_gone: [
    409,
    'The chosen build plate is no longer offered for this printer. Choose another one.',
    'Die gewählte Druckplatte wird für diesen Drucker nicht mehr angeboten. Wählen Sie eine andere.',
  ],
  process_gone: [
    409,
    'The chosen printing profile is no longer offered for this nozzle. Choose another one.',
    'Das gewählte Druckprofil wird für diese Düse nicht mehr angeboten. Wählen Sie ein anderes.',
  ],
  filament_gone: [
    409,
    'The chosen filament "{name}" is no longer offered for this printer and nozzle. Choose another one.',
    'Das gewählte Filament „{name}“ wird für diesen Drucker und diese Düse nicht mehr angeboten. Wählen Sie ein anderes.',
  ],
  filament_gone_imported: [
    409,
    'The imported filament profile chosen before is no longer offered for this printer and nozzle. Choose another one.',
    'Das zuvor gewählte importierte Filamentprofil wird für diesen Drucker und diese Düse nicht mehr angeboten. Wählen Sie ein anderes.',
  ],
  profile_nozzles: [
    400,
    'Printers with more than one nozzle cannot be sliced for here. Choose a profile with one nozzle.',
    'Für Drucker mit mehreren Düsen kann hier nicht geslict werden. Wählen Sie ein Profil mit einer Düse.',
  ],
  profiles_mismatch: [
    422,
    'The slicing profiles of this printer do not fit together. A manager has to choose them again.',
    'Die Slicing-Profile dieses Druckers passen nicht zusammen. Verantwortliche müssen sie neu wählen.',
  ],
  profile_missing: [404, 'The profile does not exist.', 'Das Profil gibt es nicht.'],
  project_missing: [404, 'The file does not exist.', 'Die Datei gibt es nicht.'],
  too_many_slices: [
    429,
    'Wait until your other slices are done.',
    'Warten Sie, bis Ihre anderen Slicing-Vorgänge fertig sind.',
  ],
  invalid_option: [400, 'The setting "{key}" is not allowed.', 'Die Einstellung „{key}“ ist nicht erlaubt.'],
  invalid_project: [400, 'The data is not valid.', 'Die Daten sind ungültig.'],
  no_objects: [400, 'There is nothing on the plate.', 'Auf der Platte liegt nichts.'],
  model_unreadable: [400, 'The model cannot be read.', 'Das Modell kann nicht gelesen werden.'],
  model_empty: [400, 'The model is empty.', 'Das Modell ist leer.'],
  model_too_large: [413, 'The model is too large.', 'Das Modell ist zu groß.'],
  model_too_complex: [
    413,
    'The model has too many triangles. Reduce them and upload it again.',
    'Das Modell hat zu viele Dreiecke. Verringern Sie diese und laden Sie es erneut hoch.',
  ],
  model_sliced: [
    400,
    'This file is sliced already. Upload it as a sliced file.',
    'Diese Datei ist bereits geslict. Laden Sie sie als geslicte Datei hoch.',
  ],
  model_sliced_unprintable: [
    400,
    'This file is sliced already, and this printer cannot print it. Upload the model before slicing (STL, OBJ or 3MF), or G-code.',
    'Diese Datei ist bereits geslict, und dieser Drucker kann sie nicht drucken. Laden Sie das Modell vor dem Slicen (STL, OBJ oder 3MF) oder G-Code hoch.',
  ],
  off_bed: [400, '"{name}" is not completely on the plate.', '„{name}“ liegt nicht vollständig auf der Platte.'],
  too_tall: [400, '"{name}" is too tall for this printer.', '„{name}“ ist zu hoch für diesen Drucker.'],
  tower_no_room: [
    400,
    'There is no room for the prime tower. Move the objects together or use one colour.',
    'Es ist kein Platz für den Spülturm. Rücken Sie die Objekte zusammen oder drucken Sie einfarbig.',
  ],
  material_not_offered: [
    409,
    'This printer is not set up for slicing with {material}. Choose another slot, or ask a manager to add the material.',
    'Dieser Drucker ist nicht für das Slicen mit {material} eingerichtet. Wählen Sie einen anderen Materialplatz oder bitten Sie Verantwortliche, das Material hinzuzufügen.',
  ],
  spool_not_offered: [
    409,
    'The printer has {material} loaded, which is not offered for slicing. Load another material, or choose the filament profile yourself.',
    'Im Drucker ist {material} eingelegt. Dieses Material wird nicht zum Slicen angeboten. Legen Sie ein anderes Material ein oder wählen Sie das Filamentprofil selbst.',
  ],
  mixed_materials: [
    400,
    'These materials cannot be printed together.',
    'Diese Materialien können nicht zusammen gedruckt werden.',
  ],
  slicer_failed: [
    422,
    'The model cannot be sliced with these settings.',
    'Das Modell kann mit diesen Einstellungen nicht geslict werden.',
  ],
  slicer_memory: [
    422,
    'The slicer ran out of memory. Try a model with fewer triangles or a coarser quality.',
    'Dem Slicer ist der Speicher ausgegangen. Versuchen Sie ein Modell mit weniger Dreiecken oder eine gröbere Qualität.',
  ],
  model_unsliceable: [
    422,
    'The slicer cannot make layers of this model. It may be damaged, too thin or too small.',
    'Der Slicer kann aus diesem Modell keine Schichten machen. Es ist vielleicht beschädigt, zu dünn oder zu klein.',
  ],
  result_too_large: [
    422,
    'The sliced file is too large. Try a coarser quality, less infill or fewer objects.',
    'Die geslicte Datei ist zu groß. Versuchen Sie eine gröbere Qualität, weniger Füllung oder weniger Objekte.',
  ],
  objects_overlap: [
    422,
    'Objects overlap each other or the prime tower. Move them apart.',
    'Objekte überschneiden sich miteinander oder mit dem Spülturm. Rücken Sie sie auseinander.',
  ],
  outside_plate: [422, 'Something is not completely on the plate.', 'Etwas liegt nicht vollständig auf der Platte.'],
  plate_material: [
    422,
    'This material cannot be printed on the chosen plate type.',
    'Dieses Material kann nicht auf dem gewählten Plattentyp gedruckt werden.',
  ],
  slice_timeout: [
    422,
    'Slicing took too long. Try a smaller model or a faster quality.',
    'Das Slicen hat zu lange gedauert. Versuchen Sie ein kleineres Modell oder eine schnellere Qualität.',
  ],
  slice_interrupted: [
    409,
    'Slicing was interrupted. Try again.',
    'Das Slicen wurde unterbrochen. Versuchen Sie es erneut.',
  ],
  project_changed: [
    409,
    'This file was changed elsewhere. Load it again.',
    'Diese Datei wurde an anderer Stelle geändert. Laden Sie sie neu.',
  ],
  job_missing: [404, 'The slice does not exist.', 'Den Slicing-Vorgang gibt es nicht.'],
  job_not_ready: [409, 'The slice is not finished.', 'Der Slicing-Vorgang ist nicht fertig.'],
  job_outdated: [
    409,
    'Something changed since this slice. Slice again.',
    'Seit diesem Slicing-Vorgang hat sich etwas geändert. Slicen Sie neu.',
  ],
} as const satisfies Record<string, readonly [number, string, string]>;

export type FailureCode = keyof typeof FAILURES;

/** What a text names, such as `{max}`; a text of its own when it differs by language. */
export type FailureValues = Readonly<Record<string, string | number | DeviceText>>;

export function failureText(code: FailureCode, values: FailureValues = {}): DeviceText {
  const fill = (text: string, language: 'en' | 'de') =>
    Object.entries(values).reduce(
      (result, [name, value]) =>
        // By function: a `$` in the value stands for itself.
        result.replace(`{${name}}`, () => String(typeof value === 'object' ? value[language] : value)),
      text,
    );
  return { en: fill(FAILURES[code][1], 'en'), de: fill(FAILURES[code][2], 'de') };
}

export const failureStatus = (code: FailureCode): number => FAILURES[code][0];

export class PrinterFailure extends Error {
  constructor(
    readonly code: FailureCode,
    readonly values?: FailureValues,
    /** A page that explains it. */
    readonly help?: DeviceText,
  ) {
    super(code);
    this.name = 'PrinterFailure';
  }
}
