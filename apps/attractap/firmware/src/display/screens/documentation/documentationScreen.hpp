#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "../IScreen.hpp"
#include "../../../api/documentation_types.hpp"
#include "../../shared/actionOverlay.hpp"
#include "documentationBlocks.hpp"
#include "documentationPictures.hpp"

// The documentation of a resource (ATT-1568): the list of chapters, one page of a chapter at a time, and a QR code to
// read on with the phone. The application loads the pages and the pictures and decides which view shows.
class DocumentationScreen : public IScreen
{
public:
    struct Chapter
    {
        std::string title;
        uint32_t number = 0;
        uint32_t page = 0;
    };

    struct Actions
    {
        std::function<void()> onBack;
        // Opens the QR code of the whole documentation; empty: not offered.
        std::function<void()> onPhone;
        std::function<void(uint32_t page)> onPage;
        std::function<void()> onContents; // empty: there is no list of chapters
        std::function<void(uint32_t link)> onLink;
        std::function<void()> onFinish;
    };

    struct PageView
    {
        // Keeps the texts on screen alive.
        std::shared_ptr<const ApiDocumentation::DocumentationReply> reply;
        FirmwareI18n::Text title;
        uint32_t page = 0;
        uint32_t pageCount = 1;
        bool truncated = false; // the last page says that the document goes on
    };

    struct QrView
    {
        FirmwareI18n::Text title;
        FirmwareI18n::Text subtitle;
        std::string code;    // what the QR code holds
        std::string address; // what is written beside it
    };

    void init() override;
    void onScreenLeave() override {}
    void loop() override;
    lv_obj_t *getScreen() override { return screen; }
    std::string getName() override { return "DocumentationScreen"; }
    void destroy() override;
    bool parksOrigin() const override { return true; }

    void setActions(Actions next) { actions = std::move(next); }
    // Over whatever shows; before the first page that is only the title.
    void showLoading(const std::string &resourceName);
    void showContents(const std::string &resourceName, std::vector<Chapter> chapters);
    void showPage(PageView view);
    void showQr(QrView view);
    // Seconds until the sign-out, in an amber box over the bottom row; 0 hides it.
    void showSignOutWarning(uint32_t seconds);

    DocumentationPictures &chapterPictures() { return pictures; }
    size_t pictureCount() const { return pictures.shownCount(); }

private:
    enum class View { Empty, Contents, Page, Qr };
    static constexpr int32_t RowHeight = 50;
    static constexpr int32_t RowGap = 8;

    // A row of the chapter list; a long list reuses the few rows that fit the screen.
    struct Row
    {
        lv_obj_t *button;
        lv_obj_t *number;
        lv_obj_t *title;
    };

    lv_obj_t *screen = nullptr;
    lv_obj_t *scroller = nullptr;
    lv_obj_t *bottomRow = nullptr;
    lv_obj_t *warning = nullptr;
    lv_obj_t *warningLabel = nullptr;
    uint32_t warningSeconds = 0;
    ActionOverlay overlay;
    Actions actions;
    View view = View::Empty;
    std::string resourceName;
    std::vector<Chapter> chapters;
    std::vector<Row> rows;
    int32_t contentsScroll = 0;
    PageView pageView;
    QrView qrView;
    bool loading = false;
    DocumentationBlocks blocks;
    DocumentationPictures pictures;

    void clean();
    void build();
    void buildHeader(FirmwareI18n::Message back, bool phone);
    lv_obj_t *buildScroller();
    void buildContents();
    void buildPage();
    void buildBottomRow();
    void buildQr();
    void placeRows();
    static void call(lv_event_t *e, std::function<void()> Actions::*action);
};
