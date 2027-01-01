#include "ui_screen_record.hpp"
#include "ui_canvas_parse.hpp"
#include "ui_json.hpp"
#include "ui_record_parse.hpp"
#include "ui_step_parse.hpp"

#include <new>
#include <string.h>

#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#endif

namespace ui
{
    namespace
    {
        constexpr int MAX_BUTTON_WIDTH = 440; // the content width of the screen
        constexpr int DEFAULT_GAP = 8;

        bool intIn(JsonVariantConst v, int minV, int maxV, int &out, Verdict &err)
        {
            if (!v.is<int>() || v.as<int>() < minV || v.as<int>() > maxV) { err = Verdict::InvalidShape; return false; }
            out = v.as<int>();
            return true;
        }

        // A label inside a calendar or timeline; returns false with `err` set.
        bool takeLabel(SlotRecord &rec, JsonVariantConst v, int maxChars, uint16_t &offset, Verdict &err)
        {
            uint16_t len = 0;
            return parse::takeString(rec, v, {maxChars, true, false}, offset, len, err);
        }

        // Copies `v` when every character is one of `allowed`.
        bool takeCodes(SlotRecord &rec, JsonVariantConst v, const char *allowed, size_t minLen, size_t maxLen,
                       uint16_t &offset, uint16_t &len, Verdict &err)
        {
            const char *s = v.is<const char *>() ? v.as<const char *>() : nullptr;
            const size_t n = s ? strlen(s) : 0;
            err = Verdict::InvalidShape;
            if (n < minLen || n > maxLen) return false;
            if (strspn(s, allowed) != n) { err = Verdict::BadEnum; return false; }
            if (n + 1 > POOL_BYTES - rec.poolUsed) { err = Verdict::PayloadTooLarge; return false; }
            memcpy(rec.pool + rec.poolUsed, s, n + 1);
            offset = rec.poolUsed;
            len = static_cast<uint16_t>(n);
            rec.poolUsed = static_cast<uint16_t>(rec.poolUsed + n + 1);
            return true;
        }

        // Takes the component's id into the button part of the node: a tap on it is sent like a button's.
        bool takeId(SlotRecord &rec, JsonObjectConst o, Node &node, Verdict &err)
        {
            const char *id = cstr(field(o, "id"), nullptr);
            if (!parse::idValid(id, MAX_ID_CHARS)) { err = Verdict::BadId; return false; }
            uint16_t len = 0;
            return parse::takeString(rec, field(o, "id"), {MAX_ID_CHARS, false, false}, node.button.idOffset, len, err);
        }

        Verdict fillCalendar(ScreenRecord &screen, JsonObjectConst o, Node &node)
        {
            SlotRecord &rec = screen.tree;
            Verdict err = Verdict::InvalidShape;
            if (screen.hasCalendar) return Verdict::TooManyNodes;
            CalendarSpec &c = screen.calendar;
            node.type = NodeType::Calendar;
            if (!takeId(rec, o, node, err)) return err;
            int lead = 0, today = 0, selected = 0;
            uint16_t days = 0;
            if (!intIn(field(o, "lead"), 0, DAYS_PER_WEEK - 1, lead, err)) return err;
            if (!takeCodes(rec, field(o, "days"), "-ms", 28, 31, c.marks, days, err)) return err;
            if (!field(o, "today").isNull() && !intIn(field(o, "today"), 1, days, today, err)) return err;
            if (!field(o, "selected").isNull() && !intIn(field(o, "selected"), 1, days, selected, err)) return err;
            JsonArrayConst weekdays = field(o, "weekdays").as<JsonArrayConst>();
            if (weekdays.size() != DAYS_PER_WEEK) return Verdict::InvalidShape;
            int i = 0;
            for (JsonVariantConst day : weekdays)
                if (!takeLabel(rec, day, MAX_WEEKDAY_CHARS, c.weekdays[i++], err)) return err;
            JsonVariantConst legend = field(o, "legend");
            if (!takeLabel(rec, field(legend, "mostly"), MAX_SCREEN_BUTTON_CHARS, c.legendMostly, err) ||
                !takeLabel(rec, field(legend, "some"), MAX_SCREEN_BUTTON_CHARS, c.legendSome, err) ||
                !takeLabel(rec, field(legend, "today"), MAX_SCREEN_BUTTON_CHARS, c.legendToday, err) ||
                !takeLabel(rec, field(legend, "unavailable"), MAX_SCREEN_BUTTON_CHARS, c.legendUnavailable, err))
                return err;
            c.node = rec.nodeCount;
            c.lead = static_cast<uint8_t>(lead);
            c.dayCount = static_cast<uint8_t>(days);
            c.today = static_cast<uint8_t>(today);
            c.selected = static_cast<uint8_t>(selected);
            screen.hasCalendar = true;
            return Verdict::Accept;
        }

