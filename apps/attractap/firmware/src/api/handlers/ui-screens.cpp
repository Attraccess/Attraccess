// Plugin screens and taps on plugin buttons (ATT-1572): UI_SCREEN_OPEN, UI_SCREEN_CLOSE, UI_ACTION, UI_SCREEN_DISMISSED.
// FEATURE: api-ui-screens

#include "../api.hpp"
#include "../../display/ui/ui_json.hpp"

#include <cstring>

#ifdef HAS_LVGL_DISPLAY
#include "../../display/ui/ui_record_parse.hpp"
#include "../../display/ui/ui_step_parse.hpp"
#include "../../display/ui/ui_text.hpp"

namespace
{
    constexpr int NOTICE_MAX_CHARS = ui::MAX_SCREEN_TEXT_CHARS;

    void readNotice(JsonVariantConst notice, ApiUiState::UiScreenClose &close)
    {
        const char *text = ui::cstr(ui::field(notice, "text"), nullptr);
        char buf[NOTICE_MAX_CHARS * 4 + 1];
        if (!text || strlen(text) >= sizeof buf) return;
        const int chars = ui::sanitizeLatin1(text, buf, sizeof buf);
        if (chars <= 0) return;
        close.notice = buf;
        close.noticeChars = chars;
        ui::Verdict ignored;
        ui::parse::toneOf(ui::field(notice, "tone"), close.tone, ignored); // an unknown tone is none
    }
}
#endif

// Every UI_ type without a handler of its own ends here: acked already, and ignored unless this reader knows it.
void API::onUiScreenEvent(const char *type, JsonObjectConst payload)
{
#ifdef HAS_LVGL_DISPLAY
    if (strcmp(type, "UI_SCREEN_OPEN") == 0)
    {
        // A screen answers a tap of the person signed in now; one for an earlier login must never show.
        CardSessionIdBuf cardSession;
        if (!copyCardSessionId(cardSession) || strcmp(ui::cstr(ui::field(payload, "cardSessionId")), cardSession) != 0)
        {
            logger.info("Ignoring a plugin screen of another card session");
            return;
        }
        ui::ScreenRecord *record = uiScreenOpenCallback ? ui::allocScreenRecord() : nullptr;
        if (!record)
        {
            logger.error("No memory for a plugin screen");
            return;
        }
        const ui::Verdict verdict = ui::parseScreenOpen(payload, measureJson(payload), *record);
        if (verdict != ui::Verdict::Accept)
            logger.error((std::string("Plugin screen cannot be drawn: ") + ui::verdictName(verdict)).c_str());
        if (record->screenId[0] == '\0')
        {
            ui::freeScreenRecord(record);
            return;
        }
        uiScreenOpenCallback(record); // an unrenderable one too: the server has to hear about it
        return;
    }
    if (strcmp(type, "UI_SCREEN_CLOSE") == 0)
    {
        UiScreenClose close;
        JsonVariantConst id = ui::field(payload, "screenId");
        close.hasScreen = !id.isNull();
        close.screenId = ui::cstr(id);
        close.failed = strcmp(ui::cstr(ui::field(payload, "reason")), "error") == 0;
        readNotice(ui::field(payload, "notice"), close);
        if (uiScreenCloseCallback) uiScreenCloseCallback(close);
        return;
    }
#else
    (void)payload; // readers without a screen show nothing
#endif
    logger.debug("Ignoring unsupported UI event");
}

#ifdef HAS_LVGL_DISPLAY
bool API::sendUiAction(const ui::PluginTap &tap)
{
    CardSessionIdBuf cardSession;
    if (!copyCardSessionId(cardSession)) return false;
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["cardSessionId"] = cardSession;
    payload["seq"] = tap.seq;
    payload["actionId"] = tap.actionId;
    if (tap.hasValue) payload["value"] = tap.value;
    if (!tap.screenId.empty())
    {
        payload["screenId"] = tap.screenId;
        payload["revision"] = tap.revision;
    }
    else
    {
        JsonObject slot = payload["slot"].to<JsonObject>();
        slot["resourceId"] = tap.resourceId;
        slot["slot"] = ui::SLOT_DETAILS_ACTIONS;
        slot["owner"] = tap.owner;
        slot["key"] = tap.key;
        slot["revision"] = tap.revision;
    }
    return this->sendMessage("UI_ACTION", payload);
}

void API::sendUiScreenDismissed(const char *screenId, const char *reason)
{
    JsonDocument doc;
    JsonObject payload = doc.to<JsonObject>();
    payload["screenId"] = screenId;
    payload["reason"] = reason;
    this->sendMessage("UI_SCREEN_DISMISSED", payload);
}
#endif
