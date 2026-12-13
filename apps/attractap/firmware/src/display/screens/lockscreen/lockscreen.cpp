#include "state/state.hpp"
#include "display/i18n.hpp"
#include "lockscreen.hpp"
#include "../../shared/resourcePicture.hpp"
#include "../../fonts/attractap_fonts.hpp"
#include "../../theme.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/maintenanceCard.hpp"
#include "../../shared/maintenanceText.hpp"
#include "../../shared/wallClockText.hpp"
#include "../../shared/sessionOccupancy.hpp"
#include "../../shared/sessionText.hpp"
#include "../../images/lockscreen_background_image.hpp"
#include "../../ui/ui_builder.hpp"
#include "../../ui/ui_slots.hpp"
#include "../../../platform.hpp"
#include "../../../text/utf8_copy.hpp"
#include <string>

#include <cstring>

void Lockscreen::init()
{
    if (this->screen)
    {
        return;
    }
    this->screen = lv_obj_create(NULL);
    lv_obj_remove_flag(this->screen, LV_OBJ_FLAG_SCROLLABLE);
    DisplayTheme::applyScreen(this->screen);
    lv_obj_set_style_pad_all(this->screen, 20, 0);
    lv_obj_set_style_bg_image_src(this->screen, &lockscreen_background_image, LV_PART_MAIN);
    // First children, so everything made later is drawn over the picture and its shade.
    this->picture = ResourcePicture::createBackdrop(this->screen, -20, -20);
    ResourcePicture::createLockShades(this->screen, 20, this->pictureShades);
    for (auto *band : this->pictureShades) lv_obj_add_flag(band, LV_OBJ_FLAG_HIDDEN);

    lv_obj_t *label = lv_label_create(this->screen);
    this->signInPromptLabel = label;
    lv_obj_set_width(label, LV_SIZE_CONTENT);
    lv_obj_set_height(label, LV_SIZE_CONTENT);
    lv_obj_set_x(label, 12);
    lv_obj_set_y(label, -57);
    lv_obj_set_align(label, LV_ALIGN_CENTER);
    this->renderedLanguage = State::getActiveLanguage();
    FirmwareI18n::setLabel(label, FirmwareI18n::Message::TapYourNfcCardTagToSignIn);
    lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_AUTO, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_text_font(label, &lv_font_montserrat_32, LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_text_color(label, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);

    lv_obj_t *header = lv_obj_create(this->screen);
    lv_obj_remove_style_all(header);
    lv_obj_set_width(header, lv_pct(100));
    lv_obj_set_height(header, 46);
    lv_obj_set_align(header, LV_ALIGN_TOP_LEFT);
    lv_obj_set_flex_flow(header, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(header, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START);
    lv_obj_remove_flag(header, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(header, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_pad_column(header, 12, 0);
    ReaderHeader::createBackButton(header, [](lv_event_t *event) {
        auto *self = static_cast<Lockscreen *>(lv_event_get_user_data(event));
        if (!self->authenticating && self->backCallback) self->backCallback();
    }, this);

    lv_obj_t *logo = lv_image_create(header);
    lv_image_set_src(logo, &logo_40h);
    lv_obj_set_width(logo, LV_SIZE_CONTENT);
    lv_obj_set_height(logo, LV_SIZE_CONTENT);
    lv_obj_set_align(logo, LV_ALIGN_CENTER);
    lv_obj_add_flag(logo, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(logo, LV_OBJ_FLAG_SCROLLABLE);
    lv_image_set_scale(logo, 200);

    lv_obj_t *resourceInfo = lv_obj_create(header);
    lv_obj_remove_style_all(resourceInfo);
    lv_obj_set_width(resourceInfo, 0);
    lv_obj_set_flex_grow(resourceInfo, 1);
    lv_obj_set_height(resourceInfo, 46);
    lv_obj_set_align(resourceInfo, LV_ALIGN_CENTER);
    lv_obj_set_flex_flow(resourceInfo, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(resourceInfo, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_START);
    lv_obj_remove_flag(resourceInfo, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(resourceInfo, LV_OBJ_FLAG_SCROLLABLE);

    this->resourceNameLabel = lv_label_create(resourceInfo);
    lv_obj_set_width(this->resourceNameLabel, lv_pct(100));
    lv_obj_set_style_pad_right(this->resourceNameLabel, 76, 0);
    lv_label_set_long_mode(this->resourceNameLabel, LV_LABEL_LONG_DOT);
    // One line each: a long name is cut with dots instead of wrapping into the usage line.
    lv_obj_set_height(this->resourceNameLabel, lv_font_get_line_height(&attractap_font_montserrat_latin1_18));
    lv_obj_set_align(this->resourceNameLabel, LV_ALIGN_CENTER);
    FirmwareI18n::setLabel(this->resourceNameLabel, FirmwareI18n::Text::literal("???") /* i18n-data: Language-neutral numeric placeholder or close-control mark. */);
    lv_obj_set_style_text_color(this->resourceNameLabel, DisplayTheme::text(), LV_PART_MAIN | LV_STATE_DEFAULT);
    lv_obj_set_style_text_font(this->resourceNameLabel, &attractap_font_montserrat_latin1_18, LV_PART_MAIN | LV_STATE_DEFAULT);


    this->usageInfoLabel = lv_label_create(resourceInfo);
    lv_obj_set_width(this->usageInfoLabel, lv_pct(100));
    // Clear of the network badge, like the name above.
    lv_obj_set_style_pad_right(this->usageInfoLabel, 60, 0);
    lv_label_set_long_mode(this->usageInfoLabel, LV_LABEL_LONG_DOT);
    lv_obj_set_height(this->usageInfoLabel, lv_font_get_line_height(&attractap_font_montserrat_latin1_14));
    lv_obj_set_align(this->usageInfoLabel, LV_ALIGN_CENTER);
    FirmwareI18n::setLabel(this->usageInfoLabel, FirmwareI18n::Text::literal("???") /* i18n-data: Language-neutral numeric placeholder or close-control mark. */);
    lv_obj_set_style_text_font(this->usageInfoLabel, &attractap_font_montserrat_latin1_14, LV_PART_MAIN | LV_STATE_DEFAULT);

    this->initWallClock();
    // Cached screens can return without resource updates or a loop tick.
    // Refresh at activation so the first rendered frame has the current time.
    lv_obj_add_event_cb(this->screen, [](lv_event_t *event) {
        auto *self = static_cast<Lockscreen *>(lv_event_get_user_data(event));
        self->updateWallClock();
        self->updateStopPanel();
        // Before the first frame: the unload put the picture away, and it may have been replaced meanwhile.
        if (ResourcePicture::generation() != self->shownPictures) self->refreshPicture();
    }, LV_EVENT_SCREEN_LOAD_START, this);
    // The screen stays loaded when another one is shown, but its loop stops: the picture may be dropped and freed
    // meanwhile, so it is not kept referenced. Not in onScreenLeave(): the router calls that for a transition to this
    // same screen too, which LVGL does not carry out (no unload, no load) and which must not blank the picture.
    lv_obj_add_event_cb(this->screen, [](lv_event_t *event) {
        static_cast<Lockscreen *>(lv_event_get_user_data(event))->releasePicture();
    }, LV_EVENT_SCREEN_UNLOAD_START, this);

    lv_obj_update_layout(this->screen);
    this->updateUsageInfo();
    this->updateWallClock();
}

// Once the time is known, the idle lockscreen doubles as a wall clock and the
// sign-in sentence shrinks to a prompt at the bottom. Until then it stays as is.
void Lockscreen::initWallClock()
{
    this->clockContainer = lv_obj_create(this->screen);
    lv_obj_remove_style_all(this->clockContainer);
    lv_obj_set_size(this->clockContainer, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
    lv_obj_align(this->clockContainer, LV_ALIGN_TOP_MID, 0, 52);
    lv_obj_set_flex_flow(this->clockContainer, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(this->clockContainer, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(this->clockContainer, -4, 0);
    lv_obj_remove_flag(this->clockContainer, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_remove_flag(this->clockContainer, LV_OBJ_FLAG_SCROLLABLE);

    this->clockTimeLabel = lv_label_create(this->clockContainer);
    lv_obj_set_style_text_font(this->clockTimeLabel, &attractap_font_montserrat_digits_88, 0);
    lv_obj_set_style_text_color(this->clockTimeLabel, DisplayTheme::text(), 0);

    this->clockDateLabel = lv_label_create(this->clockContainer);
    lv_obj_set_style_text_font(this->clockDateLabel, &attractap_font_montserrat_latin1_20, 0);
    lv_obj_set_style_text_color(this->clockDateLabel, DisplayTheme::muted(), 0);

    this->cardPrompt = SessionText::createCardPrompt(this->screen, FirmwareI18n::Message::TapRfidCard);
    this->cardPromptText = lv_obj_get_child(this->cardPrompt, 1);
    lv_obj_align(this->cardPrompt, LV_ALIGN_BOTTOM_MID, 0, -14);

    this->createStopPanel();
    this->shownClockMinute = -2;
}

void Lockscreen::updateWallClock()
{
    if (!this->clockContainer)
    {
        return;
    }
    const auto now = WallClock::now();
    const auto minute = WallClockText::minuteKey(now);
    if (minute == this->shownClockMinute)
    {
        return;
    }
    this->shownClockMinute = minute;

    const bool stopping = this->stoppingUsageId != 0;
    lv_obj_set_flag(this->signInPromptLabel, LV_OBJ_FLAG_HIDDEN, now.valid || stopping);
    lv_obj_set_flag(this->clockContainer, LV_OBJ_FLAG_HIDDEN, !now.valid || stopping);
    lv_obj_set_flag(this->cardPrompt, LV_OBJ_FLAG_HIDDEN, !now.valid && !stopping);
    this->updateUsageInfo(); // a maintenance becomes overdue
    if (!now.valid)
    {
        return;
    }
    FirmwareI18n::setDynamicLabel(this->clockTimeLabel, WallClockText::clock(now).c_str()) /* i18n-data: Numeric wall-clock time; date words and prompt use catalog messages. */;
    FirmwareI18n::setLabel(this->clockDateLabel, FirmwareI18n::Text::format(
        FirmwareI18n::Message::ClockDayDate, {WallClockText::weekday(now), WallClockText::date(now, false)}));
}

lv_obj_t *Lockscreen::getScreen()
{
    return this->screen;
}


// The picture of the resource replaces the background only when there is one and it is downloaded.
void Lockscreen::refreshPicture()
{
    if (!this->screen || !this->picture) return;
    this->shownPictures = ResourcePicture::generation();
    this->showPicture(this->resourceId ? ResourcePicture::get(this->resourceId, ResourcePicture::Variant::Background) : nullptr);
}

void Lockscreen::showPicture(const lv_image_dsc_t *image)
{
    if (image)
    {
        lv_image_set_src(this->picture, image);
        lv_obj_remove_flag(this->picture, LV_OBJ_FLAG_HIDDEN);
    }
    else lv_obj_add_flag(this->picture, LV_OBJ_FLAG_HIDDEN);
    for (auto *band : this->pictureShades) lv_obj_set_flag(band, LV_OBJ_FLAG_HIDDEN, !image);
    // The built-in background stays exactly as it was when there is no picture.
    lv_obj_set_style_bg_image_opa(this->screen, image ? LV_OPA_TRANSP : LV_OPA_COVER, LV_PART_MAIN);
    // Over a picture the muted date would sink into it: it takes the clock's colour.
    if (this->clockDateLabel)
        lv_obj_set_style_text_color(this->clockDateLabel, image ? DisplayTheme::text() : DisplayTheme::muted(), 0);
    this->pictureShown = image != nullptr;
}

void Lockscreen::loop()
{
    if (this->resourceId) ResourcePicture::want(this->resourceId, ResourcePicture::Variant::Background);
    if (ResourcePicture::generation() != this->shownPictures) this->refreshPicture();
    const std::string language = State::getActiveLanguage();
    if (this->signInPromptLabel && language != this->renderedLanguage)
    {
        this->renderedLanguage = language;
        FirmwareI18n::setLabel(this->signInPromptLabel, FirmwareI18n::Message::TapYourNfcCardTagToSignIn);
        // This screen remains alive across authentication transitions. Refresh
        // its status as well as the prompt when the active locale changes.
        this->pluginStamp = 0; // rebuild the plugin status too
        this->updateUsageInfo();
    }
    this->updateWallClock();
    this->updateStopPanel();
    const uint32_t now = millis();
    if (now - this->pluginPolledAt >= 500)
    {
        this->pluginPolledAt = now;
        this->patchPluginStatus();
    }
}

std::string Lockscreen::getName()
{
    return "Lockscreen";
}

void Lockscreen::setResourceName(const char *resourceName)
{
    strlcpy(this->resourceName, resourceName, API::MAX_RESOURCE_NAME_LEN);
    this->resourceName[API::MAX_RESOURCE_NAME_LEN - 1] = '\0';

    this->updateUsageInfo();
}

void Lockscreen::storeUsage(bool hasActiveUsage, const char *username, API::ResourceStatus status)
{
    if (hasActiveUsage)
    {
        copyUtf8(this->username, username, sizeof(this->username));
    }
    this->hasActiveUsage = hasActiveUsage;
    this->status = status;
}

void Lockscreen::setUsageInfo(bool hasActiveUsage, const char *username, bool isUnderMaintenance, bool isHealthy)
{
    this->storeUsage(hasActiveUsage, username, API::deriveResourceStatus(isUnderMaintenance, !isHealthy, hasActiveUsage));
    this->multiSession = false;
    this->occupancySessions.clear();
    this->maintenance = {};

    this->updateUsageInfo();
    // Resource details are applied before navigating to this cached screen.
    // Refresh now so its first frame does not wait for the next loop tick.
    this->updateWallClock();
}

void Lockscreen::setUsageInfo(const API::ResourceBrief &resource)
{
    if (resource.id != this->resourceId) this->pluginStamp = 0;
    this->resourceId = resource.id;
    this->refreshPicture(); // the picture is asked for by loop(), which runs while the lock screen is on show
    this->storeUsage(resource.hasActiveUsage,
                    resource.activeUserDisplayName[0] != '\0' ? resource.activeUserDisplayName : resource.activeUser,
                    API::statusOf(resource));
    this->maintenance = resource.maintenance;
    this->multiSession = resource.isMultiSession();
    if (this->multiSession)
    {
        this->occupancyActiveCount = resource.activeSessionCount;
        this->occupancyLimit = resource.maxParallelSessions;
    }
    this->occupancySessions = resource.activeSessions;
    this->updateUsageInfo();
    this->updateWallClock();
    this->updateStopPanel();
}

void Lockscreen::updateUsageInfo()
{
    if (!this->resourceNameLabel || !this->usageInfoLabel)
    {
        return;
    }

    // Resource names come from the server and must not be treated as catalog
    // keys. The label starts with a localized placeholder, so clear that
    // registration before replacing it with server supplied text.
    FirmwareI18n::setDynamicLabel(this->resourceNameLabel, this->resourceName) /* i18n-data: Supplied cardholder or resource name (including the neutral empty-name display); preserve exact contents. */;

    // The server's one status rule, as on the resource list row, the web badges and SCADA:
    // maintenance > out of order > in use > available.
    const bool blocked = this->status == API::ResourceStatus::Maintenance || this->status == API::ResourceStatus::OutOfOrder;
    auto occupancyText = FirmwareI18n::Text();
    if (this->multiSession && !blocked)
    {
        // Names of the users when the server sent them, else the plain count. The reader is signed out here.
        occupancyText = SessionOccupancy::usersCaption(this->occupancySessions, this->occupancyActiveCount, this->occupancyLimit, 0,
                                                       this->usageInfoLabel);
    }
    if (this->status == API::ResourceStatus::Maintenance)
    {
        FirmwareI18n::setLabel(this->usageInfoLabel, this->maintenance.count
                                                           ? MaintenanceText::statusLineFor(this->maintenance, this->usageInfoLabel)
                                                           : FirmwareI18n::Text(FirmwareI18n::Message::UnderMaintenance));
        lv_obj_set_style_text_color(this->usageInfoLabel, DisplayTheme::warning(), LV_PART_MAIN | LV_STATE_DEFAULT);
    }
    else if (this->status == API::ResourceStatus::OutOfOrder)
    {
        FirmwareI18n::setLabel(this->usageInfoLabel, FirmwareI18n::Message::OutOfOrder);
        lv_obj_set_style_text_color(this->usageInfoLabel, DisplayTheme::danger(), LV_PART_MAIN | LV_STATE_DEFAULT);
    }
    else if (!occupancyText.empty())
    {
        FirmwareI18n::setLabel(this->usageInfoLabel, occupancyText);
        lv_obj_set_style_text_color(this->usageInfoLabel,
                                    SessionOccupancy::color(SessionOccupancy::level(this->occupancyActiveCount, this->occupancyLimit)),
                                    LV_PART_MAIN | LV_STATE_DEFAULT);
    }
    else if (!this->multiSession && this->hasActiveUsage)
    {
        const auto usageText = FirmwareI18n::Text::format(FirmwareI18n::Message::InUseBy, {FirmwareI18n::Text::literal(this->username) /* i18n-data: Supplied cardholder or resource name (including the neutral empty-name display); preserve exact contents. */});
        FirmwareI18n::setLabel(this->usageInfoLabel, usageText);
        lv_obj_set_style_text_color(this->usageInfoLabel, this->stoppingUsageId ? DisplayTheme::warning() : DisplayTheme::danger(),
                                    LV_PART_MAIN | LV_STATE_DEFAULT);
    }
    else
    {
        FirmwareI18n::setLabel(this->usageInfoLabel, FirmwareI18n::Message::Available);
        lv_obj_set_style_text_color(this->usageInfoLabel, DisplayTheme::success(), LV_PART_MAIN | LV_STATE_DEFAULT);
    }
    this->updateMaintenanceCard();
    // Core status always wins: a plugin only replaces "Available". An unchanged plugin status stays as built.
    this->coreStatusShown = blocked || !occupancyText.empty() || (!this->multiSession && this->hasActiveUsage);
    this->patchPluginStatus();
}

void Lockscreen::updateMaintenanceCard()
{
    // The panel of a session that stops soon takes the place; the usage line still names the maintenance.
    const bool shown = this->status == API::ResourceStatus::Maintenance && this->maintenance.count > 0 && !this->stoppingUsageId;
    const std::string contents = shown ? MaintenanceCard::contents(this->maintenance) : std::string();
    if (contents != this->maintenanceCardShown)
    {
        if (this->maintenanceCard) lv_obj_delete(this->maintenanceCard);
        this->maintenanceCard = shown ? MaintenanceCard::create(this->screen, this->maintenance, 2, false) : nullptr;
        this->maintenanceCardShown = contents;
        // The progress of a card check covers it too.
        if (this->maintenanceCard) lv_obj_move_to_index(this->maintenanceCard, 0);
    }
    // Below the clock, or below the sign-in sentence that stands there while the time is unknown.
    if (this->maintenanceCard)
        lv_obj_align(this->maintenanceCard, LV_ALIGN_TOP_MID, 0, (WallClock::now().valid ? 212 : 260) - lv_obj_get_style_pad_top(this->screen, LV_PART_MAIN));
}

// Same rule as the resource list row: one text or badge from the plugin replaces the core line "Available"; it
// falls back to the core text as soon as the contribution is gone or expired.
void Lockscreen::patchPluginStatus()
{
    if (!this->usageInfoLabel) return;
    lv_obj_t *built = nullptr;
    uint32_t stamp = 0;
    bool expired = false;
    if (!this->coreStatusShown && !this->pluginStatusHeld && this->resourceId != 0)
    {
        const uint32_t now = millis();
        expired = ui::slotCache().expire(now) > 0;
        ui::slotCache().forEach(this->resourceId, ui::SlotId::ListRowStatus, [&](const ui::SlotRecord &rec) {
            if (built) return; // one text or badge
            stamp = rec.stamp;
            if (this->pluginStatus && stamp == this->pluginStamp) { built = this->pluginStatus; return; }
            built = ui::buildRecord(lv_obj_get_parent(this->usageInfoLabel), rec, now, false);
        });
    }
    if (!built || built != this->pluginStatus)
    {
        if (this->pluginStatus) lv_obj_delete(this->pluginStatus);
        this->pluginStatus = built;
        this->pluginStamp = stamp;
        lv_obj_set_flag(this->usageInfoLabel, LV_OBJ_FLAG_HIDDEN, built != nullptr);
    }
    // An expiry found here is gone for the shared 1 Hz timer: pass it on, so the other screens rebuild as well.
    // Their refresh calls this again, which then finds nothing left to expire.
    if (expired) ui::notifySlotsExpired();
}

void Lockscreen::onScreenLeave()
{
    this->hideActionProgress();
}

// Another screen is shown: back to the built-in background. Coming back shows the picture again before the first
// frame (LV_EVENT_SCREEN_LOAD_START).
void Lockscreen::releasePicture()
{
    if (!this->screen || !this->picture) return;
    this->showPicture(nullptr);
    this->shownPictures = 0;
}

void Lockscreen::destroy()
{
    if (!this->screen)
    {
        return;
    }
    lv_obj_del(this->screen);
    this->screen = nullptr;
    overlay.detach();
    this->picture = nullptr;
    for (auto *&band : this->pictureShades) band = nullptr;
    this->pictureShown = false;
    this->resourceNameLabel = nullptr;
    this->usageInfoLabel = nullptr;
    this->signInPromptLabel = nullptr;
    this->clockContainer = nullptr;
    this->clockTimeLabel = nullptr;
    this->clockDateLabel = nullptr;
    this->cardPrompt = this->cardPromptText = nullptr;
    this->stopPanel = this->stopCountdown = this->stopClock = this->stopMaximum = nullptr;
    this->stoppingUsageId = 0;
    this->maintenanceCard = nullptr;
    this->maintenanceCardShown.clear();
    this->pluginStatus = nullptr;
    this->pluginStamp = 0;
}