        bool takeRange(JsonVariantConst v, int span, TimelineRange &out, Verdict &err)
        {
            out = {};
            if (v.isNull()) return true;
            JsonArrayConst a = v.as<JsonArrayConst>();
            err = Verdict::InvalidShape;
            int from = 0, to = 0;
            if (a.size() != 2 || !intIn(a[0], 0, span, from, err) || !intIn(a[1], 0, span, to, err)) return false;
            if (to < from) return false;
            out = {true, static_cast<uint16_t>(from), static_cast<uint16_t>(to)};
            return true;
        }

        bool legendKind(const char *lk, TimelineLegend &out)
        {
            if (!lk) return false;
            if (!strcmp(lk, "free")) out = TimelineLegend::Free;
            else if (!strcmp(lk, "reserved")) out = TimelineLegend::Reserved;
            else if (!strcmp(lk, "maintenance")) out = TimelineLegend::Maintenance;
            else if (!strcmp(lk, "own")) out = TimelineLegend::Own;
            else if (!strcmp(lk, "selected")) out = TimelineLegend::Selected;
            else if (!strcmp(lk, "previous")) out = TimelineLegend::Previous;
            else return false;
            return true;
        }

        // A newer server may know more ways to slide: those are taps only here, as without `drag`.
        TimelineDrag dragMode(const char *dm)
        {
            if (!dm) return TimelineDrag::None;
            if (!strcmp(dm, "move")) return TimelineDrag::Move;
            if (!strcmp(dm, "end")) return TimelineDrag::End;
            return TimelineDrag::None;
        }

        Verdict fillTimeline(ScreenRecord &screen, JsonObjectConst o, Node &node)
        {
            SlotRecord &rec = screen.tree;
            Verdict err = Verdict::InvalidShape;
            if (screen.hasTimeline) return Verdict::TooManyNodes;
            TimelineSpec &t = screen.timeline;
            node.type = NodeType::Timeline;
            if (!takeId(rec, o, node, err)) return err;
            int span = 0;
            if (!intIn(field(o, "spanMinutes"), 1, MAX_TIMELINE_MINUTES, span, err)) return err;
            if (!takeCodes(rec, field(o, "cells"), "frmxo", 1, MAX_TIMELINE_CELLS, t.cells, t.cellCount, err)) return err;
            if (!takeRange(field(o, "selected"), span, t.selected, err) ||
                !takeRange(field(o, "previous"), span, t.previous, err))
                return err;
            t.drag = dragMode(cstr(field(o, "drag"), nullptr));
            JsonArrayConst ticks = field(o, "ticks").as<JsonArrayConst>();
            JsonArrayConst legend = field(o, "legend").as<JsonArrayConst>();
            if (ticks.size() > static_cast<size_t>(MAX_TIMELINE_TICKS) ||
                legend.size() > static_cast<size_t>(MAX_TIMELINE_LEGEND))
                return Verdict::InvalidShape;
            for (JsonVariantConst tick : ticks)
            {
                int at = 0;
                TimelineSpec::Tick &out = t.ticks[t.tickCount];
                if (!intIn(field(tick, "at"), 0, span, at, err) ||
                    !takeLabel(rec, field(tick, "label"), MAX_TICK_CHARS, out.label, err))
                    return err;
                out.at = static_cast<uint16_t>(at);
                t.tickCount++;
            }
            for (JsonVariantConst entry : legend)
            {
                TimelineSpec::Legend &out = t.legend[t.legendCount];
                if (!legendKind(cstr(field(entry, "kind"), nullptr), out.kind)) return Verdict::BadEnum;
                if (!takeLabel(rec, field(entry, "label"), MAX_SCREEN_BUTTON_CHARS, out.label, err)) return err;
                t.legendCount++;
            }
            t.node = rec.nodeCount;
            t.spanMinutes = static_cast<uint16_t>(span);
            screen.hasTimeline = true;
            return Verdict::Accept;
        }

