#include "maintenanceStartScreen.hpp"

#include <iterator>

#include "../../../state/state.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/maintenanceText.hpp"
#include "../../shared/screenChrome.hpp"

namespace
{
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;

    constexpr int32_t ChipHeight = 44;
    constexpr int32_t ChipGap = 8;
    constexpr Message ReasonPicks[] = {Message::MaintenanceReasonDefect, Message::MaintenanceReasonCleaning, Message::MaintenanceReasonInspection};
    constexpr uint32_t Durations[] = {0, 60, 4 * 60, 24 * 60, 7 * 24 * 60};

    std::string pickText(size_t index) { return FirmwareI18n::messageText(ReasonPicks[index], State::getActiveLanguage()); }

    size_t tappedIndex(lv_event_t *e) { return static_cast<size_t>(lv_obj_get_index(static_cast<lv_obj_t *>(lv_event_get_current_target(e)))); }

    void setPicked(lv_obj_t *row, size_t picked)
    {
        for (uint32_t i = 0; i < lv_obj_get_child_count(row); ++i)
        {
            lv_obj_t *chip = lv_obj_get_child(row, static_cast<int32_t>(i));
            if (i == picked) DisplayTheme::button(chip);
            else DisplayTheme::secondaryButton(chip);
        }
    }

    void createSectionLabel(lv_obj_t *parent, Message caption)
    {
        lv_obj_t *label = ScreenChrome::createOneLineLabel(parent, ScreenChrome::ContentWidth, &attractap_font_montserrat_latin1_16);
        lv_obj_set_style_text_color(label, DisplayTheme::muted(), LV_PART_MAIN);
        lv_obj_set_style_margin_top(label, 10, LV_PART_MAIN);
        lv_obj_set_style_margin_bottom(label, 6, LV_PART_MAIN);
        FirmwareI18n::setLabel(label, caption);
    }
}

void MaintenanceStartScreen::configure(Config next)
{
    config = std::move(next);
    openedWith = config.reason;
    changed = false;
    duration = 0;
    if (screen) build();
}

void MaintenanceStartScreen::setReason(std::string reason)
{
    if (reason == config.reason) return;
    config.reason = std::move(reason);
    changed = config.reason != openedWith;
    refresh();
}

uint32_t MaintenanceStartScreen::durationMinutes() const { return Durations[duration]; }

void MaintenanceStartScreen::init()
{
    if (screen) return;
    screen = ScreenChrome::createScreen();
    lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(screen, 0, LV_PART_MAIN);
    build();
}

void MaintenanceStartScreen::build()
{
    error.clear();
    lv_obj_clean(screen);
    overlay.detach();
    ReaderHeader::createFlowHeader(screen, [](lv_event_t *e) {
        if (const auto callback = static_cast<MaintenanceStartScreen *>(lv_event_get_user_data(e))->config.onCancel) callback();
    }, this);
    lv_obj_t *title = nullptr, *subtitle = nullptr;
    ReaderHeader::createFlowTitle(screen, &title, &subtitle);
    FirmwareI18n::setLabel(title, Message::ManageStartMaintenance);
    if (config.subtitleHighlighted)
    {
        lv_obj_set_style_text_color(subtitle, DisplayTheme::warning(), LV_PART_MAIN);
        // With a longer name it takes two lines: that the session continues must not be cut off.
        lv_obj_set_height(subtitle, LV_SIZE_CONTENT);
        lv_obj_set_style_max_height(subtitle, 2 * lv_font_get_line_height(&attractap_font_montserrat_latin1_16), LV_PART_MAIN);
    }
    FirmwareI18n::setLabel(subtitle, config.subtitle);

    createSectionLabel(screen, Message::MaintenanceReasonOptional);
    const Text reasons[] = {ReasonPicks[0], ReasonPicks[1], ReasonPicks[2]};
    reasonRow = createChips(reasons, std::size(reasons), [](lv_event_t *e) {
        static_cast<MaintenanceStartScreen *>(lv_event_get_user_data(e))->pickReason(tappedIndex(e));
    });
    createReasonField();

    createSectionLabel(screen, Message::MaintenanceReadyIn);
    const Text durations[] = {Message::MaintenanceOpenEnd, Text::format(Message::MaintenanceInHours, {MaintenanceText::number(1)}),
                              Text::format(Message::MaintenanceInHours, {MaintenanceText::number(4)}), Message::MaintenanceInOneDay,
                              Message::MaintenanceInOneWeek};
    static_assert(std::size(durations) == std::size(Durations), "every duration needs a caption");
    durationRow = createChips(durations, std::size(durations), [](lv_event_t *e) {
        auto *self = static_cast<MaintenanceStartScreen *>(lv_event_get_user_data(e));
        self->duration = tappedIndex(e);
        self->refresh();
    });

    lv_obj_t *spacer = lv_obj_create(screen);
    lv_obj_remove_style_all(spacer);
    lv_obj_set_flex_grow(spacer, 1);
    lv_obj_remove_flag(spacer, LV_OBJ_FLAG_CLICKABLE);
    startButton = lv_button_create(screen);
    DisplayTheme::button(startButton);
    ReaderHeader::keepButtonInBounds(startButton);
    lv_obj_set_size(startButton, lv_pct(100), 50);
    lv_obj_t *label = lv_label_create(startButton);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
    FirmwareI18n::setLabel(label, Message::StartNow);
    lv_obj_center(label);
    // Copies: the callbacks may leave this screen.
    lv_obj_add_event_cb(startButton, [](lv_event_t *e) {
        if (const auto callback = static_cast<MaintenanceStartScreen *>(lv_event_get_user_data(e))->config.onStart) callback();
    }, LV_EVENT_CLICKED, this);
    refresh();
    lv_obj_update_layout(screen);
}

