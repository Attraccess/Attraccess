#include "lockscreen.hpp"

#include "../../../platform.hpp"
#include "../../shared/resultLayout.hpp"
#include "../../shared/sessionText.hpp"

// "Stops automatically in 5:00, at 16:14" in place of the clock, while a session of the machine on screen stops by
// itself within 15 minutes. The prompt asks for a card to extend, unless the maximum session time leaves no room.

void Lockscreen::createStopPanel()
{
    this->stopPanel = lv_obj_create(this->screen);
    lv_obj_remove_style_all(this->stopPanel);
    lv_obj_set_size(this->stopPanel, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_align(this->stopPanel, LV_ALIGN_TOP_MID, 0, 72);
    lv_obj_set_style_radius(this->stopPanel, DisplayTheme::Radius, 0);
    lv_obj_set_style_bg_color(this->stopPanel, DisplayTheme::warningSoft(), 0);
    lv_obj_set_style_bg_opa(this->stopPanel, LV_OPA_COVER, 0);
    lv_obj_set_style_border_color(this->stopPanel, DisplayTheme::warning(), 0);
    lv_obj_set_style_border_width(this->stopPanel, 1, 0);
    lv_obj_set_style_pad_all(this->stopPanel, 14, 0);
    lv_obj_remove_flag(this->stopPanel, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(this->stopPanel, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_flex_flow(this->stopPanel, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(this->stopPanel, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_add_flag(this->stopPanel, LV_OBJ_FLAG_HIDDEN);

    constexpr int32_t Width = 400;
    ResultLayout::createText(this->stopPanel, FirmwareI18n::Message::StopsAutomaticallyIn, &attractap_font_montserrat_latin1_20,
                             DisplayTheme::warning(), 1, Width);
    this->stopCountdown = lv_label_create(this->stopPanel);
    lv_obj_set_style_text_font(this->stopCountdown, &attractap_font_montserrat_digits_88, 0);
    lv_obj_set_style_text_color(this->stopCountdown, DisplayTheme::text(), 0);
    this->stopClock = ResultLayout::createText(this->stopPanel, FirmwareI18n::Text(), &attractap_font_montserrat_latin1_20,
                                               DisplayTheme::warning(), 1, Width);

    this->stopMaximum = lv_obj_create(this->screen);
    lv_obj_remove_style_all(this->stopMaximum);
    lv_obj_set_size(this->stopMaximum, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_align(this->stopMaximum, LV_ALIGN_BOTTOM_MID, 0, -78);
    lv_obj_set_style_radius(this->stopMaximum, DisplayTheme::Radius, 0);
    lv_obj_set_style_bg_color(this->stopMaximum, DisplayTheme::surface(), 0);
    lv_obj_set_style_bg_opa(this->stopMaximum, LV_OPA_90, 0);
    lv_obj_set_style_pad_all(this->stopMaximum, 10, 0);
    lv_obj_remove_flag(this->stopMaximum, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(this->stopMaximum, LV_OBJ_FLAG_SCROLLABLE);
    ResultLayout::createText(this->stopMaximum, FirmwareI18n::Message::CannotExtendMaximum, &attractap_font_montserrat_latin1_16,
                             DisplayTheme::text(), 2, 420);
    lv_obj_add_flag(this->stopMaximum, LV_OBJ_FLAG_HIDDEN);
}

const API::ActiveSession *Lockscreen::stoppingSession() const
{
    const uint32_t now = millis();
    const API::ActiveSession *result = nullptr;
    for (const auto &session : this->occupancySessions)
        if (session.deadline.isDue(now) && (!result || session.deadline.before(result->deadline, now))) result = &session;
    return result;
}

void Lockscreen::updateStopPanel()
{
    if (!this->stopPanel) return;
    const auto *session = this->stoppingSession();
    const uint32_t usageId = session ? session->id : 0;
    if (usageId != this->stoppingUsageId)
    {
        this->stoppingUsageId = usageId;
        lv_obj_set_flag(this->stopPanel, LV_OBJ_FLAG_HIDDEN, !session);
        // The clock gives way to the panel (and comes back), and the usage line takes or drops the warning colour.
        this->shownClockMinute = -2;
        this->updateWallClock();
        this->updateUsageInfo();
    }
    const uint32_t now = millis();
    const bool maximum = session && session->deadline.maximumReached(now);
    if (lv_obj_has_flag(this->stopMaximum, LV_OBJ_FLAG_HIDDEN) == maximum) lv_obj_set_flag(this->stopMaximum, LV_OBJ_FLAG_HIDDEN, !maximum);
    setLabelTextIfChanged(this->cardPromptText, !session  ? FirmwareI18n::Message::TapRfidCard
                                                : maximum ? FirmwareI18n::Message::TapNfcCard
                                                          : FirmwareI18n::Message::TapCardToExtend);
    if (!session) return;
    SessionText::setCountdown(this->stopCountdown, session->deadline.remaining(now));
    // On a shared machine the usage line lists everybody, so the panel says whose session it is.
    const bool named = this->multiSession, timed = session->deadline.epoch != 0;
    const auto who = SessionText::name(SessionOccupancy::detail::oneLine(session->shownName()));
    setLabelTextIfChanged(this->stopClock, named && timed ? FirmwareI18n::Text::format(FirmwareI18n::Message::AtClockBy, {SessionText::clock(session->deadline), who})
                                           : timed        ? FirmwareI18n::Text::format(FirmwareI18n::Message::AtClock, {SessionText::clock(session->deadline)})
                                           : named        ? who
                                                          : FirmwareI18n::Text());
}
