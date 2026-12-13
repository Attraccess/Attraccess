#include "introductionTargetScreen.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/headerButton.hpp"

using FirmwareI18n::Message;
using FirmwareI18n::Text;

void IntroductionTargetScreen::configure(Config next)
{
    config = std::move(next);
    if (screen) build();
}

void IntroductionTargetScreen::init()
{
    if (screen) return;
    screen = FlowPanel::createScreen();
    build();
}

void IntroductionTargetScreen::build()
{
    lv_obj_clean(screen);
    overlay.detach();
    rows.clear();
    const Text resource = FirmwareI18n::Text::literal(config.resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */;
    ReaderHeader::createFlowHeader(screen, [](lv_event_t *e) { call(e, &Config::onBack); }, this);
    FlowPanel::createTitle(screen, config.title, config.subtitle);

    if (!config.personName.empty())
    {
        lv_obj_t *person = FlowPanel::createPanel(screen);
        FlowPanel::createWrapped(person, Message::PersonToIntroduce, &attractap_font_montserrat_latin1_14, DisplayTheme::muted());
        lv_obj_t *name = ResultLayout::createText(person, FirmwareI18n::Text::literal(config.personName) /* i18n-data: Server-supplied display name; preserve exact contents. */,
                                                  &attractap_font_montserrat_latin1_28, DisplayTheme::text(), 2, lv_pct(100));
        lv_obj_set_style_text_align(name, LV_TEXT_ALIGN_LEFT, 0);
    }

    // Takes the free height and scrolls when there are many groups.
    lv_obj_t *targets = FlowPanel::createBox(screen, LV_FLEX_FLOW_COLUMN, 8);
    lv_obj_set_flex_grow(targets, 1);
    lv_obj_add_flag(targets, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_scroll_dir(targets, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(targets, LV_SCROLLBAR_MODE_AUTO);
    if (config.groups.empty())
    {
        lv_obj_t *panel = FlowPanel::createPanel(targets);
        FlowPanel::createWrapped(panel, Message::IntroductionFor, &attractap_font_montserrat_latin1_14, DisplayTheme::muted());
        lv_obj_t *name = ResultLayout::createText(panel, resource, &attractap_font_montserrat_latin1_18, DisplayTheme::text(), 2, lv_pct(100));
        lv_obj_set_style_text_align(name, LV_TEXT_ALIGN_LEFT, 0);
    }
    else
    {
        FlowPanel::createLine(targets, Message::IntroductionFor, &attractap_font_montserrat_latin1_16, DisplayTheme::muted());
        createRow(targets, 0, Text::format(Message::OnlyResource, {resource}), Text());
        for (const Group &group : config.groups)
            createRow(targets, group.id,
                      Text::format(Message::GroupNamed, {FirmwareI18n::Text::literal(group.name) /* i18n-data: Server-supplied group name; preserve exact contents. */}),
                      group.resourceCount == 1 ? Text(Message::OneResourceInGroup) : Text::format(Message::ResourceCountInGroup, {FirmwareI18n::Text::literal(std::to_string(group.resourceCount)) /* i18n-data: Language-neutral number. */}));
    }
    if (!config.note.empty())
        FlowPanel::createWrapped(FlowPanel::createPanel(targets), config.note, &attractap_font_montserrat_latin1_16, DisplayTheme::text());

    lv_obj_t *buttons = FlowPanel::createBox(screen, LV_FLEX_FLOW_ROW, 10);
    if (!config.secondaryLabel.empty())
    {
        lv_obj_t *secondary = FlowPanel::createWideButton(buttons, config.secondaryLabel, true,
                                                          [](lv_event_t *e) { call(e, &Config::onSecondary); }, this);
        lv_obj_set_flex_grow(secondary, 1);
    }
    lv_obj_t *primary = FlowPanel::createWideButton(buttons, config.primaryLabel, false, [](lv_event_t *e) {
        auto *self = static_cast<IntroductionTargetScreen *>(lv_event_get_user_data(e));
        const auto run = self->config.onPrimary;
        if (run) run(self->config.selectedGroupId);
    }, this);
    lv_obj_set_flex_grow(primary, 2);
    select(config.selectedGroupId);
    lv_obj_update_layout(screen);
    // Of many groups the chosen one may be further down.
    for (const Row &row : rows)
        if (row.groupId == config.selectedGroupId) lv_obj_scroll_to_view(row.row, LV_ANIM_OFF);
}

void IntroductionTargetScreen::createRow(lv_obj_t *parent, uint32_t groupId, const Text &text, const Text &detail)
{
    Row row{groupId, FlowPanel::createPanel(parent, 0), nullptr, nullptr};
    lv_obj_set_height(row.row, 50);
    lv_obj_set_style_pad_hor(row.row, 12, 0);
    lv_obj_set_flex_flow(row.row, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(row.row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_column(row.row, 12, 0);
    lv_obj_add_flag(row.row, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_user_data(row.row, reinterpret_cast<void *>(static_cast<uintptr_t>(groupId)));
    lv_obj_add_event_cb(row.row, [](lv_event_t *e) {
        auto *target = static_cast<lv_obj_t *>(lv_event_get_current_target(e));
        static_cast<IntroductionTargetScreen *>(lv_event_get_user_data(e))
            ->select(static_cast<uint32_t>(reinterpret_cast<uintptr_t>(lv_obj_get_user_data(target))));
    }, LV_EVENT_CLICKED, this);

    row.box = lv_obj_create(row.row);
    lv_obj_remove_style_all(row.box);
    lv_obj_remove_flag(row.box, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_remove_flag(row.box, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_size(row.box, 26, 26);
    lv_obj_set_style_radius(row.box, 5, 0);
    lv_obj_set_style_border_width(row.box, 2, 0);
    row.check = lv_label_create(row.box);
    lv_obj_set_style_text_font(row.check, &lv_font_montserrat_16, 0);
    lv_obj_set_style_text_color(row.check, DisplayTheme::onPrimary(), 0);
    FirmwareI18n::setLabel(row.check, FirmwareI18n::Text::literal(LV_SYMBOL_OK) /* i18n-data: Language-neutral LVGL icon glyph. */);
    lv_obj_center(row.check);

    lv_obj_t *label = ScreenChrome::createOneLineLabel(row.row, 200, &attractap_font_montserrat_latin1_18);
    lv_obj_set_flex_grow(label, 1);
    if (!detail.empty())
    {
        lv_obj_t *count = lv_label_create(row.row);
        lv_obj_set_style_text_font(count, &attractap_font_montserrat_latin1_14, 0);
        lv_obj_set_style_text_color(count, DisplayTheme::muted(), 0);
        FirmwareI18n::setLabel(count, detail);
    }
    lv_obj_update_layout(row.row);
    FirmwareI18n::setLabel(label, text);
    rows.push_back(row);
}

void IntroductionTargetScreen::select(uint32_t groupId)
{
    config.selectedGroupId = groupId;
    for (const Row &row : rows)
    {
        const bool on = row.groupId == groupId;
        lv_obj_set_style_border_color(row.row, on ? DisplayTheme::primary() : DisplayTheme::border(), 0);
        lv_obj_set_style_border_color(row.box, on ? DisplayTheme::primary() : DisplayTheme::fieldBorder(), 0);
        lv_obj_set_style_bg_color(row.box, DisplayTheme::primary(), 0);
        lv_obj_set_style_bg_opa(row.box, on ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
        lv_obj_set_flag(row.check, LV_OBJ_FLAG_HIDDEN, !on);
    }
}

void IntroductionTargetScreen::showProgress(const Text &title, const Text &target)
{
    overlay.show(screen, title, target);
}

void IntroductionTargetScreen::call(lv_event_t *e, std::function<void()> Config::*callback)
{
    // A copy: the callback may leave or rebuild this screen.
    const auto run = static_cast<IntroductionTargetScreen *>(lv_event_get_user_data(e))->config.*callback;
    if (run) run();
}

void IntroductionTargetScreen::destroy()
{
    overlay.detach();
    if (screen) lv_obj_delete(screen);
    screen = nullptr;
    rows.clear();
}
