#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include "reader_flow_host.hpp"
#include "../beeper/beeper.hpp"
#include "../display/screens/documentation/documentationScreen.hpp"
#include "../logger/logger.hpp"

#ifdef HAS_LVGL_DISPLAY
// Reading the documentation of a resource (ATT-1568): asks the server for the chapters, one page at a time, and for
// the pictures near the visible part. Runs with the LVGL lock held.
class DocumentationFlow
{
public:
    DocumentationFlow(API &api, Beeper &beeper, Logger &logger, ReaderFlowHost &host)
        : api(api), beeper(beeper), logger(logger), host(host) {}

    void open(uint32_t resourceId);
    void onReply(const std::shared_ptr<const API::DocumentationReply> &reply);
    void onPicture(const std::shared_ptr<const API::DocumentationImageChunk> &piece);
    void tick(uint32_t now);
    void reset();
    // Reading takes longer than any other screen; an error is read at once.
    bool isReading() const { return step != Step::Idle && step != Step::Failed; }
    void onSignOutIn(uint32_t remainingMs);

private:
    enum class Step : uint8_t { Idle, Loading, Contents, Page, Qr, Failed };
    static constexpr uint32_t ReplyTimeoutMs = 20000;
    static constexpr uint32_t WarningMs = 15000;
    static constexpr int ContentsPage = -1;

    struct PageTitle
    {
        std::string title;
        uint32_t chapter = 0;
        uint32_t part = 1;
    };

    API &api;
    Beeper &beeper;
    Logger &logger;
    ReaderFlowHost &host;

    Step step = Step::Idle;
    Step beforeQr = Step::Idle;
    uint32_t resourceId = 0;
    std::string resourceName;
    std::string version;
    std::string webUrl;
    bool truncated = false;
    std::vector<PageTitle> pages;
    std::shared_ptr<const API::DocumentationReply> page; // the one on screen
    uint32_t pageIndex = 0;

    uint32_t requestId = 0;
    bool paused = false;
    uint32_t requestedAt = 0;
    int requestedPage = ContentsPage;
    uint32_t pictureRequestId = 0;
    uint32_t pictureRequestedAt = 0;
    uint32_t pictureRequested = 0;

    void request(int page);
    void finishLoading();
    void leave();
    void fail(const FirmwareI18n::Text &reason, bool retry);
    void backFromFailure();
    uint32_t chapterCount() const;
    void updateActions();
    void showContents();
    void showPage();
    void showPhone();
    void showLink(uint32_t link);
    void showQr(DocumentationScreen::QrView view);
    void back();
};
#endif
