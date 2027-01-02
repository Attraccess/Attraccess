#include "sessionSummaryScreen.hpp"
#include "display/theme.hpp"
#include "display/i18n.hpp"
#include "display/fonts/attractap_fonts.hpp"
#include "display/shared/deviceFailureText.hpp"
#include "display/shared/statusGlyph.hpp"
#include <cstdio>

void SessionSummaryScreen::setSummary(const std::string &username, uint32_t seconds, const std::string &total,
                                      int8_t maintenanceRequestFiled, ApiDeviceFailure::EndedDespite endedDespite) {
    despite = endedDespite;
    maintenance = maintenanceRequestFiled;
    name = username;
    charge = total;
    char text[32];
    snprintf(text, sizeof(text), "%02lu:%02lu:%02lu", static_cast<unsigned long>(seconds / 3600),
             static_cast<unsigned long>((seconds / 60) % 60), static_cast<unsigned long>(seconds % 60));
    duration = text;
}

void SessionSummaryScreen::clearSummary() { name.clear(); duration.clear(); charge.clear(); maintenance = -1; despite = ApiDeviceFailure::EndedDespite::No; }

void SessionSummaryScreen::init() {
    if (screen) return;
    screen = lv_obj_create(nullptr);
    DisplayTheme::applyScreen(screen);
    lv_obj_set_style_pad_all(screen, 0, 0);
    lv_obj_remove_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
    auto label = [&](const FirmwareI18n::Text &text, int x, int y, int width, const lv_font_t *font, lv_color_t color) {
        auto *obj = lv_label_create(screen);
        FirmwareI18n::setLabel(obj, text);
        lv_obj_set_width(obj, width);
        lv_label_set_long_mode(obj, LV_LABEL_LONG_DOT);
        lv_obj_set_style_text_align(obj, LV_TEXT_ALIGN_CENTER, 0);
        lv_obj_set_style_text_font(obj, font, 0);
        lv_obj_set_height(obj, lv_font_get_line_height(font));
        lv_obj_set_style_text_color(obj, color, 0);
        lv_obj_set_pos(obj, x, y);
        return obj;
    };
    if (warns()) {
        lv_obj_align(StatusGlyph::create(screen, StatusGlyph::Kind::Exclamation, DisplayTheme::warning()), LV_ALIGN_TOP_MID, 0, 104);
    } else {
        auto *circle = lv_obj_create(screen);
        lv_obj_remove_style_all(circle);
        lv_obj_set_size(circle, 96, 96);
        lv_obj_align(circle, LV_ALIGN_TOP_MID, 0, 102);
        lv_obj_set_style_radius(circle, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_border_width(circle, 6, 0);
        lv_obj_set_style_border_color(circle, DisplayTheme::success(), 0);
        lv_obj_remove_flag(circle, LV_OBJ_FLAG_SCROLLABLE);
        auto *check = lv_line_create(circle);
        static const lv_point_precise_t points[] = {{23, 46}, {37, 60}, {66, 31}};
        lv_line_set_points(check, points, 3);
        lv_obj_set_style_line_width(check, 6, 0);
        lv_obj_set_style_line_rounded(check, true, 0);
        lv_obj_set_style_line_color(check, DisplayTheme::success(), 0);
    }
    label(FirmwareI18n::Text::format(FirmwareI18n::Message::SummaryThanks, {FirmwareI18n::Text::literal(name) /* i18n-data: Server-supplied cardholder name within the translated greeting; preserve exact contents. */}), 20, 224, 440, &attractap_font_montserrat_latin1_32, DisplayTheme::text());
    const bool billed = !charge.empty();
    const int durationX = billed ? 50 : 140;
    label(FirmwareI18n::Message::Duration, durationX, 286, 200, &attractap_font_montserrat_latin1_18, DisplayTheme::muted());
    label(FirmwareI18n::Text::literal(duration) /* i18n-data: Formatted numeric session duration; preserve exact value. */, durationX, 313, 200, &attractap_font_montserrat_latin1_18, DisplayTheme::text());
    if (billed) {
        label(FirmwareI18n::Message::SummaryBilled, 250, 286, 180, &attractap_font_montserrat_latin1_18, DisplayTheme::muted());
        auto *total = label(FirmwareI18n::Text::literal(charge) /* i18n-data: Server-supplied formatted amount and currency; preserve exact value. */, 250, 313, 180, &attractap_font_montserrat_latin1_18, DisplayTheme::text());
        // Long formatted charges remain fully available without crossing columns.
        lv_label_set_long_mode(total, LV_LABEL_LONG_SCROLL_CIRCULAR);
    }
    int y = 345;
    if (warns()) {
        // Two sentences on two lines; the farewell gives way to what became of a report.
        const auto *font = &attractap_font_montserrat_latin1_18;
        auto *warning = label(DeviceFailureText::endedDespite(despite), 20, y, 440, font, DisplayTheme::warning());
        lv_label_set_long_mode(warning, LV_LABEL_LONG_WRAP);
        lv_obj_set_height(warning, 2 * lv_font_get_line_height(font));
        y += 2 * lv_font_get_line_height(font) + 8;
    }
    if (maintenance >= 0)
        label(maintenance ? FirmwareI18n::Message::MaintainersNotified : FirmwareI18n::Message::ReportNotSentAfterStop,
              20, y, 440, &attractap_font_montserrat_latin1_16, maintenance ? DisplayTheme::success() : DisplayTheme::warning());
    if (!warns() || maintenance < 0)
        label(FirmwareI18n::Message::SummaryFarewell, 20, warns() ? y + 4 : maintenance >= 0 ? 385 : 363, 440, &attractap_font_montserrat_latin1_18, DisplayTheme::muted());
    auto *brand = label(FirmwareI18n::Text::literal("Attractap") /* i18n-data: Language-neutral product name. */, 20, 452, 140, &lv_font_montserrat_14, DisplayTheme::muted());
    lv_obj_set_style_text_align(brand, LV_TEXT_ALIGN_LEFT, 0);
    auto *variant = label(FirmwareI18n::Text::literal(FIRMWARE_VARIANT_FRIENDLY_NAME) /* i18n-data: Build-provided device variant name; preserve exact contents. */, 240, 452, 220, &lv_font_montserrat_14, DisplayTheme::muted());
    lv_obj_set_style_text_align(variant, LV_TEXT_ALIGN_RIGHT, 0);
}

void SessionSummaryScreen::destroy() {
    if (screen) lv_obj_delete(screen);
    screen = nullptr;
    clearSummary();
}
