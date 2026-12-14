#pragma once

#include "managePage.hpp"
#include "../../../api/maintenance_types.hpp"

#include <vector>

// Everything about one thing on the resource page, behind its card or a tile (ATT-1581): the maintenances and faults of
// a machine, or the consumption of the own session. Cards one below the other, which scroll. The application hands in
// the current facts again and again; the page is only drawn again when they say something else, and stays where it was
// scrolled to.
class FactsScreen : public ManagePage
{
public:
    enum class Tone : uint8_t { Neutral, Attention, Danger };
    struct Fact
    {
        FirmwareI18n::Text caption, value;
    };
    struct Section
    {
        Tone tone = Tone::Neutral;
        FirmwareI18n::Text title; // with a warning sign unless neutral; may be empty
        FirmwareI18n::Text text;
        std::vector<Fact> facts;
        FirmwareI18n::Text note; // muted, below the text and the facts
        FirmwareI18n::Text button; // empty: none
        std::function<void()> onTap;
    };
    struct Config
    {
        FirmwareI18n::Text title;
        std::string resourceName;
        std::function<void()> onBack;
        std::vector<Section> sections;
        FirmwareI18n::Text footer; // muted, below the last card
    };

    std::string getName() override { return "FactsScreen"; }
    void show(Config config);
    void destroy() override;

protected:
    void build() override;
    void forget() override;
    FirmwareI18n::Text title() const override { return config.title; }
    FirmwareI18n::Text subtitle() const override;
    void goBack() override;

private:
    Config config;
    std::string shown; // what the page says now
    lv_obj_t *scroller = nullptr;
    int32_t scrolledTo = 0;

    void buildSection(const Section &section);
    std::string contents() const;
};