        // `large` and `display` on top of the slot styles.
        bool screenStyle(const char *ss, TextStyle &out)
        {
            if (!strcmp(ss, "body")) out = TextStyle::Body;
            else if (!strcmp(ss, "title")) out = TextStyle::Title;
            else if (!strcmp(ss, "small")) out = TextStyle::Small;
            else if (!strcmp(ss, "large")) out = TextStyle::Large;
            else if (!strcmp(ss, "display")) out = TextStyle::Display;
            else return false;
            return true;
        }

        Verdict fillText(SlotRecord &rec, JsonObjectConst o, Node &node)
        {
            Verdict err = Verdict::InvalidShape;
            if (!field(o, "style").isNull() && !screenStyle(cstr(field(o, "style")), node.style)) return Verdict::BadEnum;
            const char *align = cstr(field(o, "align"), nullptr);
            if (!field(o, "align").isNull() && (!align || (strcmp(align, "left") && strcmp(align, "center"))))
                return Verdict::BadEnum;
            node.type = NodeType::Text;
            node.center = align && !strcmp(align, "center");
            if (!parse::takeBool(field(o, "fill"), node.fill, err)) return err;
            return parse::takeString(rec, field(o, "text"), {MAX_SCREEN_TEXT_CHARS, false, false}, node.textOffset,
                                     node.textLen, err) ? Verdict::Accept : err;
        }

        Verdict fillScreenNode(void *context, SlotRecord &rec, JsonObjectConst o, Node &node)
        {
            ScreenRecord &screen = *static_cast<ScreenRecord *>(context);
            Verdict err = Verdict::InvalidShape;
            const char *t = cstr(field(o, "t"));
            const bool text = !strcmp(t, "text"), badge = !strcmp(t, "badge"), button = !strcmp(t, "button");
            const bool calendar = !strcmp(t, "calendar"), timeline = !strcmp(t, "timeline");
            const bool canvas = !strcmp(t, "canvas");
            if (!text && !badge && !button && !calendar && !timeline && !canvas)
            {
                const Verdict v = parse::fillSlotNode(rec, false, o, node);
                if (v != Verdict::Accept) return v;
                if (node.type == NodeType::Icon && !parse::takeBool(field(o, "large"), node.large, err)) return err;
                if (node.type == NodeType::Spacer && !parse::takeBool(field(o, "fill"), node.fill, err)) return err;
                if ((node.type == NodeType::Col || node.type == NodeType::Row) && field(o, "gap").isNull())
                    node.gap = DEFAULT_GAP;
                return Verdict::Accept;
            }
            memset(&node, 0, sizeof node);
            node.parent = NO_PARENT;
            if (calendar) return fillCalendar(screen, o, node);
            if (timeline) return fillTimeline(screen, o, node);
            if (canvas)
            {
                node.type = NodeType::Canvas;
                // It is the whole body, never a part of one.
                return rec.nodeCount ? Verdict::InvalidShape : parse::fillCanvas(rec, o, screen.canvas);
            }
            if (button) return parse::fillButton(rec, o, node, false);
            if (!parse::toneOf(field(o, "tone"), node.tone, err)) return err;
            if (text) return fillText(rec, o, node);
            node.type = NodeType::Badge;
            return parse::takeString(rec, field(o, "text"), {MAX_SCREEN_BUTTON_CHARS, false, false}, node.textOffset,
                                     node.textLen, err) ? Verdict::Accept : err;
        }

