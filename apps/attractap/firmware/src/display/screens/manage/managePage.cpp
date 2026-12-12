#include "managePage.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/maintenanceCard.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/screenChrome.hpp"

ManagePage::Login ManagePage::login;

void ManagePage::setUser(const std::string &displayName) { login.user = displayName; }
void ManagePage::setDeadline(uint32_t deadline) { login.deadline = deadline; }
void ManagePage::extendDeadline(uint32_t ms) { login.deadline += ms; }
void ManagePage::setPaused(bool paused) { login.paused = paused; }
void ManagePage::setLogoutCallback(std::function<void()> callback) { login.logout = std::move(callback); }

void ManagePage::init()
{
    if (screen) return;
    screen = lv_obj_create(nullptr);
    lv_obj_remove_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
    DisplayTheme::applyScreen(screen);
    // The insets of the resource details, so the header stays where it was.
    lv_obj_set_style_pad_hor(screen, 20, LV_PART_MAIN);
    lv_obj_set_style_pad_top(screen, 20, LV_PART_MAIN);
    lv_obj_set_style_pad_bottom(screen, ScreenChrome::Bottom, LV_PART_MAIN);
    lv_obj_set_style_pad_row(screen, 0, LV_PART_MAIN);
    lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);

    header.create(screen, [] {
        if (const auto logout = login.logout) logout();
    }, [this] { this->goBack(); });
    syncHeader(true);

    titleLabel = ScreenChrome::createOneLineLabel(screen, ContentWidth, &attractap_font_montserrat_latin1_24);
    lv_obj_set_style_margin_top(titleLabel, 13, LV_PART_MAIN);
    subtitleLabel = ScreenChrome::createOneLineLabel(screen, ContentWidth, &attractap_font_montserrat_latin1_16);
    lv_obj_set_style_text_color(subtitleLabel, DisplayTheme::muted(), LV_PART_MAIN);

    content = lv_obj_create(screen);
    lv_obj_remove_style_all(content);
    lv_obj_set_size(content, lv_pct(100), 0);
    lv_obj_set_flex_grow(content, 1);
    // Padding, not a margin: flex grow ignores margins, so the content would reach into the device footer.
    lv_obj_set_style_pad_top(content, 10, LV_PART_MAIN);
    lv_obj_set_style_pad_row(content, 10, LV_PART_MAIN);
    lv_obj_set_flex_flow(content, LV_FLEX_FLOW_COLUMN);
    lv_obj_remove_flag(content, LV_OBJ_FLAG_SCROLLABLE);
    rebuild();
}

void ManagePage::rebuild()
{
    if (!screen) return;
    error.clear();
    forget();
    lv_obj_clean(content);
    lv_obj_set_flex_align(content, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    FirmwareI18n::setLabel(titleLabel, title());
    const FirmwareI18n::Text second = subtitle();
    FirmwareI18n::setLabel(subtitleLabel, second);
    lv_obj_set_flag(subtitleLabel, LV_OBJ_FLAG_HIDDEN, second.empty());
    build();
    // Size the texts now: their dot truncation needs the laid-out height.
    lv_obj_update_layout(screen);
}

void ManagePage::buildNotice(lv_obj_t *mark, const FirmwareI18n::Text &text, lv_color_t color)
{
    lv_obj_set_flex_align(content, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_margin_top(mark, 48, LV_PART_MAIN);
    ResultLayout::createText(content, text, &attractap_font_montserrat_latin1_18, color, 2, ContentWidth);
}

void ManagePage::buildLoading(const FirmwareI18n::Text &text)
{
    lv_obj_t *spinner = lv_spinner_create(content);
    lv_obj_set_size(spinner, 44, 44);
    lv_obj_set_style_arc_color(spinner, DisplayTheme::primary(), LV_PART_INDICATOR);
    buildNotice(spinner, text, DisplayTheme::muted());
}

void ManagePage::buildEmpty(const FirmwareI18n::Text &text)
{
    lv_obj_t *check = lv_label_create(content);
    lv_obj_set_style_text_font(check, &lv_font_montserrat_32, LV_PART_MAIN);
    lv_obj_set_style_text_color(check, DisplayTheme::success(), LV_PART_MAIN);
    FirmwareI18n::setLabel(check, FirmwareI18n::Text::literal(LV_SYMBOL_OK) /* i18n-data: Language-neutral LVGL icon glyph. */);
    buildNotice(check, text, DisplayTheme::text());
}

void ManagePage::buildFailure(const FirmwareI18n::Text &text, lv_event_cb_t onRetry, void *userData)
{
    lv_obj_t *card = MaintenanceCard::createFrame(content, DisplayTheme::dangerSoft(), DisplayTheme::danger());
    MaintenanceCard::createText(card, text, DisplayTheme::danger(), 3);
    lv_obj_t *retry = lv_button_create(content);
    DisplayTheme::secondaryButton(retry);
    lv_obj_set_size(retry, lv_pct(100), 50);
    lv_obj_t *label = lv_label_create(retry);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
    FirmwareI18n::setLabel(label, FirmwareI18n::Message::TryAgain);
    lv_obj_center(label);
    lv_obj_add_event_cb(retry, onRetry, LV_EVENT_CLICKED, userData);
}

void ManagePage::syncHeader(bool force)
{
    if (force || shownUser != login.user) header.setUser(shownUser = login.user);
    if (force || shownDeadline != login.deadline) header.setDeadline(shownDeadline = login.deadline);
    header.setPaused(login.paused);
}

void ManagePage::loop()
{
    syncHeader(false);
    header.update();
}

void ManagePage::showProgress(const FirmwareI18n::Text &progress)
{
    error.clear();
    overlay.show(screen, progress, subtitle());
}

void ManagePage::hideProgress() { overlay.hide(); }

void ManagePage::destroy()
{
    error.clear();
    forget();
    if (screen) lv_obj_delete(screen);
    screen = content = titleLabel = subtitleLabel = nullptr;
    header.detach();
    overlay.detach();
}
