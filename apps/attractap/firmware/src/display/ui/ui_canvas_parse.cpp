#include "ui_canvas_parse.hpp"

#include "ui_canvas_geometry.hpp"
#include "ui_json.hpp"
#include "ui_record_parse.hpp"

#include <stdlib.h>
#include <string.h>

namespace ui::parse
{
    namespace
    {
        const char *const SYMBOL_NAMES[] = {"print",  "filament", "heat",    "move", "light", "home",    "pencil",
                                            "drop",   "nozzle",   "bed",     "up",   "down",  "plus",    "minus",
                                            "refresh", "back",    "check",   "warning", "spool", "spool-empty"};
        constexpr size_t SYMBOLS = sizeof SYMBOL_NAMES / sizeof SYMBOL_NAMES[0];

        // In the order of READER_UI_SCREEN_TEXT_STYLES.
        constexpr TextStyle STYLES[] = {TextStyle::Title, TextStyle::Body, TextStyle::Small, TextStyle::Large,
                                        TextStyle::Display};

        // Absent leaves `out` as it is.
        bool optionalInt(JsonVariantConst v, int min, int max, int &out)
        {
            if (v.isNull()) return true;
            if (!v.is<int>() || v.as<int>() < min || v.as<int>() > max) return false;
            out = v.as<int>();
            return true;
        }

        bool symbolOf(JsonVariantConst v, Symbol &out)
        {
            if (v.isNull()) return true;
            const char *name = cstr(v, nullptr);
            for (size_t i = 0; name && i < SYMBOLS; i++)
            {
                if (strcmp(name, SYMBOL_NAMES[i])) continue;
                out = static_cast<Symbol>(i + 1);
                return true;
            }
            return false;
        }

        // An index into the palette, or "#RRGGBB".
        bool colorOf(JsonVariantConst v, ShapeColor &out)
        {
            if (v.isNull()) return true;
            out.set = true;
            int index = -1;
            if (v.is<int>())
            {
                if (!optionalInt(v, 0, static_cast<int>(CanvasColor::Count) - 1, index)) return false;
                out.name = static_cast<CanvasColor>(index);
                return true;
            }
            const char *hex = cstr(v, nullptr);
            if (!hex || strlen(hex) != 7 || hex[0] != '#' || strspn(hex + 1, "0123456789abcdefABCDEF") != 6) return false;
            out.custom = true;
            out.rgb = static_cast<uint32_t>(strtoul(hex + 1, nullptr, 16));
            return true;
        }

        bool takeId(SlotRecord &rec, JsonVariantConst v, Shape &shape, Verdict &err)
        {
            if (!idValid(cstr(v, nullptr), MAX_ID_CHARS)) { err = Verdict::BadId; return false; }
            uint16_t len = 0;
            shape.tappable = true;
            return takeString(rec, v, {MAX_ID_CHARS, false, false}, shape.idOffset, len, err);
        }

        bool takeNumbers(JsonArrayConst list, Shape &shape, size_t min, size_t max)
        {
            if (list.size() < min || list.size() > max) return false;
            size_t i = 0;
            for (JsonVariantConst v : list)
            {
                if (!v.is<int>() || v.as<int>() < 0 || v.as<int>() > MAX_CANVAS_NUMBER) return false;
                shape.at[i++] = static_cast<int16_t>(v.as<int>());
            }
            return true;
        }

        bool takeGeometry(JsonObjectConst o, Shape &shape)
        {
            const JsonArrayConst box = field(o, "b"), line = field(o, "l"), sector = field(o, "a");
            if (!box.isNull())
            {
                shape.kind = ShapeKind::Box;
                return takeNumbers(box, shape, 4, 4);
            }
            if (!line.isNull())
            {
                shape.kind = ShapeKind::Line;
                shape.points = static_cast<uint8_t>(line.size() / 2);
                return line.size() % 2 == 0 && takeNumbers(line, shape, 4, MAX_LINE_POINTS * 2);
            }
            shape.kind = ShapeKind::Sector;
            return !sector.isNull() && takeNumbers(sector, shape, 6, 6) && shape.at[2] < shape.at[3];
        }

