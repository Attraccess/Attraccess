# Matter: Backup und Wiederherstellung

<!-- llms-description: Matter sichern und wiederherstellen: Die Attraccess-Datenbanksicherung enthält die ganze Fabric; der Host-Geheimschlüssel ist nötig; Folgen einer älteren Sicherung. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **Matter** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Matter hat **keine eigene Sicherung**. Die Matter-Fabric liegt in der PostgreSQL-Datenbank von Attraccess, deshalb deckt die normale [Attraccess-Sicherung](installation/backup-restore.md) (`pg_dump`) Matter vollständig ab. Der Sidecar speichert nichts auf der Festplatte, dort gibt es also nichts zu sichern.

> [!WARNING]
> Die Matter-Werte in der Datenbank sind mit einem Schlüssel aus dem [Hauptgeheimnis](settings/security.md#hauptgeheimnis) von Attraccess verschlüsselt, das im Speicherverzeichnis liegt. **Eine Sicherung ist nur mit dem Hauptgeheimnis derselben Installation verwendbar.** Sichern Sie die Datenbank und das Speicherverzeichnis zusammen. Ohne das Hauptgeheimnis lässt sich die Fabric nicht mehr lesen, und alle Geräte müssen auf Werkseinstellungen zurückgesetzt und neu in Betrieb genommen werden.

## Was in der Datenbanksicherung steckt

- Die Matter-Fabric mit ihren Schlüsseln und alles, was matter.js und der Sidecar sonst ablegen (verschlüsselt).
- Die Verbindungseinstellungen: Sidecar-URL, Service-Token (verschlüsselt) und CA-Zertifikat.
- Die Buchführung zum Verlauf.
- Das Audit-Log mit dem Matter-Verlauf.

Eigene Gerätenamen hat Attraccess nicht: Der Name eines Geräts ist das auf dem Gerät gespeicherte NodeLabel, eine Wiederherstellung benennt also kein Gerät um. Der verschlüsselte matter.js-Speicher hält nur eine Kopie davon.

## Wiederherstellen

1. Spielen Sie die Datenbank und das Speicherverzeichnis wie unter [Backup und Wiederherstellung](installation/backup-restore.md) beschrieben ein.
2. Starten Sie Attraccess. Es verbindet sich mit dem Sidecar und hängt den Speicher an. Der Sidecar braucht keine eigenen Daten, ein neuer, leerer Sidecar funktioniert also auch.
3. Prüfen Sie **Geräte → Alle Geräte** (Filter **Herkunft** = **Matter**) und **Einstellungen → Matter**.

Der Sidecar setzt seine Nachrichtenzähler und den Node-ID-Vergeber bei jedem Anhängen des Speichers weiter. Eine zurückgespielte, ältere Datenbank verwendet deshalb nie einen Zähler oder eine Node-ID zweimal.

### Nach dem Einspielen einer älteren Sicherung

Eine Sicherung ist eine Momentaufnahme:

- **Später beigetretene Geräte sind verloren.** Sie halten noch die Attraccess-Fabric. Setzen Sie sie auf Werkseinstellungen zurück und nehmen Sie sie neu in Betrieb.
- **Später entfernte Geräte stehen wieder in der Liste.** Antworten sie nicht, entfernen Sie sie mit **Entfernen aus der Fabric erzwingen**.
- Nach der Sicherung geschriebene Verlaufseinträge fehlen, weil das Audit-Log in derselben Datenbank liegt.

> [!WARNING]
> Lassen Sie eine zurückgespielte Kopie der Datenbank nicht an Ihren Geräten laufen, solange das Original noch läuft. Beide würden dieselbe Fabric benutzen.

## Umzug auf einen neuen Server

Spielen Sie die Datenbank und das Speicherverzeichnis ein. Betreiben Sie einen Sidecar im selben Netzwerk wie die Geräte. Haben sich seine Adresse oder sein Token geändert, tragen Sie die neuen unter **Einstellungen → Matter → Infrastruktur** ein.

## Sicherungen früherer Releases

Frühere Releases des Matter-Plugins haben eigene verschlüsselte Backup-Dateien mit einem Wiederherstellungsschlüssel erzeugt. **Diese Dateien lassen sich nicht mehr einspielen.** Siehe [Update von einem früheren Matter-Release](plugins/matter/operator.md#update-von-einem-früheren-matter-release).

Siehe auch: [Attraccess sichern und wiederherstellen](installation/backup-restore.md), die [Betriebsanleitung](plugins/matter/operator.md) und das [Datenmodell](plugins/matter/data-model.md).
