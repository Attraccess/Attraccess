#include "factsScreen.hpp"

#include "../../fonts/attractap_fonts.hpp"
#include "../../shared/flowPanel.hpp"
#include "../../shared/headerButton.hpp"
#include "../../shared/maintenanceCard.hpp"
#include "../../../state/state.hpp"

using FirmwareI18n::Text;

Text FactsScreen::subtitle() const
{
    return Text::literal(config.resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */;
}

void FactsScreen::goBack()
{
    if (const auto callback = config.onBack) callback();
}

void FactsScreen::show(Config next)
{
    config = std::move(next);
    if (shown == contents()) return;
    shown = contents();
    rebuild();
}

void FactsScreen::destroy()
{
    ManagePage::destroy();
    // The next visit starts at the top.
    scrolledTo = 0;
    shown.clear();
}

void FactsScreen::forget()
{
    if (scroller) scrolledTo = lv_obj_get_scroll_y(scroller);
    scroller = nullptr;
}

std::string FactsScreen::contents() const
{
    const auto language = State::getActiveLanguage();
    std::string all = language + '\x1f' + config.resourceName;
    const auto add = [&](const Text &text) { all += '\x1f' + text.render(language); };
    add(config.title);
    for (const Section &section : config.sections)
    {
        all += '\x1e' + std::to_string(static_cast<int>(section.tone));
        for (const Text *text : {&section.title, &section.text, &section.note, &section.button}) add(*text);
        for (const Fact &fact : section.facts)
        {
            add(fact.caption);
            add(fact.value);
        }
    }
    add(config.footer);
    return all;
}

void FactsScreen::build()
{
    scroller = lv_obj_create(content);
    lv_obj_remove_style_all(scroller);
    lv_obj_set_size(scroller, lv_pct(100), 0);
    lv_obj_set_flex_grow(scroller, 1);
    lv_obj_set_flex_flow(scroller, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(scroller, 10, LV_PART_MAIN);
    lv_obj_set_scroll_dir(scroller, LV_DIR_VER);
    FlowPanel::styleScrollbar(scroller);
    for (const Section &section : config.sections) buildSection(section);
    if (!config.footer.empty()) FlowPanel::createWrapped(scroller, config.footer, &attractap_font_montserrat_latin1_16, DisplayTheme::muted());
    lv_obj_update_layout(scroller);
    if (lv_obj_get_scroll_bottom(scroller) > 0)
    {
        lv_obj_set_style_pad_right(scroller, 10, LV_PART_MAIN); // the scrollbar stands beside the cards
        lv_obj_update_layout(scroller);
    }
    lv_obj_scroll_to_y(scroller, scrolledTo, LV_ANIM_OFF);
}

void FactsScreen::buildSection(const Section &section)
{
    const bool neutral = section.tone == Tone::Neutral;
    const lv_color_t color = section.tone == Tone::Danger ? DisplayTheme::danger() : DisplayTheme::warning();
    lv_obj_t *card = neutral ? MaintenanceCard::createFrame(scroller, DisplayTheme::surface(), DisplayTheme::border())
                             : MaintenanceCard::createFrame(scroller, section.tone == Tone::Danger ? DisplayTheme::dangerSoft() : DisplayTheme::warningSoft(), color);
    lv_obj_set_width(card, lv_pct(100));
    lv_obj_set_style_pad_row(card, 8, LV_PART_MAIN);
    if (!section.title.empty())
    {
        if (neutral) FlowPanel::createWrapped(card, section.title, &attractap_font_montserrat_latin1_18, DisplayTheme::text());
        else MaintenanceCard::createTitle(card, section.title, color);
    }
    if (!section.text.empty()) FlowPanel::createWrapped(card, section.text, &attractap_font_montserrat_latin1_18, DisplayTheme::text());
    for (const Fact &fact : section.facts)
    {
        lv_obj_t *row = lv_obj_create(card);
        lv_obj_remove_style_all(row);
        lv_obj_set_size(row, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(row, LV_FLEX_FLOW_COLUMN);
        lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_remove_flag(row, LV_OBJ_FLAG_CLICKABLE);
        FlowPanel::createWrapped(row, fact.caption, &attractap_font_montserrat_latin1_14, DisplayTheme::muted());
        FlowPanel::createWrapped(row, fact.value, &attractap_font_montserrat_latin1_18, DisplayTheme::text());
    }
    if (!section.note.empty()) FlowPanel::createWrapped(card, section.note, &attractap_font_montserrat_latin1_16, DisplayTheme::muted());
    if (section.button.empty()) return;
    lv_obj_t *button = lv_button_create(card);
    DisplayTheme::secondaryButton(button);
    ReaderHeader::keepButtonInBounds(button);
    lv_obj_set_size(button, lv_pct(100), 50);
    lv_obj_set_style_margin_top(button, 4, LV_PART_MAIN);
    lv_obj_t *label = lv_label_create(button);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_18, LV_PART_MAIN);
    FirmwareI18n::setLabel(label, section.button);
    lv_obj_center(label);
    // The position, not the section: the sections are replaced while the page stays.
    lv_obj_set_user_data(button, reinterpret_cast<void *>(static_cast<uintptr_t>(&section - config.sections.data())));
    lv_obj_add_event_cb(button, [](lv_event_t *e) {
        auto *self = static_cast<FactsScreen *>(lv_event_get_user_data(e));
        const auto index = reinterpret_cast<uintptr_t>(lv_obj_get_user_data(lv_event_get_target_obj(e)));
        // A copy: the action may replace the sections or leave this screen.
        if (index >= self->config.sections.size()) return;
        if (const auto onTap = self->config.sections[index].onTap) onTap();
    }, LV_EVENT_CLICKED, this);
}