        Verdict fillShape(SlotRecord &rec, JsonObjectConst o, Shape &shape)
        {
            Verdict err = Verdict::InvalidShape;
            shape = {};
            if (!takeGeometry(o, shape)) return Verdict::InvalidShape;
            if (!colorOf(field(o, "f"), shape.fill) || !colorOf(field(o, "e"), shape.edge) ||
                !colorOf(field(o, "c"), shape.color) || !symbolOf(field(o, "y"), shape.symbol))
                return Verdict::BadEnum;
            int width = 1, radius = 6, style = 1, align = 0, level = 70, wrap = 0, disabled = 0;
            if (!optionalInt(field(o, "g"), 1, 40, width) || !optionalInt(field(o, "r"), 0, 255, radius) ||
                !optionalInt(field(o, "z"), 0, static_cast<int>(sizeof STYLES / sizeof STYLES[0]) - 1, style) ||
                !optionalInt(field(o, "h"), 0, 2, align) || !optionalInt(field(o, "n"), 0, 100, level) ||
                !optionalInt(field(o, "m"), 0, 1, wrap) || !optionalInt(field(o, "d"), 0, 1, disabled))
                return Verdict::InvalidShape;
            shape.edgeWidth = static_cast<uint8_t>(width);
            shape.radius = static_cast<uint8_t>(radius);
            shape.style = STYLES[style];
            shape.align = static_cast<ShapeAlign>(align);
            shape.level = static_cast<uint8_t>(level);
            shape.wrap = wrap != 0;
            shape.disabled = disabled != 0;
            if (!field(o, "x").isNull() &&
                !takeString(rec, field(o, "x"), {MAX_SCREEN_TEXT_CHARS, true, false}, shape.textOffset, shape.textLen, err))
                return err;
            if (!field(o, "i").isNull() && !takeId(rec, field(o, "i"), shape, err)) return err;
            if (!field(o, "v").isNull())
            {
                if (!field(o, "v").is<int32_t>()) return Verdict::InvalidShape;
                shape.value = field(o, "v").as<int32_t>();
                shape.hasValue = true;
            }
            return Verdict::Accept;
        }

        ShapeColor named(CanvasColor name) { return {true, false, name, 0}; }

        // One tab: ground, line of the open one, symbol, name, dot of one that needs somebody.
        Verdict fillTab(SlotRecord &rec, JsonObjectConst o, TabsSpec &out, int left, int width)
        {
            Verdict err = Verdict::InvalidShape;
            bool selected = false, attention = false;
            Symbol symbol = Symbol::None;
            if (!takeBool(field(o, "selected"), selected, err) || !takeBool(field(o, "attention"), attention, err)) return err;
            if (field(o, "symbol").isNull() || !symbolOf(field(o, "symbol"), symbol)) return Verdict::BadEnum;
            const auto box = [&out](int x, int y, int w, int h) -> Shape & {
                Shape &shape = out.shapes[out.shapeCount++];
                shape = {};
                const int16_t at[] = {static_cast<int16_t>(x), static_cast<int16_t>(y), static_cast<int16_t>(w),
                                      static_cast<int16_t>(h)};
                memcpy(shape.at, at, sizeof at);
                return shape;
            };
            const ShapeColor ink = named(selected ? CanvasColor::OnPrimarySoft : CanvasColor::Muted);
            Shape &ground = box(left, 0, width, TabBar::HEIGHT);
            ground.fill = named(selected ? CanvasColor::PrimarySoft : CanvasColor::Surface);
            if (!takeId(rec, field(o, "id"), ground, err)) return err;
            if (selected) box(left, 0, width, TabBar::LINE).fill = named(CanvasColor::Primary);
            const int middle = left + width / 2;
            Shape &icon = box(middle - TabBar::SYMBOL / 2, TabBar::SYMBOL_TOP, TabBar::SYMBOL, TabBar::SYMBOL);
            icon.symbol = symbol;
            icon.color = ink;
            Shape &name = box(left + 2, TabBar::TEXT_TOP, width - 4, TabBar::TEXT_HEIGHT);
            name.color = ink;
            name.style = TextStyle::Small;
            if (!takeString(rec, field(o, "text"), {MAX_TAB_CHARS, false, false}, name.textOffset, name.textLen, err)) return err;
            if (attention)
            {
                Shape &dot = box(middle + TabBar::SYMBOL / 2 + 2, TabBar::SYMBOL_TOP - 2, TabBar::DOT, TabBar::DOT);
                dot.fill = named(CanvasColor::Warning);
                dot.radius = TabBar::DOT / 2;
            }
            return Verdict::Accept;
        }

