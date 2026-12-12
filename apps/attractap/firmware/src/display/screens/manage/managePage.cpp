#include "managePage.hpp"

#include "../../fonts/attractap_fonts.hpp"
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
    lv_obj_set_style_margin_top(content, 10, LV_PART_MAIN);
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
    FirmwareI18n::setLabel(titleLabel, title());
    const FirmwareI18n::Text second = subtitle();
    FirmwareI18n::setLabel(subtitleLabel, second);
    lv_obj_set_flag(subtitleLabel, LV_OBJ_FLAG_HIDDEN, second.empty());
    build();
    // Size the texts now: their dot truncation needs the laid-out height.
    lv_obj_update_layout(screen);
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
