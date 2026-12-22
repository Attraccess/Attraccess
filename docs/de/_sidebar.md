- [Startseite](home.md)

- **Erste Schritte**
  - [Überblick](getting-started/overview.md)
  - [Systemanforderungen](getting-started/requirements.md)
  - [Schnellstart](getting-started/quick-start.md)

- **Installation**
  - [Docker Compose](installation/docker-compose.md)
  - [Portainer](installation/portainer.md)
  - [balena-Gerät einrichten](installation/balena-setup.md)
  - [balena-Gerät aktualisieren](installation/balena-update.md)
  - [Umgebungsvariablen](installation/environment-variables.md)
  - [Lizenzserver und Telemetrie](installation/license-server.md)
  - [SSL einrichten](installation/ssl-setup.md)
  - [Aktualisierung](installation/updating.md)
  - [Backup & Wiederherstellung](installation/backup-restore.md)

- **Ersteinrichtung**
  - [Einrichtungsassistent](setup/first-time-setup.md)
  - [E-Mail / SMTP](setup/smtp-email.md)
  - [E-Mail-Vorlagen](setup/email-templates.md)
  - [Erscheinungsbild](setup/branding.md)

- **Benutzerverwaltung**
  - [Überblick](user-management/overview.md)
  - [Benutzer anlegen](user-management/creating-users.md)
  - [Berechtigungen](user-management/permissions.md)
  - [SSO Überblick](user-management/sso-overview.md)
  - [OIDC einrichten](user-management/sso-oidc.md)
  - [SAML einrichten](user-management/sso-saml.md)
  - [Zwei-Faktor-Authentifizierung](user-management/two-factor-auth.md)

- **Ressourcen**
  - [Überblick](resources/overview.md)
  - [Ressourcen erstellen](resources/creating-resources.md)
  - [Detailseite](resources/resource-details.md)
  - [Gruppen](resources/resource-groups.md)
  - [Dokumentation](resources/documentation.md)
  - [Einweisungen](resources/introductions.md)
  - [Wartung](resources/maintenance.md)
  - [Nutzungsverfolgung](resources/usage-tracking.md)
  - [CSV-Export](resources/csv-export.md)

- **Flows & Automatisierung**
  - [Überblick](flows/overview.md)
  - [Flow-Editor](flows/flow-editor.md)
  - [Einfacher Modus](flows/simple-mode.md)
  - [Payloads, Variablen & Vorlagen](flows/payloads-variables-templates.md)
  - [Globale Flows](flows/global-flows.md)
  - [Knotentypen](flows/node-types.md)
  - [Geräteknoten](flows/device-nodes.md)
  - [Zähler](flows/energy-metering.md)

- **Formulare**
  - [Überblick](forms/overview.md)
  - [Formulare erstellen](forms/creating-forms.md)

- **Projekte**
  - [Überblick](projects/overview.md)
  - [Projekte erstellen](projects/creating-projects.md)
  - [Teamverwaltung](projects/team-management.md)

- **Attractap RFID-Leser**
  - [Überblick](attractap/overview.md)
  - [Leser benutzen](attractap/using-the-reader.md)
  - [Hardware](attractap/hardware.md)
  - [BLE Bridge](attractap/ble-bridge.md)
  - [Einrichtung](attractap/setup.md)
  - [Reader koppeln](attractap/pairing.md)
  - [RFID-Karten](attractap/rfid-cards.md)
  - [Firmware-Updates](attractap/firmware-updates.md)
  - [Reader-Sicherheit](attractap/reader-security.md)
  - [Reader-Anzeige](attractap/reader-ui.md)

- **Geräte**
  - [Alle Geräte](devices/overview.md)
  - [HTTP-Geräte](devices/http-devices.md)
  - [MQTT-Geräte](devices/mqtt-devices.md)
  - [Companion-PCs](devices/companion.md)
  - [MQTT](mqtt/overview.md)
  - [MQTT-Server einrichten](mqtt/server-setup.md)
  - [MQTT-Nachrichten-Explorer](mqtt/message-explorer.md)
  - [MQTT-Beispiele](mqtt/examples.md)
  - [SCADA-Feed (Sparkplug B)](mqtt/sparkplug-b.md)

- **Abrechnung**
  - [Überblick](billing/overview.md)
  - [Konfiguration](billing/configuration.md)
  - [Transaktionen](billing/transactions.md)