        Verdict fillHeader(SlotRecord &rec, JsonObjectConst payload, TabsSpec &out)
        {
            Verdict err = Verdict::InvalidShape;
            JsonVariantConst status = field(payload, "status");
            if (!status.isNull())
            {
                uint16_t len = 0;
                if (!takeString(rec, field(status, "text"), {MAX_STATUS_CHARS, false, false}, out.statusOffset, len, err) ||
                    !toneOf(field(status, "tone"), out.statusTone, err))
                    return err;
                out.hasStatus = true;
            }
            JsonVariantConst button = field(payload, "headerButton");
            if (button.isNull()) return Verdict::Accept;
            Shape &shape = out.headerButton;
            bool selected = false;
            if (field(button, "symbol").isNull() || !symbolOf(field(button, "symbol"), shape.symbol)) return Verdict::BadEnum;
            if (!takeBool(field(button, "selected"), selected, err) || !takeId(rec, field(button, "id"), shape, err)) return err;
            shape.at[2] = shape.at[3] = TabBar::HEADER_BUTTON;
            shape.radius = 6;
            shape.fill = named(selected ? CanvasColor::PrimarySoft : CanvasColor::SurfaceSecondary);
            shape.color = named(selected ? CanvasColor::OnPrimarySoft : CanvasColor::Text);
            out.hasHeaderButton = true;
            return Verdict::Accept;
        }
    }

    Verdict fillCanvas(SlotRecord &rec, JsonObjectConst o, CanvasSpec &out)
    {
        const JsonArrayConst shapes = field(o, "s");
        if (shapes.isNull() || shapes.size() == 0) return Verdict::InvalidShape;
        if (shapes.size() > static_cast<size_t>(MAX_CANVAS_SHAPES)) return Verdict::TooManyNodes;
        for (JsonVariantConst v : shapes)
        {
            const Verdict verdict = fillShape(rec, v.as<JsonObjectConst>(), out.shapes[out.count]);
            if (verdict != Verdict::Accept) return verdict;
            out.count++;
        }
        return Verdict::Accept;
    }

    Verdict fillTabs(SlotRecord &rec, JsonObjectConst payload, TabsSpec &out)
    {
        JsonVariantConst raw = field(payload, "tabs");
        if (raw.isNull()) return Verdict::Accept;
        const JsonArrayConst tabs = raw;
        const int count = static_cast<int>(tabs.size());
        if (tabs.isNull() || count == 0) return Verdict::InvalidShape;
        if (count > MAX_SCREEN_TABS) return Verdict::TooManyNodes;
        for (JsonVariantConst tab : tabs)
        {
            const int left = out.count * TabBar::WIDTH / count, right = (out.count + 1) * TabBar::WIDTH / count;
            const Verdict verdict = fillTab(rec, tab.as<JsonObjectConst>(), out, left, right - left);
            if (verdict != Verdict::Accept) return verdict;
            out.count++;
        }
        return fillHeader(rec, payload, out);
    }
}
