#pragma once

#include "messages.catalog.billing.hpp"

// Host texts around plugin screens and plugin buttons (ATT-1572). They follow the billing texts in the Message
// enum, in this order, and close it. The screens themselves are written by the plugin.
namespace FirmwareI18n {
inline constexpr Entry pluginScreensCatalog[] = {
    // The server or the plugin could not handle a tap.
    {Message::PluginActionFailed, "Das hat nicht geklappt", "That did not work"},
    // No answer to a tap within a few seconds.
    {Message::PluginNoAnswer, "Keine Antwort", "No answer"},
    {Message::PluginNoAnswerHint, "Bitte Verbindung prüfen und erneut versuchen.", "Please check your connection and try again."},
    // The page does not fit into the reader's memory or is newer than its firmware.
    {Message::PluginScreenUnavailable, "Seite nicht darstellbar", "Page cannot be shown"},
    {Message::PluginScreenUnavailableHint, "Bitte erneut versuchen oder die Web-App nutzen.", "Please try again or use the web app."},
    // Titles above a longer notice of a plugin.
    {Message::PluginNoticeDone, "Erledigt", "Done"},
    {Message::PluginNotice, "Hinweis", "Please note"},
};
static_assert(sizeof(catalog) / sizeof(Entry) + sizeof(cardRelayCatalog) / sizeof(Entry) +
                      sizeof(networkStatusCatalog) / sizeof(Entry) + sizeof(sessionUsersCatalog) / sizeof(Entry) +
                      sizeof(btSetupCatalog) / sizeof(Entry) + sizeof(sessionDurationCatalog) / sizeof(Entry) +
                      sizeof(formImagesCatalog) / sizeof(Entry) + sizeof(secureConversionCatalog) / sizeof(Entry) +
                      sizeof(maintenanceCatalog) / sizeof(Entry) + sizeof(projectSwitchCatalog) / sizeof(Entry) +
                      sizeof(manageCatalog) / sizeof(Entry) + sizeof(introductionsCatalog) / sizeof(Entry) +
                      sizeof(billingCatalog) / sizeof(Entry) + sizeof(pluginScreensCatalog) / sizeof(Entry) ==
                  static_cast<size_t>(Message::Count),
              "every firmware message needs a catalog entry, in enum order");
} // namespace FirmwareI18n
