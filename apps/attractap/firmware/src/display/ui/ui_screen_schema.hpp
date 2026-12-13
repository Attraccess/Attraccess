#pragma once

// Plugin screen contract v1 constants (screens and buttons on readers with a touch display, ATT-1572).
// Hand-written mirror of libs/plugins-backend-sdk/src/lib/reader-ui-screen.ts.
// apps/api/src/resources/forms/reader-ui.schema-parity.spec.ts fails when they drift.
namespace ui {

constexpr int SCREEN_VERSION = 1;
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

constexpr int READER_ANSWER_TIMEOUT_MS = 6000;

constexpr const char *BACK_ACTION = "_back";

} // namespace ui
