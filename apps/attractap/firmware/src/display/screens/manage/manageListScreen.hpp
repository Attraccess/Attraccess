#pragma once

#include <vector>

#include "managePage.hpp"

// A list to pick from behind "Manage": the problem reports, or which maintenance to finish. It also shows what
// happens while the list is loading, could not be loaded or is empty.
class ManageListScreen : public ManagePage
{
public:
    // As many rows as fit with the page buttons below them.
    static constexpr size_t RowsPerPage = 4;

    struct Row
    {
        FirmwareI18n::Text title;  // one line
        FirmwareI18n::Text detail; // one muted line below
        std::function<void()> onTap;
    };
    struct Config
    {
        FirmwareI18n::Text title;
        std::string resourceName;
        std::function<void()> onBack;
        FirmwareI18n::Text loading, failure, empty;
        std::function<void()> onRetry;
        // Only for a list with pages.
        std::function<void(uint32_t)> onPage;
    };

    std::string getName() override { return "ManageListScreen"; }
    void configure(Config config); // starts with the loading notice
    void showRows(std::vector<Row> rows, uint32_t page = 1, uint32_t pages = 1);
    void showFailure();

protected:
    void build() override;
    FirmwareI18n::Text title() const override { return config.title; }
    FirmwareI18n::Text subtitle() const override;
    void goBack() override;

private:
    enum class Shown { Loading, Failure, Rows };
    Config config;
    Shown shown = Shown::Loading;
    std::vector<Row> rows;
    uint32_t page = 1;
    uint32_t pages = 1;

    void addRow(size_t index);
    void addPager();
    void changePage(int32_t by);
};
