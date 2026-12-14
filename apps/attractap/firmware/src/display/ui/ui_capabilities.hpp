#pragma once

// `capabilities.ui` of READER_FIRMWARE_INFO per variant. Touch readers render the schema; Lite readers
// (LED ring, no screen) report no display, no components and no slots.

#include <ArduinoJson.h>
#include <stdio.h>
#include <string.h>

#include "ui_schema.hpp"
#include "ui_screen_schema.hpp"

namespace ui
{
    struct VariantTraits
    {
        bool hasDisplay;
        bool touch;
        bool hasLeds;
        bool hasBeeper;
        // Lite: second short tap by the same user confirms a plugin step.
        bool cardConfirm;
        int displayWidth;
        int displayHeight;
        // false on the BLE bridge (no card reader). Sent as `capabilities.nfc`; older firmware omits it (= true).
        bool hasNfc = true;
    };

    // Rendered as text, then spliced in as raw JSON: ArduinoJson's per-field template code cost ~2.5 KB of flash.
    // `scratch` must outlive the serialization of `caps`; 960 B covers the Touch payload.
    constexpr size_t CAPABILITIES_UI_SCRATCH = 960;

    inline void fillCapabilitiesUi(JsonObject caps, const VariantTraits &v, char *scratch, size_t n)
    {
        char display[64] = "null";
        char slots[224] = "";
        char screens[64] = "";
        const char *components = "";
        const char *steps = v.cardConfirm ? "\"card-confirm\"" : "";
        if (v.hasDisplay)
        {
            snprintf(display, sizeof display, "{\"w\":%d,\"h\":%d,\"touch\":%s}", v.displayWidth, v.displayHeight,
                     v.touch ? "true" : "false");
            // Plugin screens and buttons (ATT-1572) need a touch display.
            snprintf(slots, sizeof slots, "\"%s\",\"%s\",\"%s\",\"%s\"%s%s%s", SLOT_LIST_ROW_STATUS, SLOT_DETAILS_HEADER,
                     SLOT_DETAILS_BODY, SLOT_DETAILS_SESSION, v.touch ? ",\"" : "", v.touch ? SLOT_DETAILS_ACTIONS : "",
                     v.touch ? "\"" : "");
            if (v.touch)
            {
                const size_t used = strlen(slots);
                snprintf(slots + used, sizeof slots - used, ",\"%s\",\"%s\"", SLOT_DETAILS_STATUS, SLOT_DETAILS_CARD);
                // `details` tells a plugin that this reader and its server take the status and card texts: an older
                // server drops the key.
                snprintf(screens, sizeof screens, ",\"screens\":{\"version\":%d},\"details\":{\"version\":%d}", SCREEN_VERSION,
                         DETAILS_TEXTS_VERSION);
            }
            components = "\"col\",\"row\",\"text\",\"badge\",\"icon\",\"button\",\"progress\",\"countdown\",\"spacer\"";
            steps = "\"confirm\",\"choose\",\"info\"";
        }
        const unsigned payload = v.hasDisplay ? static_cast<unsigned>(MAX_PAYLOAD_BYTES) : 0;
        snprintf(scratch, n,
                 "{\"schemaVersion\":%d,\"components\":[%s],\"slots\":[%s],\"steps\":[%s],"
                 "\"maxPayloadBytes\":%u,\"maxNodes\":%d,\"maxDepth\":%d,\"maxLiveNodes\":%d,\"display\":%s,"
                 "\"input\":{\"touch\":%s,\"buttons\":0,\"cardHold\":%s},"
                 "\"feedback\":{\"leds\":%s,\"beeper\":%s},\"charset\":\"latin1\",\"images\":false%s}",
                 SCHEMA_VERSION, components, slots, steps, payload, v.hasDisplay ? MAX_NODES : 0,
                 v.hasDisplay ? MAX_DEPTH : 0, v.hasDisplay ? MAX_LIVE_NODES : 0, display,
                 v.hasDisplay && v.touch ? "true" : "false", v.hasNfc ? "true" : "false", v.hasLeds ? "true" : "false",
                 v.hasBeeper ? "true" : "false", screens);
        caps["ui"] = serialized(scratch);
    }

    struct FirmwareIdentity
    {
        const char *name;
        const char *variant;
        const char *version;
        const char *resetReason;
        uint32_t uptimeMs;
        // ATT-1207. The server never trusts these (the reader is not attested): `profile` and `release` gate the
        // "secured" decision together with the eFuse report.
        // "plain" | "secure" | "secure-lab"
        const char *profile = "plain";
        // Release build without test hooks.
        bool release = false;
        // The app's secure_version (esp_app_desc); negative = not reported (plain builds).
        int64_t secureVersion = -1;
    };

    // The whole READER_FIRMWARE_INFO event; `scratch` (CAPABILITIES_UI_SCRATCH) must outlive its serialization.
    inline void buildFirmwareInfo(JsonDocument &event, const FirmwareIdentity &id, const VariantTraits &v,
                                  char *scratch, size_t n)
    {
        event["event"] = "EVENT";
        JsonObject data = event["data"].to<JsonObject>();
        data["type"] = "READER_FIRMWARE_INFO";
        JsonObject p = data["payload"].to<JsonObject>();
        p["name"] = id.name;
        p["variant"] = id.variant;
        p["version"] = id.version;
        p["profile"] = id.profile;
        p["release"] = id.release;
        if (id.secureVersion >= 0)
        {
            p["secureVersion"] = id.secureVersion;
        }
        JsonObject caps = p["capabilities"].to<JsonObject>();
        caps["resourceSelection"] = v.hasDisplay;
        caps["cardEnrollment"] = v.hasDisplay;
        caps["hasLeds"] = v.hasLeds;
        caps["nfc"] = v.hasNfc;
        fillCapabilitiesUi(caps, v, scratch, n);
        // Uptime lets the server tell this boot from a mere re-authentication (crash-loop protection).
        p["uptimeMs"] = id.uptimeMs;
        p["resetReason"] = id.resetReason;
    }
}