lv_obj_t *MaintenanceStartScreen::createChips(const Text *labels, size_t count, lv_event_cb_t onPick)
{
    lv_obj_t *row = lv_obj_create(screen);
    lv_obj_remove_style_all(row);
    lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_size(row, lv_pct(100), ChipHeight);
    lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_column(row, ChipGap, LV_PART_MAIN);
    for (size_t i = 0; i < count; ++i)
    {
        lv_obj_t *chip = lv_button_create(row);
        ReaderHeader::keepButtonInBounds(chip);
        lv_obj_set_size(chip, 0, ChipHeight);
        lv_obj_set_flex_grow(chip, 1);
        lv_obj_set_style_pad_hor(chip, 2, LV_PART_MAIN);
        lv_obj_t *label = lv_label_create(chip);
        lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_16, LV_PART_MAIN);
        FirmwareI18n::setLabel(label, labels[i]);
        lv_obj_center(label);
        lv_obj_add_event_cb(chip, onPick, LV_EVENT_CLICKED, this);
    }
    return row;
}

void MaintenanceStartScreen::createReasonField()
{
    lv_obj_t *field = lv_button_create(screen);
    DisplayTheme::secondaryButton(field);
    ReaderHeader::keepButtonInBounds(field);
    lv_obj_set_style_bg_color(field, DisplayTheme::surface(), LV_PART_MAIN);
    lv_obj_set_size(field, lv_pct(100), ChipHeight);
    lv_obj_set_style_margin_top(field, 8, LV_PART_MAIN);
    lv_obj_set_style_pad_hor(field, 12, LV_PART_MAIN);
    lv_obj_remove_flag(field, LV_OBJ_FLAG_SCROLLABLE);
    reasonLabel = ScreenChrome::createOneLineLabel(field, ScreenChrome::ContentWidth - 64, &attractap_font_montserrat_latin1_18);
    lv_obj_align(reasonLabel, LV_ALIGN_LEFT_MID, 0, 0);
    lv_obj_t *icon = lv_label_create(field);
    lv_obj_set_style_text_font(icon, &lv_font_montserrat_20, LV_PART_MAIN);
    lv_obj_set_style_text_color(icon, DisplayTheme::muted(), LV_PART_MAIN);
    FirmwareI18n::setLabel(icon, Text::literal(LV_SYMBOL_KEYBOARD) /* i18n-data: Language-neutral LVGL icon glyph. */);
    lv_obj_align(icon, LV_ALIGN_RIGHT_MID, 0, 0);
    lv_obj_add_event_cb(field, [](lv_event_t *e) {
        if (const auto callback = static_cast<MaintenanceStartScreen *>(lv_event_get_user_data(e))->config.onEditReason) callback();
    }, LV_EVENT_CLICKED, this);
}

void MaintenanceStartScreen::pickReason(size_t index)
{
    // A second tap takes the pick away again.
    const std::string picked = pickText(index);
    setReason(config.reason == picked ? openedWith : picked);
}

void MaintenanceStartScreen::refresh()
{
    if (!screen) return;
    error.clear();
    size_t picked = std::size(ReasonPicks);
    for (size_t i = 0; i < std::size(ReasonPicks); ++i)
        if (config.reason == pickText(i)) picked = i;
    setPicked(reasonRow, picked);
    setPicked(durationRow, duration);
    // One line: the line breaks of a longer text would end it.
    std::string line = config.reason;
    for (char &c : line)
        if (c == '\n' || c == '\r') c = ' ';
    lv_obj_set_style_text_color(reasonLabel, line.empty() ? DisplayTheme::muted() : DisplayTheme::text(), LV_PART_MAIN);
    if (line.empty()) FirmwareI18n::setLabel(reasonLabel, Message::MaintenanceOwnReason);
    else FirmwareI18n::setDynamicLabel(reasonLabel, line.c_str()) /* i18n-data: User-supplied maintenance reason or problem report; preserve exact contents. */;
}

void MaintenanceStartScreen::showProgress(const Text &text)
{
    error.clear();
    overlay.show(screen, text, config.subtitle);
}

void MaintenanceStartScreen::showError(const Text &text)
{
    overlay.hide();
    if (startButton) error.show(startButton, text);
}

void MaintenanceStartScreen::destroy()
{
    error.clear();
    if (screen) lv_obj_delete(screen);
    screen = reasonRow = durationRow = reasonLabel = startButton = nullptr;
    overlay.detach();
}