- **Plugins**
  - [Überblick](plugins/overview.md)
  - [Plugins installieren](plugins/installing-plugins.md)
  - [Plugins entwickeln](plugins/developing-plugins.md)
  - [Geräte aus Plugins](plugins/plugin-devices.md)
  - [Plugins auf SDK 2.0 umstellen](plugins/migrating-to-2.md)
  - [Bluetooth-Transport für Plugins](plugins/ble-transport.md)
  - [Plugin-Speicher](plugins/plugin-storage.md)
  - [Kartenauthentifizierung für Plugins](plugins/card-authentication.md)
  - [Plugin-Reader](plugins/plugin-readers.md)
  - **Reservierungen**
    - [Überblick](plugins/reservations/overview.md)
    - [Reservierungen nutzen](plugins/reservations/using-reservations.md)
    - [Reservierungen administrieren](plugins/reservations/administration.md)
    - [Reservierungs-API](plugins/reservations/api.md)
  - **WAGO**
    - [Überblick](plugins/wago/overview.md)
    - [Geführte WAGO-CC100-Inbetriebnahme](plugins/wago/cc100-commissioning.md)
    - [WAGO-CC100-Docker-Laufzeit](plugins/wago/cc100-runtime.md)
    - [WAGO-Produktivbetrieb und Kompatibilität](plugins/wago/production-support.md)
    - [WAGO-Wiederherstellungs-Runbooks](plugins/wago/recovery-runbooks.md)
    - [WAGO-Bedrohungsmodell und Pen-Test-Briefing](plugins/wago/threat-model.md)
    - [WAGO-Sicherheitsgrenze](plugins/wago/safety-boundary.md)
  - **Matter**
    - [Überblick](plugins/matter/overview.md)
    - [Matter: Architektur](plugins/matter/architecture.md)
    - [Matter: Verwaltungsseite](plugins/matter/admin-ui.md)
    - [Matter: Betriebsanleitung](plugins/matter/operator.md)
    - [Matter: Datenmodell und Verlauf](plugins/matter/data-model.md)
    - [Matter: Standard-Fähigkeitsprofile](plugins/matter/profiles.md)
    - [Matter: Türschlösser](plugins/matter/door-locks.md)
    - [Matter: Batterien und Alarme](plugins/matter/batteries.md)
    - [Matter: Geräte in Flows](plugins/matter/flow-node.md)
    - [Matter: Inbetriebnahme, Teilen und Entfernen](plugins/matter/commissioning.md)
    - [Matter: Backup und Wiederherstellung](plugins/matter/backup-restore.md)
    - [Matter: Berechtigungen](plugins/matter/permissions.md)
  - **RabbitMQ**
    - [Überblick](plugins/rabbitmq/overview.md)
  - **Shelly**
    - [Überblick](plugins/shelly/overview.md)
  - **Status Wall**
    - [Überblick](plugins/status-wall/overview.md)

- **Monitoring & Metriken**
  - [Überblick](monitoring/overview.md)
  - [Einrichtung](monitoring/setup.md)
  - [Prometheus & Grafana](monitoring/prometheus-grafana.md)
  - [Metriken-Referenz](monitoring/metrics-reference.md)

- **Systemeinstellungen**
  - [Überblick](settings/overview.md)
  - [Sicherheit](settings/security.md)
  - [Audit-Protokoll](settings/audit-log.md)
  - [Systemwarnungen](settings/system-alerts.md)

- **Für Entwickler**
  - [Überblick](developer/overview.md)
  - [Architektur](developer/architecture.md)
  - [Attractap-Firmware-Performance](developer/attractap-firmware-performance.md)
  - [Persistenz-Architektur](developer/persistence-architecture.md)
  - [Persistenz-Garantien](developer/persistence-guarantees.md)
  - [Datenbank-Backend hinzufügen](developer/adding-a-database-backend.md)
  - [API-Log-Ziele](developer/logging.md)
  - [API-Referenz](developer/api-reference.md)
  - [MCP-Server (KI-Clients)](developer/mcp.md)
  - [KI-Agenten (llms.txt & WebMCP)](developer/ai-agents.md)
  - [Mitwirken](developer/contributing.md)

- **Für Endbenutzer**
  - [Überblick](end-user/overview.md)
  - [Anmeldung](end-user/login.md)
  - [Mein Konto](end-user/account.md)
  - [Ressourcen nutzen](end-user/using-resources.md)
  - [Dashboard](end-user/dashboard.md)
  - [Mobile Nutzung (PWA)](end-user/mobile-pwa.md)

- **FAQ & Hilfe**
  - [Häufige Probleme](faq/common-issues.md)
  - [Glossar](faq/glossary.md)
