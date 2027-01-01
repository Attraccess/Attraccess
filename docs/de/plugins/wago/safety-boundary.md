# WAGO-Sicherheitsgrenze und Formulierungs-Checkliste

<!-- llms-description: Legt fest, dass die WAGO-Integration der betrieblichen Steuerung und keiner Sicherheitsfunktion dient, mit einer Formulierungs-Checkliste für Prüfer. -->

> [!NOTE]
> Nur verfügbar, wenn das Plugin **WAGO** installiert ist. Siehe [Plugins installieren](plugins/installing-plugins.md).

Die WAGO-Integration steuert Ausgänge für **betriebliche** Zwecke. Sie ist keine Sicherheitsfunktion. Diese Seite ist
die einzige Referenz für diese Grenze. Prüfer verwenden die folgende Checkliste, um zu bestätigen, dass jede Stelle, die
die Grenze nennt, dasselbe aussagt, auf Englisch und auf Deutsch.

## Die Grenze

1. **Nicht sicherheitsbewertet.** Die CC100-Laufzeit, das Plugin, die Freigabebedingungen, die Rückmeldungsprüfungen
   und die Trennungsrichtlinien sind kein Not-Halt, kein Personenschutz und kein Ersatz für zertifizierte
   Sicherheitsschaltungen.
2. **Sicherheitsschaltungen bleiben unabhängig.** Offizielle Not-Halt- und Sicherheitsschaltungen müssen ohne
   Attraccess verdrahtet bleiben und funktionieren.
3. **Nur betriebliche Steuerung.** Freigabebedingungen, Freigabeanforderungen, Rückmeldungs-Zeitlimits und
   Trennungsrichtlinien (`hold`, `immediate`, `watchdog`) verringern betriebliche Fehler. Sie machen einen Ausgang
   nicht sicher.
4. **Die Installation ist destruktiv.** Die Inbetriebnahme ersetzt die Controller-Software und deaktiviert CODESYS
   dauerhaft. Attraccess erstellt keine Sicherungskopie dessen, was vorher auf dem Controller war, bewahrt es nicht und stellt
   es nicht wieder her.
5. **Zurückgestellte Funktionen werden nicht beworben.** Abrechnung, Telemetrie-Verlauf und Arbitrierung sind
   zurückgestellt und dürfen nicht als verfügbar beschrieben werden.

## Prüfer-Checkliste

Bestätigen Sie für jede Aussage, dass die Formulierung an jeder Stelle weiterhin der obigen Grenze entspricht und dass
der deutsche Text dieselbe Bedeutung hat (keine abgeschwächte). Die Einträge für `EN` und `DE` liegen in
`apps/plugins/wago/frontend/src/`.

| #   | Aussage                                                                                  | Wo sie vorkommt                                                                                                                                                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Nicht sicherheitsbewertet, kein Not-Halt und kein Personenschutz                         | [Überblick](plugins/wago/overview.md), [Inbetriebnahme](plugins/wago/cc100-commissioning.md#sicherheitsgrenze), [Laufzeit](plugins/wago/cc100-runtime.md#sicherheitsgrenze), `HARDWARE.md`, `cc100-runtime/manifest.json` (`safetyRated: false`), `package.json`-Beschreibung |
| 2   | Sicherheitsschaltungen bleiben unabhängig                                                | [Inbetriebnahme](plugins/wago/cc100-commissioning.md#sicherheitsgrenze), [Laufzeit](plugins/wago/cc100-runtime.md#sicherheitsgrenze), [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md)                                                               |
| 3   | Freigabebedingungen, Freigabeanforderungen und Trennungsrichtlinien sind nur betrieblich | [Laufzeit](plugins/wago/cc100-runtime.md#brokerverlust), `configuration/model.ts` (`guarded-enable-request`)                                                                                                                                                                  |
| 4   | Die Installation ist destruktiv; keine Sicherungskopie und keine Wiederherstellung       | [Inbetriebnahme](plugins/wago/cc100-commissioning.md), `setup.*.json` (`confirm.warning`, `running.stopErased`)                                                                                                                                                               |
| 5   | Zurückgestellte Funktionen werden nicht beworben                                         | [Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md)                                                                                                                                                                                                     |