        Verdict parseActions(JsonObjectConst payload, ScreenRecord &out)
        {
            JsonVariantConst raw = field(payload, "actions");
            if (raw.isNull()) return Verdict::Accept;
            if (!raw.is<JsonArrayConst>()) return Verdict::InvalidShape;
            for (JsonVariantConst action : raw.as<JsonArrayConst>())
            {
                if (out.actionCount >= MAX_SCREEN_ACTIONS || out.nodeCount() >= MAX_SCREEN_NODES)
                    return Verdict::TooManyNodes;
                if (strcmp(cstr(field(action, "t")), "button")) return Verdict::UnknownComponent;
                Node &node = out.actions[out.actionCount];
                memset(&node, 0, sizeof node);
                node.parent = NO_PARENT;
                const Verdict v = parse::fillButton(out.tree, action.as<JsonObjectConst>(), node, false);
                if (v != Verdict::Accept) return v;
                out.actionCount++;
            }
            return Verdict::Accept;
        }

        Verdict parseContent(JsonObjectConst payload, ScreenRecord &out)
        {
            Verdict err = Verdict::InvalidShape;
            SlotRecord &rec = out.tree;
            uint16_t len = 0;
            if (!parse::takeString(rec, field(payload, "title"), {MAX_SCREEN_TITLE_CHARS, true, false}, out.titleOffset,
                                   len, err))
                return err;
            JsonVariantConst body = field(payload, "body");
            if (!body.is<JsonObjectConst>()) return Verdict::InvalidShape;
            const Verdict v = parse::flattenWith(rec, body.as<JsonObjectConst>(), fillScreenNode, &out);
            if (v != Verdict::Accept) return v;
            const Verdict tabs = parse::fillTabs(rec, payload, out.tabs);
            if (tabs != Verdict::Accept) return tabs;
            const Verdict actions = parseActions(payload, out);
            // The tabs take the place of the actions, and a canvas is measured for a screen with tabs.
            if (actions == Verdict::Accept && (out.tabs.count ? out.actionCount > 0 : out.canvas.count > 0))
                return Verdict::InvalidShape;
            return actions;
        }
    }

