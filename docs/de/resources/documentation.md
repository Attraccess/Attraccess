# Dokumentation

<!-- llms-description: Wie Sie einer Ressource Dokumentation für die sichere Bedienung hinzufügen, inklusive Dokumentationstypen und Anzeige. -->

Jede Ressource in Attraccess kann mit einer Dokumentation versehen werden, um Benutzern die sichere und korrekte Bedienung zu erleichtern.

## Dokumentationstypen

Es gibt zwei Möglichkeiten, eine Dokumentation zu einer Ressource hinzuzufügen:

| Typ          | Beschreibung                                                                                                                                        |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Markdown** | Dokumentation direkt in Attraccess mit dem integrierten Markdown-Editor schreiben. Unterstützt Überschriften, Listen, Bilder und formatierten Text. |
| **URL**      | Link zu einer externen Dokumentationsquelle (z.B. Herstellerhandbuch, Wiki-Seite oder geteiltes Dokument).                                          |

## Dokumentation hinzufuegen

Sie benötigen die Berechtigung **Ressourcen verwalten**, um Dokumentationen hinzuzufügen oder zu bearbeiten.

1. Öffnen Sie die [Detailseite](resources/resource-details.md) der Ressource
2. Klicken Sie auf **Dokumentation** in der Aktionsleiste
3. Wählen Sie den Dokumentationstyp:

### Markdown-Dokumentation

1. Wählen Sie **Markdown** als Typ
2. Verwenden Sie den integrierten Editor, um Ihre Dokumentation zu schreiben
3. Klicken Sie auf **Speichern**

<!-- TODO: Screenshot des Markdown-Editors einfügen -->

> [!TIP]
> Der Markdown-Editor unterstützt gängige Formatierungen wie Überschriften, fetten Text, Listen, Links und Bilder. Sie können damit Bedienungsanleitungen, Sicherheitshinweise oder Wartungsanleitungen erstellen.

### URL-Dokumentation

1. Wählen Sie **URL** als Typ
2. Geben Sie die vollständige URL zur externen Dokumentation ein. Sie muss mit `http://` oder `https://` beginnen; interne Adressen wie `http://wiki/manual` funktionieren ebenfalls. Läuft Attraccess selbst über HTTPS, verwenden Sie eine `https://`-Adresse: Browser zeigen `http://`-Seiten innerhalb einer HTTPS-Seite nicht an
3. Klicken Sie auf **Speichern**

<!-- TODO: Screenshot des URL-Dokumentationsformulars einfügen -->

> [!NOTE]
> Bei URL-Dokumentation werden Benutzer auf den externen Link weitergeleitet, wenn sie die Dokumentation der Ressource aufrufen. Stellen Sie sicher, dass die URL für alle Benutzer zugänglich ist, die sie benötigen.

## Dokumentation anzeigen

Jeder Benutzer kann die Dokumentation einer Ressource einsehen, indem er die [Detailseite](resources/resource-details.md) öffnet und in der Aktionsleiste auf **Dokumentation** klickt.

### An einem Attractap-Touch-Leser

Touch-Leser mit Firmware 2.22.0 oder neuer bieten die Dokumentation in den Details einer Ressource an, siehe [Die Anleitung lesen](attractap/using-the-reader.md#die-anleitung-lesen). Damit ein Markdown-Text auf dem kleinen Bildschirm gut lesbar ist:

- **Überschriften** werden zu Kapiteln. Beginnen Sie mit den Sicherheitshinweisen.
- **Bilder** (JPEG, PNG, WebP) lädt und verkleinert Ihr Server, je Bild bis 8 MB und 40 Megapixel. Er lädt sie nur von öffentlichen Internetadressen; ein Bild aus Ihrem internen Netz, ein SVG oder eine Animation erscheint als Beschreibung. Schreiben Sie deshalb immer eine.
- **Tabellen** mit bis zu vier Spalten bleiben Tabellen, breitere werden zeilenweise gezeigt.
- Etwa **60 KB** Text werden gezeigt. Den Rest bietet der Leser auf dem Handy an.
- **URL**-Dokumentation wird als QR-Code angeboten; Webseiten und PDFs zeigt der Leser nicht.

Die QR-Codes brauchen die **Anwendungs-URL** aus den [Einstellungen](settings/overview.md).

## Siehe auch

- [Detailseite](resources/resource-details.md)
- [Ressourcen erstellen](resources/creating-resources.md)
- [Einweisungen](resources/introductions.md)
