import { MigrationInterface, QueryRunner } from 'typeorm';

/** [template type, key, informal text a database may still hold, formal text]. */
const FORMAL_TRANSLATIONS: Array<[string, string, string, string]> = [
  [
    'access-change',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'access-change',
    'footer',
    'Du erhältst diese E-Mail, weil Benachrichtigungen über Zugriffsänderungen für dein Konto aktiviert sind.',
    'Sie erhalten diese E-Mail, weil Benachrichtigungen über Zugriffsänderungen für Ihr Konto aktiviert sind.',
  ],
  [
    'verify-email',
    'body',
    'Bitte bestätige deine E-Mail-Adresse, um dein Attraccess-Konto zu aktivieren.',
    'Bitte bestätigen Sie Ihre E-Mail-Adresse, um Ihr Attraccess-Konto zu aktivieren.',
  ],
  [
    'verify-email',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'verify-email',
    'footer',
    'Wenn du kein Konto erstellt hast, kannst du diese E-Mail ignorieren.',
    'Wenn Sie kein Konto erstellt haben, können Sie diese E-Mail ignorieren.',
  ],
  ['verify-email', 'subject', 'Bestätige deine E-Mail-Adresse', 'Bestätigen Sie Ihre E-Mail-Adresse'],
  [
    'delete-account-confirmation',
    'body',
    'Wir haben eine Anfrage erhalten, dein Konto zu löschen. Klicke auf den Button unten, um zu bestätigen. Diese Aktion kann nicht rückgängig gemacht werden.',
    'Wir haben eine Anfrage erhalten, Ihr Konto zu löschen. Klicken Sie auf den Button unten, um zu bestätigen. Diese Aktion kann nicht rückgängig gemacht werden.',
  ],
  [
    'delete-account-confirmation',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'delete-account-confirmation',
    'footer',
    'Wenn du keine Kontolöschung angefordert hast, kannst du diese E-Mail ignorieren.',
    'Wenn Sie keine Kontolöschung angefordert haben, können Sie diese E-Mail ignorieren.',
  ],
  [
    'password-changed',
    'body',
    'Dies ist eine Bestätigung, dass das Passwort für dein Konto ({email}) geändert wurde.',
    'Dies ist eine Bestätigung, dass das Passwort für Ihr Konto ({email}) geändert wurde.',
  ],
  [
    'password-changed',
    'footer',
    'Wenn du diese Änderung nicht vorgenommen hast, setze dein Passwort sofort zurück und kontaktiere den Support.',
    'Wenn Sie diese Änderung nicht vorgenommen haben, setzen Sie Ihr Passwort sofort zurück und kontaktieren Sie den Support.',
  ],
  ['password-changed', 'subject', 'Dein Passwort wurde geändert', 'Ihr Passwort wurde geändert'],
  [
    'user-invitation',
    'body',
    'Du wurdest eingeladen, Attraccess beizutreten. Nimm deine Einladung an, um loszulegen.',
    'Sie wurden eingeladen, Attraccess beizutreten. Nehmen Sie Ihre Einladung an, um loszulegen.',
  ],
  [
    'user-invitation',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  ['user-invitation', 'subject', 'Du wurdest zu Attraccess eingeladen!', 'Sie wurden zu Attraccess eingeladen!'],
  [
    'username-changed',
    'body',
    'Dein Benutzername wurde von <strong>{from}</strong> zu <strong>{to}</strong> geändert.',
    'Ihr Benutzername wurde von <strong>{from}</strong> zu <strong>{to}</strong> geändert.',
  ],
  [
    'username-changed',
    'footer',
    'Wenn du diese Änderung nicht vorgenommen hast, kontaktiere bitte sofort den Support.',
    'Wenn Sie diese Änderung nicht vorgenommen haben, kontaktieren Sie bitte sofort den Support.',
  ],
  ['username-changed', 'subject', 'Dein Benutzername wurde geändert', 'Ihr Benutzername wurde geändert'],
  [
    'reset-password',
    'body',
    'Wir haben eine Anfrage erhalten, dein Passwort zurückzusetzen. Klicke auf den Button unten, um fortzufahren.',
    'Wir haben eine Anfrage erhalten, Ihr Passwort zurückzusetzen. Klicken Sie auf den Button unten, um fortzufahren.',
  ],
  [
    'reset-password',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'reset-password',
    'footer',
    'Wenn du kein Passwort-Reset angefordert hast, kannst du diese E-Mail ignorieren.',
    'Wenn Sie kein Passwort-Reset angefordert haben, können Sie diese E-Mail ignorieren.',
  ],
  ['reset-password', 'subject', 'Setze dein Passwort zurück', 'Setzen Sie Ihr Passwort zurück'],
  [
    'project-invitation',
    'body',
    '{inviter} hat dich eingeladen, dem Projekt <strong>{project}</strong> als <strong>{role}</strong> beizutreten.',
    '{inviter} hat Sie eingeladen, dem Projekt <strong>{project}</strong> als <strong>{role}</strong> beizutreten.',
  ],
  ['project-invitation', 'subject', 'Du wurdest zu {project} eingeladen', 'Sie wurden zu {project} eingeladen'],
  [
    'resource-usage-note-added',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'resource-usage-note-added',
    'footer',
    'Du erhältst diese E-Mail, weil du Einweiser, Betreuer oder Administrator dieser Ressource bist.',
    'Sie erhalten diese E-Mail, weil Sie Einweiser, Betreuer oder Administrator dieser Ressource sind.',
  ],
  [
    'resource-session-ended',
    'body',
    '<strong>{actor}</strong> hat deine aktive Sitzung beendet auf <strong>{resource}</strong>.',
    '<strong>{actor}</strong> hat Ihre aktive Sitzung beendet auf <strong>{resource}</strong>.',
  ],
  [
    'resource-session-ended',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'resource-session-ended',
    'footer',
    'Du erhältst diese E-Mail, weil Benachrichtigungen über beendete Ressourcensitzungen in deinen Einstellungen aktiviert sind.',
    'Sie erhalten diese E-Mail, weil Benachrichtigungen über beendete Ressourcensitzungen in Ihren Einstellungen aktiviert sind.',
  ],
  [
    'resource-session-ending-soon',
    'body',
    'Deine Sitzung auf <strong>{resource}</strong> wird in etwa {minutes} Minuten automatisch beendet. Öffne die Ressource, wenn du sie verlängern möchtest.',
    'Ihre Sitzung auf <strong>{resource}</strong> wird in etwa {minutes} Minuten automatisch beendet. Öffnen Sie die Ressource, wenn Sie sie verlängern möchten.',
  ],
  [
    'resource-session-ending-soon',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'resource-session-ending-soon',
    'footer',
    'Du erhältst diese E-Mail, weil Benachrichtigungen über das bevorstehende Ende von Ressourcensitzungen in deinen Einstellungen aktiviert sind.',
    'Sie erhalten diese E-Mail, weil Benachrichtigungen über das bevorstehende Ende von Ressourcensitzungen in Ihren Einstellungen aktiviert sind.',
  ],
  [
    'resource-session-ending-soon',
    'subject',
    'Deine Sitzung auf {resource} endet bald',
    'Ihre Sitzung auf {resource} endet bald',
  ],
  [
    'maintenance-request-created',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'maintenance-request-created',
    'footer',
    'Du erhältst diese E-Mail, weil du die Wartung für diese Ressource verwalten kannst.',
    'Sie erhalten diese E-Mail, weil Sie die Wartung für diese Ressource verwalten können.',
  ],
  [
    'resource-usage-billing-transaction-summary',
    'body',
    'Deine Sitzung auf <strong>{resource}</strong> ist beendet. Hier ist dein Beleg:',
    'Ihre Sitzung auf <strong>{resource}</strong> ist beendet. Hier ist Ihr Beleg:',
  ],
  [
    'resource-usage-billing-transaction-summary',
    'subject',
    'Dein Nutzungsbeleg für {resource}',
    'Ihr Nutzungsbeleg für {resource}',
  ],
  [
    'resource-usage-billing-transaction-summary',
    'share_of_meter',
    '{share} — dein Anteil an {total}',
    '{share} — Ihr Anteil an {total}',
  ],
  [
    'resource-usage-billing-transaction-summary',
    'share_of_time',
    '{share} s — dein Anteil an {total} s',
    '{share} s — Ihr Anteil an {total} s',
  ],
  [
    'resource-usage-billing-transaction-summary',
    'segment_meter',
    '{start} – {end}: Personen: {people}, gesamt {total} ({totalCredits} Credits), dein Anteil {share} ({shareCredits} Credits)',
    '{start} – {end}: Personen: {people}, gesamt {total} ({totalCredits} Credits), Ihr Anteil {share} ({shareCredits} Credits)',
  ],
  [
    'resource-usage-billing-transaction-summary',
    'segment_time',
    '{start} – {end}: Personen: {people}, gesamt {total} s ({totalCredits} Credits), dein Anteil {share} s ({shareCredits} Credits)',
    '{start} – {end}: Personen: {people}, gesamt {total} s ({totalCredits} Credits), Ihr Anteil {share} s ({shareCredits} Credits)',
  ],
  [
    'resource-usage-billing-transaction-summary',
    'meter_share_pending',
    'Ausstehend: Dein Anteil wird separat abgerechnet, sobald der Zähler wieder gelesen werden kann.',
    'Ausstehend: Ihr Anteil wird separat abgerechnet, sobald der Zähler wieder gelesen werden kann.',
  ],
  [
    'user-retraining-required',
    'body',
    'Deine Einweisung für <strong>{resource}</strong> muss erneuert werden.',
    'Ihre Einweisung für <strong>{resource}</strong> muss erneuert werden.',
  ],
  [
    'user-retraining-required',
    'reason_age',
    'Deine Einweisung hat ihr maximales Alter erreicht und muss erneuert werden.',
    'Ihre Einweisung hat ihr maximales Alter erreicht und muss erneuert werden.',
  ],
  [
    'user-retraining-required',
    'reason_inactivity',
    'Du hast diese Ressource längere Zeit nicht genutzt und musst neu eingewiesen werden.',
    'Sie haben diese Ressource längere Zeit nicht genutzt und müssen neu eingewiesen werden.',
  ],
  [
    'user-retraining-required',
    'reason_default',
    'Deine Einweisung muss erneuert werden.',
    'Ihre Einweisung muss erneuert werden.',
  ],
  [
    'user-retraining-required',
    'blocks_access',
    'Der Zugang zu dieser Ressource ist gesperrt, bis du von einem Einweiser neu eingewiesen wurdest.',
    'Der Zugang zu dieser Ressource ist gesperrt, bis Sie von einem Einweiser neu eingewiesen wurden.',
  ],
  [
    'user-retraining-required',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'user-retraining-required',
    'footer',
    'Du erhältst diese E-Mail, weil deine Einweisung für diese Ressource erneuert werden muss.',
    'Sie erhalten diese E-Mail, weil Ihre Einweisung für diese Ressource erneuert werden muss.',
  ],
  [
    'resource-takeover',
    'body',
    '<strong>{actor}</strong> hat deine aktive Sitzung übernommen auf <strong>{resource}</strong>.',
    '<strong>{actor}</strong> hat Ihre aktive Sitzung übernommen auf <strong>{resource}</strong>.',
  ],
  [
    'resource-takeover',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'resource-takeover',
    'unexpected_note',
    'Wenn dies unerwartet war, prüfe bitte die Ressourcennutzungsseite oder kontaktiere einen Betreuer.',
    'Wenn dies unerwartet war, prüfen Sie bitte die Ressourcennutzungsseite oder kontaktieren Sie einen Betreuer.',
  ],
  [
    'resource-health-changed',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'resource-health-changed',
    'footer',
    'Du erhältst diese E-Mail, weil du diese Ressource verwalten kannst.',
    'Sie erhalten diese E-Mail, weil Sie diese Ressource verwalten können.',
  ],
  [
    'message-received',
    'body',
    '<strong>{sender}</strong> hat dir eine Nachricht geschickt, während du offline warst:',
    '<strong>{sender}</strong> hat Ihnen eine Nachricht geschickt, während Sie offline waren:',
  ],
  [
    'message-received',
    'copy_link',
    'Oder kopiere diesen Link in deinen Browser:<br /><a href="{url}">{url}</a>',
    'Oder kopieren Sie diesen Link in Ihren Browser:<br /><a href="{url}">{url}</a>',
  ],
  [
    'message-received',
    'footer',
    'Du erhältst diese E-Mail, weil du offline warst, als diese Nachricht ankam.',
    'Sie erhalten diese E-Mail, weil Sie offline waren, als diese Nachricht ankam.',
  ],
];

/**
 * ATT-1524: German e-mails address the recipient formally. The German translations of the core templates live in
 * the database, so an existing installation keeps the informal texts the earlier versions stored. A translation that
 * still equals the informal text we shipped is replaced; one an administrator edited (or already replaced) is not.
 */
export class GermanFormalEmailTranslations1797500000000 implements MigrationInterface {
  name = 'GermanFormalEmailTranslations1797500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [templateType, key, informal, formal] of FORMAL_TRANSLATIONS) {
      await queryRunner.query(
        `UPDATE "email_template_translations" SET "value" = $1 WHERE "templateType" = $2 AND "key" = $3 AND "locale" = 'de' AND "value" = $4`,
        [formal, templateType, key, informal],
      );
    }
  }

  public async down(): Promise<void> {
    // The informal texts are not worth restoring: an administrator may have edited rows since.
  }
}
