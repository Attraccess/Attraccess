#pragma once

#include "messages.catalog.session-failure.hpp"

// Texts of the full-screen error that says why the reader does not connect (ATT-2064): per cause a title and what to
// do next. They follow the session failure texts in the Message enum, in this order, and close it. A title must fit
// one line of 20 px; a hint eight lines of 16 px beside the QR code, each sentence on a line of its own
// (the display tests check both languages).
namespace FirmwareI18n {
inline constexpr Entry connectionHelpCatalog[] = {
    {Message::HelpNetworkTitle, "Kein Netzwerk", "No network"},
    // {0}: the name of the Wi-Fi.
    {Message::HelpNetworkWifi, "Der Attractap kommt nicht in das WLAN \"{0}\".\nPrüfen Sie Passwort und Empfang oder das Netzwerkkabel.", "The Attractap cannot join the Wi-Fi \"{0}\".\nCheck the password and the signal, or the network cable."},
    {Message::HelpNetworkNoWifi, "Es ist kein WLAN eingerichtet und kein Netzwerkkabel verbunden.\nWählen Sie ein WLAN in den Einstellungen.", "No Wi-Fi is set up and no network cable is connected.\nChoose a Wi-Fi in Settings."},
    {Message::HelpAddressTitle, "Serveradresse falsch?", "Wrong server address?"},
    {Message::HelpAddress, "Unter dieser Adresse antwortet kein Attraccess.\nKorrigieren Sie die Adresse in den Einstellungen.", "Attraccess does not answer at this address.\nCorrect the address in Settings."},
    {Message::HelpUnreachableTitle, "Server antwortet nicht", "Server does not answer"},
    {Message::HelpUnreachable, "Läuft der Server?\nIst er aus diesem Netzwerk erreichbar?\nBlockiert eine Firewall die Verbindung?", "Is the server running?\nCan it be reached from this network?\nDoes a firewall block the connection?"},
    {Message::HelpProxyTitle, "Proxy-Einstellung fehlt", "Proxy setting missing"},
    {Message::HelpProxy, "Attraccess antwortet, aber der Proxy davor leitet keine WebSockets weiter.\nSchalten Sie das im Proxy ein (z. B. nginx).", "Attraccess answers, but the proxy in front of it does not forward WebSockets.\nTurn this on in the proxy, for example in nginx."},
    {Message::HelpServerDownTitle, "Attraccess läuft nicht", "Attraccess is not running"},
    {Message::HelpServerDown, "Der Proxy antwortet, Attraccess dahinter nicht.\nStarten Sie Attraccess oder warten Sie, bis es gestartet ist.", "The proxy answers, but Attraccess behind it does not.\nStart Attraccess, or wait until it has started."},
    {Message::HelpSslTitle, "SSL-Einstellung passt nicht", "Wrong SSL setting"},
    {Message::HelpSsl, "Der Schalter \"SSL verwenden\" passt nicht zum Server.\nÄndern Sie ihn in den Einstellungen.", "The \"Use SSL\" switch does not match the server.\nChange it in Settings."},
    {Message::HelpCertificateTitle, "Zertifikat nicht vertrauenswürdig", "Certificate not trusted"},
    {Message::HelpCertificate, "Der Attractap vertraut dem Zertifikat nicht: selbst signiert, unvollständig, falscher Name oder unbekannte Stelle.\nPrüfen Sie das Zertifikat am Server.", "The Attractap does not trust the certificate: self-signed, incomplete, wrong name or unknown authority.\nCheck the certificate on the server."},
    {Message::HelpUntrustedTitle, "Anderer Server", "Different server"},
    {Message::HelpUntrusted, "Dieser Attractap ist mit einem anderen Attraccess gekoppelt.\nPrüfen Sie die Adresse.\nSind Sie umgezogen? Scannen Sie den Code.", "This Attractap is paired with another Attraccess.\nCheck the address.\nHave you moved? Scan the code."},
    {Message::HelpSessionTitle, "Sichere Verbindung scheitert", "Secure connection fails"},
    {Message::HelpSession, "Der Server antwortet, lässt den Attractap aber nicht herein.\nPrüfen Sie den Proxy: Oft entfernt er einen nötigen Header.", "The server answers but does not let the Attractap in.\nCheck the proxy: it often removes a header that is needed."},
    {Message::HelpModuleTitle, "Kartenleser-Modul fehlt", "Card reader module not found"},
    {Message::HelpModule, "Das Modul für die Karten antwortet nicht.\nTrennen Sie den Attractap kurz vom Strom.\nHilft das nicht, prüfen Sie das Kabel zum Modul.", "The module that reads cards does not answer.\nUnplug the Attractap for a moment.\nIf that does not help, check the cable to the module."},
    {Message::HelpTrying, "Wird versucht ...", "Trying ..."},
    {Message::HelpOverBluetooth, "Hilfe per Bluetooth", "Help over Bluetooth"},
    // {0}: the time left (mm:ss), {1}: the name to pick in the browser, on a line of its own.
    {Message::HelpBluetoothOpen, "In Attraccess \"Verbindungshilfe\" öffnen · {0}\n{1}", "Open \"Connection help\" in Attraccess · {0}\n{1}"},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) +
                      sizeof(manageCatalog) / sizeof(Entry) + sizeof(introductionsCatalog) / sizeof(Entry) +
                      sizeof(billingCatalog) / sizeof(Entry) + sizeof(pluginScreensCatalog) / sizeof(Entry) +
                      sizeof(sessionsCatalog) / sizeof(Entry) + sizeof(resourcePageCatalog) / sizeof(Entry) +
                      sizeof(sessionFailureCatalog) / sizeof(Entry) +
                  sizeof(connectionHelpCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n
