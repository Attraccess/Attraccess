#pragma once

#include "managePage.hpp"

// A long text to read: the full reason of a maintenance, or one problem report with its actions pinned below it.
class ManageTextScreen : public ManagePage
{
public:
    struct Button
    {
        FirmwareI18n::Text label; // empty: no button
        std::function<void()> onTap;
    };
    struct Config
    {
        FirmwareI18n::Text title;
        std::string resourceName;
        std::function<void()> onBack;
        FirmwareI18n::Text meta; // one muted line above the text
        std::string text;
        FirmwareI18n::Text note; // amber box above the buttons
        Button secondary, primary;
        // Until the text is there, and when it could not be loaded.
        FirmwareI18n::Text loading, failure;
        std::function<void()> onRetry;
    };

    std::string getName() override { return "ManageTextScreen"; }
    void configure(Config config);
    void showLoading(Config config); // `loading` instead of the text
    void showFailure();

protected:
    void build() override;
    FirmwareI18n::Text title() const override { return config.title; }
    FirmwareI18n::Text subtitle() const override;
    void goBack() override;

private:
    enum class Shown { Loading, Failure, Text };
    Config config;
    Shown shown = Shown::Text;

    void buildText();
    void buildButtons();
    void show(Config config, Shown shown);
};
