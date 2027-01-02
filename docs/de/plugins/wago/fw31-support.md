# Unterstützungsgrenzen der CC100-FW31-Software

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

## Firmware-Richtlinie für alle Varianten

Jede CC100-Variante, die Attraccess in Betrieb nimmt (`751-9301`, `751-9401`, `751-9402`, `751-9403`; siehe
[unterstützte Controller-Varianten](plugins/wago/cc100-commissioning.md#unterstützte-controller-varianten)),
muss die Firmware **04.09.01(31)** oder **04.10.06(32)** ausführen. Dieselbe Regel gilt für alle
Varianten, nicht eine je Variante. Beide Firmwares liefern dieselbe `/etc/os-release` aus; nur
`/etc/REVISIONS` unterscheidet sie. Die Einrichtung lehnt jede andere Firmware ab, bevor sie etwas
ändert; aktualisieren Sie den Controller, starten Sie ihn neu und versuchen Sie es erneut. Die Servereinstellung `WAGO_CC100_FIRMWARE_BASELINE`
bleibt `31`: Sie nennt die älteste akzeptierte Firmware-Generation, und Firmware 32 wird darunter
akzeptiert.

Der `751-9402` betreibt seine Onboard-E/A auf einem Koprozessor; die Laufzeit steuert ihn über das
Shared-Memory-Gerät `/dev/ONBOARD_IO` an (siehe
[unterstützte Controller-Varianten](plugins/wago/cc100-commissioning.md#unterstützte-controller-varianten)).

## Was die Einrichtung übernimmt

Die Einrichtung übernimmt den CC100: Vorhandene Anwendungen und Workloads funktionieren möglicherweise nicht mehr oder werden gelöscht. Attraccess erhält vorhandene CODESYS-Programme, remanente SPS-Daten (Retain-Daten), andere Workloads oder deren Host-Einstellungen nicht, erstellt keine Sicherungskopie davon und stellt sie nicht wieder her. Die Einrichtung stoppt und deaktiviert CODESYS immer dauerhaft und prüft dies, **bevor sie digitale E/A gewährt**. Nicht unterstützte Komponenten, fehlende Register und andere Schreiber auf den Ausgängen stoppen die Einrichtung. **Erneut versuchen** und **Einrichtung abbrechen** entfernen eine fehlgeschlagene Installation, machen die Übernahme aber nicht rückgängig und aktivieren CODESYS nicht wieder.

Siehe den [Plattform-Vertrag](plugins/wago/commissioning-platform.md) und die [Einrichtungsanleitung](plugins/wago/cc100-commissioning.md). Die oben genannten Kompatibilitätsprüfungen gelten; beliebige Firmware- oder Komponentenversionen werden nicht unterstützt.
