# Wie viel Sicherheit brauche ich?

<!-- llms-description: Welcher Schutz in Attraccess sich für wen lohnt und was er kostet: gesicherte Reader, Karten, Starten von außen, Passwörter und wer was sieht. -->

Jeder Schutz kostet etwas: Geld, Zeit oder Bequemlichkeit. Stört er zu sehr, klemmen die Leute einen Keil in die Tür, und Sie haben weniger Sicherheit als vorher. Beginnen Sie deshalb mit einer Frage: **Was passiert, wenn die falsche Person diese Maschine startet oder diese Tür öffnet?**

```mermaid
flowchart TD
  accTitle: Den passenden Schutz wählen
  q{Was passiert, wenn die falsche Person hineinkommt?} -- Es ist ärgerlich --> basic[Grundschutz]
  q -- Es wird teuer oder gefährlich --> seen{Sehen andere den Reader und die Tür?}
  seen -- Ja --> more[Grundschutz und nur kopiersichere Karten]
  seen -- Nein --> full[Auch Reader, Schloss und Kabel sichern]
```

Das können Sie für jede Tür und Maschine einzeln entscheiden. Ein 3D-Drucker braucht nicht den Schutz eines Chemikalienlagers.

## Grundschutz für alle

- Die Punkte unter [Was jede Werkstatt tun sollte](best-practices/overview.md#was-jede-werkstatt-tun-sollte)
- Hängen Sie Reader dorthin, wo andere vorbeikommen. Das verhindert mehr Manipulation als jede Einstellung.
- Jemand geht? [Deaktivieren Sie das Konto](user-management/overview.md#benutzer-deaktivieren) noch am selben Tag. Das sperrt auch die Karte.
- Ein Reader fehlt? [Entfernen Sie seine Kopplung](attractap/pairing.md#kopplung-entfernen-erneut-koppeln), und ändern Sie Ihr WLAN-Passwort, falls er im WLAN war.
- Geben Sie Readern und smarten Steckdosen ein eigenes WLAN, wenn Ihr Router das kann. Dann verrät ein gestohlener Reader nicht das Passwort Ihres Büros.

## Gesicherte Reader

Das Sichern schützt einen Reader vor jemandem, der ihn öffnet und seine Software ändert. Für kleine Makerspaces ist das **zu viel**: Wer dafür die Zeit hat, kann auch das Schloss abschrauben. Es lohnt sich für kritische Bereiche, deren Reader niemand im Blick hat.

Der Preis ist hoch: Es lässt sich nie rückgängig machen, und ohne die Schlüssel gibt es keine Updates mehr. Wägen Sie zuerst beides ab: [Brauche ich das?](attractap/reader-security.md#brauche-ich-das)

## Welche Karten

| Karten                                                                  | Gut                                   | Schlecht                                                                          | Unser Rat                                                           |
| ----------------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **Kopiersichere Karten** ([Liste](attractap/rfid-cards.md#kartentypen)) | Niemand kopiert sie im Vorbeigehen    | Kosten etwas mehr als einfache Karten                                             | Für alle die richtige Wahl                                          |
| **[UID-only-Karten](attractap/rfid-cards.md#uid-only-karten-unsicher)** | Günstig, und viele haben schon welche | Jeder kann sie mit billigem Werkzeug kopieren und sich als jemand anders ausgeben | Nur wo eine Kopie nicht schadet. Nie für Türen zu wertvollen Dingen |

Die Einstellung für UID-only-Karten gilt für die ganze Installation. Braucht auch nur eine Tür Schutz, erlauben Sie sie gar nicht.

**Wo Karten registriert werden:** Wählen Sie ein oder zwei Reader, die immer jemand sieht, zum Beispiel am Empfang, und [erlauben Sie das Registrieren nur dort](attractap/rfid-cards.md#welche-reader-karten-registrieren-und-zurücksetzen-dürfen). Der Nachteil: Mit einer neuen Karte muss man einmal dorthin gehen.

## Von außen starten

Ohne Grenze kann man eine Maschine mit dem Handy von zu Hause aus starten. Beim 3D-Drucker ist das praktisch, bei einer Säge gefährlich. Die [Netzwerkbeschränkung](settings/security.md#netzwerkbeschränkung) erlaubt das Starten und Öffnen nur aus Ihrem eigenen Netzwerk.

- **Sie lohnt sich**, wenn eine Maschine nur anlaufen darf, während jemand daneben steht.
- **Der Nachteil:** Handys mit mobilen Daten gelten als außen, auch direkt neben der Maschine. Man braucht dann Ihr WLAN oder einen Reader.

## Passwörter

- Lassen Sie die [Passwortregeln](settings/security.md#passwortrichtlinie), wie sie sind. Sie verlangen lange Passwörter und lehnen bekannte aus Datenlecks ab.
- Zwingen Sie niemanden, das Passwort regelmäßig zu ändern. Man wählt dann schwächere oder schreibt sie auf.
- Die [Zwei-Faktor-Anmeldung](user-management/two-factor-auth.md) hilft mehr. Schreiben Sie sie für Admins vor. Für alle Mitglieder ist sie oft zu viel: Irgendjemand hat immer ein neues Handy und braucht Hilfe.

## Wer was sieht

| Einstellung                                                                                 | Offen                                        | Eingeschränkt                                       |
| ------------------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------- |
| [Maschinenliste](settings/overview.md#sichtbarkeit-der-maschinenliste)                      | Neue Mitglieder sehen, was es zu lernen gibt | Fremde erfahren nicht, was es zu stehlen gibt       |
| [Wer gerade eine Maschine benutzt](settings/overview.md#sichtbarkeit-der-ressourcennutzung) | Man kann sich absprechen und Plätze tauschen | Niemand kann verfolgen, wann eine Kollegin arbeitet |

Darf sich jeder registrieren, lassen Sie die Maschinenliste eingeschränkt. Fragen Sie im Unternehmen zur zweiten Einstellung den Betriebsrat oder die Datenschutzbeauftragten.

## Was keine Einstellung schützt

- **Eine Tür ist nur so stark wie ihr Schloss.** Ein guter Reader an einer schwachen Tür hilft wenig.
- **Menschen halten einander die Tür auf.** Sprechen Sie darüber; Technik löst das nicht.
- **Hinaus muss man immer kommen**, auch ohne Strom, Netzwerk oder Attraccess. Ihr Elektro- oder Schlüsseldienst kennt die Regeln für Fluchtwege.

## Siehe auch

- [Sicherheitseinstellungen](settings/security.md)
- [Zuverlässig betreiben](best-practices/operation.md)
