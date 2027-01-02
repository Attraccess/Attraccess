#pragma once

// Flat, fixed-capacity record of one reader UI slot contribution (schema v1).
// Parsed once on the task that dispatches inbound messages and then cached, so nothing refers back to the
// inbound JSON document. The LVGL builder (ui_builder.cpp) turns it into objects under lv_lock().
// Hardware-free: host tests in tests/ui-schema parse the shared fixtures with it.

#include <ArduinoJson.h>

#include <stddef.h>
#include <stdint.h>

#include "ui_schema.hpp"

namespace ui
{
    // Calendar, Timeline and Canvas exist on plugin screens only (ui_screen_record.hpp).
    enum class NodeType : uint8_t { Col, Row, Text, Badge, Icon, Button, Progress, Countdown, Spacer, Calendar, Timeline, Canvas };
    enum class Tone : uint8_t { None, Primary, Success, Warning, Danger };
    enum class TextStyle : uint8_t { Body, Title, Small, Large, Display }; // Large and Display: screens only
    enum class Icon : uint8_t { Ok, Warning, Bell, Lock, Clock };
    enum class ButtonVariant : uint8_t { Primary, Secondary, Danger, Auto };
    enum class ButtonIcon : uint8_t { None, Previous, Next, Calendar };
    enum class SlotId : uint8_t { ListRowStatus, DetailsHeader, DetailsBody, DetailsSession, DetailsActions, DetailsStatus, DetailsCard, Count, Unknown = 0xFF };

    enum class Verdict : uint8_t
    {
        Accept,
        InvalidShape,
        UnknownSlot,
        UnknownComponent,
        BadEnum,
        TooManyNodes,
        TooDeep,
        SlotBudget,
        PayloadTooLarge,
        TextTooLong,
        BadId,
        CoreStringSpoof,
        DangerLock,
        ButtonInSlot,
        TooManyChoices,
    };

    constexpr uint8_t NO_PARENT = 0xFF;
    // All strings of a record live here; the payload cap (3072 B) bounds the sum of text bytes.
    constexpr size_t POOL_BYTES = 3072;
    constexpr size_t MAX_OWNER_CHARS = 64;

    // What only buttons have; a tap sends `id` and `value`.
    struct ButtonSpec
    {
        uint16_t idOffset;
        uint16_t captionOffset;
        uint16_t captionLen; // 0 = no caption
        uint16_t width;      // 0 = share the row by `grow`
        int32_t value;
        ButtonVariant variant;
        ButtonIcon icon;
        uint8_t grow;
        bool hasValue;
        bool chevron;
        bool selected;
        bool current;
        bool disabled;
    };

    struct Node
    {
        NodeType type;
        uint8_t parent;
        Tone tone;
        TextStyle style;
        Icon icon;
        bool fill;
        bool center; // text alignment (screens)
        bool large;  // icon as a result symbol (screens)
        uint8_t gap;
        uint8_t pad;
        uint8_t height; // spacer
        uint8_t value;  // progress 0..100
        uint16_t textOffset;
        uint16_t textLen;
        int64_t toMs; // countdown target, epoch ms on the server clock
        ButtonSpec button;
    };

    struct SlotRecord
    {
        bool removal;
        SlotId slot;
        uint8_t nodeCount;
        uint16_t poolUsed;
        uint32_t resourceId;
        uint32_t revision;
        uint32_t ownerHash; // FNV-1a of the owning plugin: two plugins may use the same key
        char owner[MAX_OWNER_CHARS + 1]; // sent back with a tap on a button of the actions slot
        char key[MAX_ID_CHARS + 1];
        int64_t serverNowMs;
        int64_t expiresAtMs; // 0 = none
        uint32_t receivedAtMillis;
        uint32_t stamp; // set by SlotCache::apply, unique per applied update
        Node nodes[MAX_NODES];
        char pool[POOL_BYTES];

        const char *text(const Node &node) const { return pool + node.textOffset; }
        const char *buttonId(const Node &node) const { return pool + node.button.idOffset; }
        const char *caption(const Node &node) const { return pool + node.button.captionOffset; }
    };

    const char *verdictName(Verdict v);
    SlotId slotFromName(const char *name);
    int slotNodeBudget(SlotId slot);

    // Validates a UI_SLOT_UPDATE payload against the schema and flattens it into `out`.
    // `payloadBytes` is the serialized size of the payload (the 3072 B limit applies to it).
    Verdict parseSlotUpdate(JsonObjectConst payload, size_t payloadBytes, SlotRecord &out);

    // True when text matches a string only the host may show (core status).
    bool isCoreStatusString(const char *text);
}