    namespace parse
    {
        Verdict fillButton(SlotRecord &rec, JsonObjectConst o, Node &node, bool rejectCoreStrings)
        {
            Verdict err = Verdict::InvalidShape;
            ButtonSpec &b = node.button;
            node.type = NodeType::Button;
            if (!takeId(rec, o, node, err)) return err;

            const char *variant = cstr(field(o, "variant"), nullptr);
            if (!field(o, "variant").isNull() && !variant) return Verdict::BadEnum;
            if (!variant || !strcmp(variant, "primary")) b.variant = ButtonVariant::Primary;
            else if (!strcmp(variant, "secondary")) b.variant = ButtonVariant::Secondary;
            else if (!strcmp(variant, "danger")) b.variant = ButtonVariant::Danger;
            else if (!strcmp(variant, "auto")) b.variant = ButtonVariant::Auto;
            else return Verdict::BadEnum;

            const char *icon = cstr(field(o, "icon"), nullptr);
            if (!field(o, "icon").isNull() && !icon) return Verdict::BadEnum;
            if (!icon) b.icon = ButtonIcon::None;
            else if (!strcmp(icon, "previous")) b.icon = ButtonIcon::Previous;
            else if (!strcmp(icon, "next")) b.icon = ButtonIcon::Next;
            else if (!strcmp(icon, "calendar")) b.icon = ButtonIcon::Calendar;
            else return Verdict::BadEnum;

            const TextRule rule{MAX_SCREEN_BUTTON_CHARS, b.icon != ButtonIcon::None, rejectCoreStrings};
            if (!takeString(rec, field(o, "text"), rule, node.textOffset, node.textLen, err)) return err;
            if (!field(o, "caption").isNull() &&
                !takeString(rec, field(o, "caption"), {MAX_SCREEN_BUTTON_CHARS, true, rejectCoreStrings}, b.captionOffset,
                            b.captionLen, err))
                return err;
            if (!field(o, "value").isNull())
            {
                if (!field(o, "value").is<int32_t>()) return Verdict::InvalidShape;
                b.value = field(o, "value").as<int32_t>();
                b.hasValue = true;
            }
            int width = 0, grow = 1;
            if (!field(o, "w").isNull() && !intIn(field(o, "w"), 1, MAX_BUTTON_WIDTH, width, err)) return err;
            if (!field(o, "grow").isNull() && !intIn(field(o, "grow"), 1, 100, grow, err)) return err;
            b.width = static_cast<uint16_t>(width);
            b.grow = static_cast<uint8_t>(grow);
            if (!takeBool(field(o, "chevron"), b.chevron, err) || !takeBool(field(o, "selected"), b.selected, err) ||
                !takeBool(field(o, "current"), b.current, err) || !takeBool(field(o, "disabled"), b.disabled, err))
                return err;
            return Verdict::Accept;
        }
    }

    Verdict parseScreenOpen(JsonObjectConst payload, size_t payloadBytes, ScreenRecord &out)
    {
        memset(&out, 0, sizeof(ScreenRecord) - sizeof(out.tree.pool));
        out.tree.pool[0] = '\0';
        out.tree.slot = SlotId::Unknown;
        const char *screenId = cstr(field(payload, "screenId"), nullptr);
        if (!validStepId(screenId)) return Verdict::BadId; // the server makes both ids the same way
        memcpy(out.screenId, screenId, SCREEN_ID_CHARS);
        if (!field(payload, "revision").is<uint32_t>()) return Verdict::InvalidShape;
        out.revision = field(payload, "revision").as<uint32_t>();
        if (payloadBytes > MAX_SCREEN_PAYLOAD_BYTES) return Verdict::PayloadTooLarge;

        const char *owner = cstr(field(payload, "owner"), nullptr);
        const char *back = cstr(field(payload, "back"), "close");
        if (!field(payload, "resourceId").is<uint32_t>() || !field(payload, "serverNowMs").is<int64_t>() || !owner ||
            !*owner || strlen(owner) > MAX_OWNER_CHARS)
            return Verdict::InvalidShape;
        if (strcmp(back, "action") && strcmp(back, "close")) return Verdict::BadEnum;
        out.resourceId = field(payload, "resourceId").as<uint32_t>();
        out.tree.serverNowMs = field(payload, "serverNowMs").as<int64_t>();
        out.backIsAction = !strcmp(back, "action");
        strncpy(out.owner, owner, MAX_OWNER_CHARS);
        const Verdict v = parseContent(payload, out);
        out.renderable = v == Verdict::Accept;
        return v;
    }

    ScreenRecord *allocScreenRecord()
    {
#ifdef ESP_PLATFORM
        void *mem = heap_caps_malloc(sizeof(ScreenRecord), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
        if (!mem) mem = heap_caps_malloc(sizeof(ScreenRecord), MALLOC_CAP_8BIT);
        return static_cast<ScreenRecord *>(mem);
#else
        return new (std::nothrow) ScreenRecord;
#endif
    }

    void freeScreenRecord(ScreenRecord *rec)
    {
#ifdef ESP_PLATFORM
        heap_caps_free(rec);
#else
        delete rec;
#endif
    }
}
