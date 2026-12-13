#pragma once

#include "messages.catalog.introductions.hpp"

// Host texts around plugin screens and plugin buttons (ATT-1572). They follow the introduction texts in the Message
// enum, in this order. The screens themselves are written by the plugin.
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
} // namespace FirmwareI18n
