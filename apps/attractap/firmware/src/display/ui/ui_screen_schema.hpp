#pragma once

// Plugin screen contract constants (screens and buttons on readers with a touch display, ATT-1572). Version 2 added
// tabs, the status chip, the button in the header and the canvas (ATT-2008).
// Hand-written mirror of libs/plugins-backend-sdk/src/lib/reader-ui-screen.ts.
// apps/api/src/resources/forms/reader-ui.schema-parity.spec.ts fails when they drift.
#include <stddef.h>
#include <stdint.h>

namespace ui {

constexpr int SCREEN_VERSION = 2;
constexpr size_t MAX_SCREEN_PAYLOAD_BYTES = 3584;
constexpr int MAX_SCREEN_NODES = 32; // body plus actions
constexpr int MAX_SCREEN_ACTIONS = 2;
constexpr int MAX_SCREEN_TITLE_CHARS = 40;
constexpr int MAX_SCREEN_TEXT_CHARS = 160;
constexpr int MAX_SCREEN_BUTTON_CHARS = 48;
constexpr int MAX_TICK_CHARS = 8;
constexpr int MAX_TIMELINE_CELLS = 288;
constexpr int MAX_TIMELINE_MINUTES = 1500;
constexpr int MAX_TIMELINE_TICKS = 7;
constexpr int MAX_TIMELINE_LEGEND = 5;
constexpr int MAX_WEEKDAY_CHARS = 3;

constexpr int CANVAS_WIDTH = 456;
constexpr int CANVAS_HEIGHT = 346;
constexpr int MAX_CANVAS_SHAPES = 72;
constexpr int MAX_LINE_POINTS = 4;
constexpr int MAX_SCREEN_TABS = 4;
constexpr int MAX_TAB_CHARS = 12;
constexpr int MAX_STATUS_CHARS = 20;

// In the order of READER_UI_CANVAS_COLORS: a shape names a colour by its index.
enum class CanvasColor : uint8_t {
  Background, Surface, SurfaceSecondary, Border, Text, Muted, Primary, PrimarySoft, OnPrimary, OnPrimarySoft,
  Success, SuccessSoft, Warning, WarningSoft, Danger, DangerSoft, Count
};

// In the order of READER_UI_SYMBOLS; the parser compares with the names in ui_canvas_parse.cpp.
enum class Symbol : uint8_t {
  None, Print, Filament, Heat, Move, Light, Home, Pencil, Drop, Nozzle, Bed, Up, Down, Plus, Minus, Refresh, Back,
  Check, Warning, Spool, SpoolEmpty
};

constexpr int READER_ANSWER_TIMEOUT_MS = 6000;

constexpr const char *BACK_ACTION = "_back";

} // namespace ui
