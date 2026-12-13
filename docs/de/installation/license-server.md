# Lizenzserver und Telemetrie

<!-- llms-description: Wie Attraccess Lizenzen vom Lizenzserver erhält, verlängert und entfernt, welche Daten genau gesendet werden und wie man das abschaltet. -->

Attraccess-Instanzen können ihre Lizenzen online vom Attraccess-Lizenzserver beziehen. Eine neue, verlängerte oder geänderte Lizenz kommt von selbst an, eine entfernte verschwindet bei der nächsten Verbindung von der Instanz. Über dieselbe Verbindung wird ein täglicher Telemetriebericht gesendet. Jede Instanz funktioniert weiterhin vollständig offline.

> [!IMPORTANT]
> **Ein Update auf eine Version mit dieser Funktion startet die Verbindung, ohne dass jemand etwas tut.** Nach dem Update registriert sich die Instanz im Hintergrund unter `https://license.attraccess.org` und sendet einmal pro Tag einen Telemetriebericht. Um das zu verhindern, setzen Sie die [Umgebungsvariablen](#abschalten) **vor** dem Update (siehe [Aktualisierung](installation/updating.md#lizenzserver-und-telemetrie-nach-einem-update)).

## Wie Lizenzen ankommen

1. Die Instanz registriert sich einmalig beim Lizenzserver. Sie sendet ihre URL und Version und erhält eine **Instanz-ID** und ein Geheimnis zurück (zu sehen unter **Einstellungen → Allgemein → Lizenzserver**).
2. Der Betreiber des Lizenzservers markiert die Instanz als **verifiziert** und weist ihr eine Lizenz zu. Nur verifizierte Instanzen erhalten Lizenzen.
3. Der Server teilt der Instanz mit (über eine Verbindung, die die Instanz selbst öffnet), dass sich ihre Lizenzen geändert haben, und die Instanz holt eine signierte Schlüsselliste. Das geschieht innerhalb weniger Sekunden. Als Rückfall fragt die Instanz einmal pro Stunde nach, und **Jetzt synchronisieren** fragt sofort nach.
4. Wird eine Lizenz auf dem Server verlängert oder geändert, ersetzt ihr neuer Schlüssel den alten in der Liste. Wird eine Lizenz entfernt oder die Instanz unverifiziert, verschwindet der Schlüssel bei der nächsten Verbindung.

Die Liste ist signiert. Attraccess prüft die Signatur mit dem in die Software eingebauten öffentlichen Schlüssel und übernimmt eine Liste nur, wenn sie für diese Instanz bestimmt und neuer als die vorhandene ist. Jeder Schlüssel wird weiterhin einzeln geprüft, genau wie ein eingefügter Schlüssel. Wirkt sich eine Änderung darauf aus, welche Plugins geladen werden (zum Beispiel Reservierungen), startet Attraccess automatisch neu, wie bei einem eingefügten Schlüssel.

Die gemeldete URL ist die **Anwendungs-URL** aus den Einstellungen. Lizenzen sind an sie gebunden. Ändert sie sich, stellt der Server die Schlüssel bei der nächsten Synchronisierung für die neue URL neu aus.

## Verwaltete und manuelle Schlüssel

Unter **Einstellungen → Allgemein → Lizenzschlüssel** ist jeder Schlüssel als **Verwaltet** oder **Manuell** gekennzeichnet.

- **Manuelle** Schlüssel fügen Sie selbst ein. Der Lizenzserver ändert sie nie, und Sie entfernen sie selbst. Bis zu 20 können gespeichert werden.
- **Verwaltete** Schlüssel kommen vom Lizenzserver. In Attraccess können Sie sie nicht entfernen (die API lehnt das mit `LICENSE_KEY_MANAGED` ab); der Lizenzserver entfernt sie. Sie zählen nicht zu den 20 manuellen Schlüsseln.

Beide Arten zählen zusammen, wie mehrere manuelle Schlüssel (siehe [Lizenzschlüssel](settings/overview.md#lizenzschlüssel)).

**Bestehende Kunden:** Ihre Schlüssel bleiben manuell und funktionieren unverändert weiter. Um umzuziehen, lassen Sie Ihre Instanz auf dem Server verifizieren und eine Lizenz zuweisen und entfernen dann den manuellen Schlüssel.

**Netzwerke ohne Internetzugang** schalten die Verbindung ab und fügen Schlüssel weiterhin von Hand ein.

## Was gesendet wird

Die Instanz sendet Daten nur an den Lizenzserver (`LICENSE_SERVER_URL`).

### Registrierung (einmalig, und erneut, wenn der Server die Instanz nicht mehr kennt)

| Feld              | Inhalt                                                |
| ----------------- | ----------------------------------------------------- |
| `url`             | Die Anwendungs-URL aus den Einstellungen, oder nichts |
| `version`         | Die Attraccess-Version                                |
| `protocolVersion` | Die Version dieses Protokolls                         |

Der Server sieht außerdem die IP-Adresse der Anfrage.

### Synchronisierung (stündlich, bei einer Änderungsmeldung und bei **Jetzt synchronisieren**)

| Feld                  | Inhalt                                                |
| --------------------- | ----------------------------------------------------- |
| `url`                 | Die Anwendungs-URL aus den Einstellungen, oder nichts |
| `version`             | Die Attraccess-Version                                |
| `knownKeyListVersion` | Die Version der Schlüsselliste, die die Instanz hat   |

Die Anfrage wird mit dem Geheimnis der Instanz authentifiziert. Nichts über Ihre Benutzer, Ressourcen oder Nutzung ist darin enthalten.

### Telemetrie (höchstens einmal pro UTC-Tag)

Nur Zahlen, Summen und Installationsangaben. Nie sind E-Mail-Adressen, Namen, Benutzer-IDs oder Freitext enthalten.

| Gruppe       | Felder                                                                                                                                                     |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installation | Attraccess-Version, Installationsart (`docker`, `balena` oder `other`), Node.js-Version, Laufzeit in Sekunden, Standard-Systemsprache                      |
| Größe        | Anzahl Benutzer, Ressourcen, Attractap-Lesegeräte und Gruppen; installierte Plugins mit Name und Version                                                   |
| Aktivität    | Für den vorigen UTC-Tag: Anzahl der Nutzungssitzungen, Summe der Nutzungsminuten, Anzahl der von einem Lesegerät gesehenen Karten, Anzahl aktiver Benutzer |
| Lizenz       | Non-Profit, kommerziell oder keine; die genutzten Module; Anzahl der Benutzer und Ressourcen neben ihren Grenzen                                           |

Auf einen zweiten Bericht für denselben Tag antwortet der Server mit „bereits empfangen“; die Instanz wertet das als Erfolg. Auch nicht verifizierte Instanzen (Open-Source- und Non-Profit-Installationen eingeschlossen) senden Telemetrie.

## Wie oft

- Registrierung: einmalig.
- Synchronisierung: wenn der Server die Instanz benachrichtigt, stündlich und bei **Jetzt synchronisieren**.
- Telemetrie: höchstens einmal pro UTC-Tag. Nach einem Fehler wird es bei der nächsten stündlichen Synchronisierung erneut versucht.
- Ist der Server nicht erreichbar, behält die Instanz, was sie hat, zeigt **Nicht erreichbar** mit der Zeit der letzten Synchronisierung und versucht es mit wachsenden Pausen erneut (30 Sekunden bis eine Stunde). Start und Anfragen werden dadurch nie verzögert.

## Abschalten

| Variable                 | Standard                         | Wirkung                                                                                                                                                |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `LICENSE_SERVER_ENABLED` | `true`                           | `false` schaltet Registrierung, Synchronisierung, die Ereignisverbindung und Telemetrie ab. Die Instanz stellt gar keine Anfragen an den Lizenzserver. |
| `TELEMETRY_ENABLED`      | `true`                           | `false` sendet keine Telemetrie. Die Lizenzsynchronisierung läuft weiter.                                                                              |
| `LICENSE_SERVER_URL`     | `https://license.attraccess.org` | Die Adresse des Lizenzservers.                                                                                                                         |

Einstellungen → Allgemein → Lizenzserver zeigt **Deaktiviert**, wenn der Lizenzserver aus ist, und ob die Telemetrie an oder aus ist.

> [!NOTE]
> Ist der Lizenzserver abgeschaltet, entfernt nichts einen bereits gespeicherten verwalteten Schlüssel. Ersetzen Sie ihn in diesem Fall durch einen manuellen Schlüssel.

## Wenn ein Schlüssel abläuft

Ein Lizenzschlüssel, der abläuft, während Attraccess läuft, gewährt sofort nichts mehr, und die Plugins, die ihn brauchen, werden neu bewertet, ohne auf einen Neustart zu warten. Attraccess startet weiterhin nicht, wenn Schlüssel gespeichert sind und keiner davon gültig ist. Das gilt auch für eine Instanz ohne Internet, deren einziger verwalteter Schlüssel abgelaufen ist.

## Datenschutz / DSGVO

- **Die Daten sind nicht anonym.** Der Lizenzserver speichert jeden Bericht zusammen mit der URL der Instanz und einer festen Instanz-ID. Außerdem sieht der Server die IP-Adresse jeder Anfrage.
- Bei Unternehmen, Vereinen und anderen benennt die URL meist eine Organisation. **Bei Hobbyanwendern und Einzelunternehmern können URL und IP-Adresse personenbezogene Daten im Sinne der DSGVO sein.** Der Betreiber des Lizenzservers ist Verantwortlicher dieser Daten; erwähnen Sie sie gegebenenfalls in Ihrer eigenen Datenschutzerklärung.
- Die Telemetrie enthält nur Zahlen und Summen, nie E-Mail-Adressen, Namen, Benutzer-IDs oder Freitext.
- **Aufbewahrung: 24 Monate.** Danach werden die Berichte automatisch gelöscht.
- **Ein Update startet die Verbindung von selbst.** Eine Instanz, die auf diese Version aktualisiert wird, nimmt Kontakt zum Lizenzserver auf, ohne dass jemand etwas tut, es sei denn, sie wurde vorher mit den Umgebungsvariablen oben abgeschaltet.
- Zum Abschalten: `TELEMETRY_ENABLED=false` (keine Telemetrie, Lizenzen werden weiter synchronisiert) oder `LICENSE_SERVER_ENABLED=false` (gar kein Kontakt). Um die zu einer Instanz gespeicherten Daten löschen zu lassen, wenden Sie sich mit der Instanz-ID an den Betreiber des Lizenzservers.
