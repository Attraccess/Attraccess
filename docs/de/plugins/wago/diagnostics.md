# WAGO-Diagnose

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Die Karte **Controller** im Tab **Einstellungen** der Geräteseite eines Controllers zeigt Status, Software und Verbindung; der Tab **Konfiguration · WAGO** ist die Frontplatte mit den Live-Werten.

Eine angewendete Konfiguration ist kein Nachweis dafür, dass die physischen Ein- und Ausgänge funktionieren. Der Controller meldet, ob seine Hardware verfügbar ist; `false` macht seine Werte ungültig, `true` belegt dagegen nicht, dass die Verdrahtung funktioniert. Werte ohne Zeitstempel werden nie als aktuell angezeigt, und beibehaltene Ausgangszustände können alt sein. Letzte Fehler bleiben eine Weile sichtbar; dass sie verschwinden, zeigt nicht, dass die Ursache behoben ist.

## Auf der Ressourcenseite

Personen mit **Ressourcen verwalten** sehen die Steuerungen, die die Flows einer Ressource verwenden, in der Kachel [Geräte](devices/overview.md#geräte-auf-der-ressourcenseite) ihrer [Detailseite](resources/resource-details.md). Unter **Handlungsbedarf** stehen eine nicht erreichbare Steuerung und ihre Einrichtungsprobleme, etwa eine abgelehnte Konfiguration, eine Störung oder ein Flow, dessen Kanal fehlt, mit einem Link zur Steuerung oder zum Flow. Eine Steuerung, die sich seit dem Start von Attraccess nicht gemeldet hat oder noch keine bestätigte Konfiguration hat, gilt als unbekannt. Während ein Update ihre Software neu startet, gilt eine Steuerung als nicht erreichbar, wie jede, von der nichts zu hören ist.

## Verworfene Nachrichten

Der Controller zählt die Nachrichten, die er ohne Verarbeitung verwirft, nach Grund: `oversized` (über seiner Byte-Obergrenze) und `overload` (eingehend, während sein Abonnement bereits 100 wartende Nachrichten hatte). Die Zahlen stammen aus dem letzten Heartbeat; bei einem veralteten oder fehlenden Heartbeat gibt es keinen aktuellen Bericht. Nur Laufzeiten, die `bounded-messages-v1` melden, senden sie. Eine verworfene Nachricht erhält keine Antwort: Ein verworfener Befehl läuft wie ein Befehl an einen Offline-Controller in einen Timeout. Grenzen: [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md#von-der-integration-erzwungene-grenzen).
