// Reading a resource's documentation at the reader (ATT-1568): which view follows which answer.
// FEATURE: application-documentation

#include "documentation_flow.hpp"

#ifdef HAS_LVGL_DISPLAY
#include "../display/display.hpp"
#include "../platform.hpp"

using FirmwareI18n::Message;
using FirmwareI18n::Text;

namespace
{
std::string withoutScheme(const std::string &url)
{
    const size_t scheme = url.find("://");
    return scheme == std::string::npos ? url : url.substr(scheme + 3);
}
}

void DocumentationFlow::open(uint32_t id)
{
    const API::ResourceBrief *resource = host.flowResource(id);
    if (!resource || !resource->hasDocumentation) return;
    reset();
    resourceId = id;
    resourceName = resource->name;
    updateActions();
    request(ContentsPage);
    if (step == Step::Loading) Display::transitionToScreen(&Display::documentationScreen);
}

void DocumentationFlow::reset()
{
    finishLoading();
    step = Step::Idle;
    requestId = pictureRequestId = 0;
    version.clear();
    webUrl.clear();
    truncated = false;
    pages.clear();
    page.reset();
    pageIndex = 0;
}

void DocumentationFlow::leave()
{
    reset();
    host.leaveFlow();
}

void DocumentationFlow::request(int wanted)
{
    requestedPage = wanted;
    requestedAt = millis();
    step = Step::Loading;
    if (!paused) host.pauseSignOut();
    paused = true;
    Display::documentationScreen.showLoading(resourceName);
    requestId = api.requestDocumentation(resourceId, wanted, version);
    if (!requestId) fail(Message::NoServerAnswer, true);
}

void DocumentationFlow::finishLoading()
{
    requestId = 0;
    if (paused) host.resumeSignOut();
    paused = false;
}

void DocumentationFlow::fail(const Text &reason, bool retry)
{
    finishLoading();
    step = Step::Failed;
    beeper.errorBeep();
    host.restartSignOut();
    StatusScreen::Config config = StatusScreen::failure(Message::DocumentationNotLoaded, reason);
    if (retry)
    {
        config.secondaryLabel = Message::Back;
        config.onSecondary = [this] { backFromFailure(); };
        config.buttonLabel = Message::Retry;
        config.onButton = [this] {
            Display::transitionToScreen(&Display::documentationScreen);
            request(requestedPage);
        };
    }
    else config.onButton = [this] { leave(); };
    host.showFlowStatus(std::move(config));
}

// To what was on screen before: the page whose "Next" failed, or the chapters.
void DocumentationFlow::backFromFailure()
{
    if (!page && chapterCount() <= 1) return leave();
    host.restartSignOut();
    Display::transitionToScreen(&Display::documentationScreen);
    if (page) showPage();
    else showContents();
}

void DocumentationFlow::onReply(const std::shared_ptr<const API::DocumentationReply> &reply)
{
    if (step != Step::Loading || !requestId || reply->requestId != requestId) return;
    if (reply->error == "DOCUMENTATION_CHANGED" || reply->error == "PAGE_NOT_FOUND")
    {
        // Edited while it was read: from the beginning, with the new text.
        if (requestedPage == ContentsPage) return fail(Message::PleaseTryAgain, true);
        version.clear();
        pages.clear();
        page.reset();
        return request(ContentsPage);
    }
    if (reply->error == "NO_DOCUMENTATION" || reply->error == "RESOURCE_NOT_FOUND" || reply->error == "RESOURCE_NOT_ASSOCIATED_WITH_READER")
        return fail(Message::DocumentationGone, false);
    if (!reply->error.empty()) return fail(Message::PleaseTryAgain, true);

    const JsonObjectConst payload = reply->payload.as<JsonObjectConst>();
    finishLoading();
    host.restartSignOut();
    webUrl = payload["webUrl"] | "";
    if (strcmp(payload["kind"] | "", "url") == 0)
    {
        // Web pages and PDFs are for the phone.
        const std::string code = payload["qrUrl"] | "";
        const std::string address = code.empty() ? payload["url"] | "" : code.c_str();
        // A single page that is too much for the reader: the other chapters are still there.
        beforeQr = chapterCount() > 1 ? Step::Contents : Step::Idle;
        return showQr({Message::Documentation, FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */,
                       code, withoutScheme(address)});
    }
    version = payload["version"] | "";
    truncated = payload["truncated"] | false;
    if (payload["pages"].is<JsonArrayConst>())
    {
        pages.clear();
        for (JsonObjectConst entry : payload["pages"].as<JsonArrayConst>())
            pages.push_back({entry["title"] | "", entry["chapter"] | 0u, entry["part"] | 1u});
    }
    updateActions();
    if (payload["page"].is<uint32_t>())
    {
        pageIndex = payload["page"].as<uint32_t>();
        page = reply;
        return showPage();
    }
    if (pages.empty()) return fail(Message::DocumentationGone, false);
    if (chapterCount() == 1) return request(0); // nothing to choose from
    showContents();
}

uint32_t DocumentationFlow::chapterCount() const { return pages.empty() ? 0 : pages.back().chapter; }

void DocumentationFlow::updateActions()
{
    DocumentationScreen::Actions actions;
    actions.onBack = [this] { back(); };
    if (!webUrl.empty()) actions.onPhone = [this] { showPhone(); };
    actions.onPage = [this](uint32_t next) { request(static_cast<int>(next)); };
    if (chapterCount() > 1) actions.onContents = [this] { showContents(); };
    actions.onLink = [this](uint32_t link) { showLink(link); };
    actions.onFinish = [this] { leave(); };
    Display::documentationScreen.setActions(std::move(actions));
}

void DocumentationFlow::showContents()
{
    step = Step::Contents;
    std::vector<DocumentationScreen::Chapter> chapters;
    for (size_t i = 0; i < pages.size(); ++i)
        if (pages[i].part == 1) chapters.push_back({pages[i].title, pages[i].chapter, static_cast<uint32_t>(i)});
    Display::documentationScreen.showContents(resourceName, std::move(chapters));
    page.reset();
}

void DocumentationFlow::showPage()
{
    step = Step::Page;
    pictureRequestId = 0;
    DocumentationScreen::PageView view;
    view.reply = page;
    view.page = pageIndex;
    view.pageCount = pages.size();
    view.truncated = truncated;
    const PageTitle title = pageIndex < pages.size() ? pages[pageIndex] : PageTitle();
    if (title.title.empty()) view.title = Message::Documentation;
    else
        view.title = FirmwareI18n::Text::literal((chapterCount() > 1 ? std::to_string(title.chapter) + ". " : "") + title.title) /* i18n-data: Chapter number and title of the documentation; preserve exact contents. */;
    Display::documentationScreen.showPage(std::move(view));
}

void DocumentationFlow::showPhone()
{
    showQr({Message::DocumentationOnThePhone, FirmwareI18n::Text::literal(resourceName) /* i18n-data: Server-supplied resource name; preserve exact contents. */,
            webUrl, withoutScheme(webUrl)});
}

void DocumentationFlow::showLink(uint32_t index)
{
    if (!page) return;
    const JsonObjectConst link = page->payload["links"][index];
    const std::string url = link["url"] | "";
    const std::string code = link["qrUrl"] | "";
    if (url.empty()) return;
    const std::string title = link["title"] | "";
    showQr({FirmwareI18n::Text::literal(title.empty() ? withoutScheme(url) : title) /* i18n-data: Text of a link in the documentation; preserve exact contents. */,
            Message::LinkFromDocumentation, code, withoutScheme(code.empty() ? url : code)});
}

void DocumentationFlow::showQr(DocumentationScreen::QrView view)
{
    if (step != Step::Loading) beforeQr = step;
    step = Step::Qr;
    Display::documentationScreen.showQr(std::move(view));
}

void DocumentationFlow::back()
{
    if (step == Step::Qr && beforeQr == Step::Page && page) return showPage();
    if ((step == Step::Qr && beforeQr == Step::Contents) || (step == Step::Page && chapterCount() > 1)) return showContents();
    leave();
}

void DocumentationFlow::onPicture(const std::shared_ptr<const API::DocumentationImageChunk> &piece)
{
    if (step != Step::Page || !pictureRequestId || piece->requestId != pictureRequestId) return;
    pictureRequestId = 0;
    auto &pictures = Display::documentationScreen.chapterPictures();
    if (piece->error.empty()) pictures.onPiece(pictureRequested, piece->offset, piece->size, piece->data);
    else pictures.onFailed(pictureRequested);
}

void DocumentationFlow::tick(uint32_t now)
{
    if (step == Step::Idle) return;
    if (!Display::isActive(step == Step::Failed ? static_cast<IScreen *>(&Display::statusScreen) : &Display::documentationScreen))
        return reset(); // another screen took over
    if (step == Step::Loading && now - requestedAt >= ReplyTimeoutMs)
    {
        logger.error("Documentation: no answer from the server");
        return fail(Message::NoServerAnswer, true);
    }
    if (step != Step::Page) return;
    auto &pictures = Display::documentationScreen.chapterPictures();
    if (pictureRequestId)
    {
        if (now - pictureRequestedAt < ReplyTimeoutMs) return;
        pictureRequestId = 0;
        pictures.onFailed(pictureRequested);
    }
    const auto wanted = pictures.wanted();
    if (!wanted) return;
    pictureRequested = wanted->image;
    pictureRequestedAt = now;
    pictureRequestId = api.requestDocumentationImage(resourceId, version, wanted->image, wanted->offset);
    if (!pictureRequestId) pictures.onFailed(pictureRequested);
}

void DocumentationFlow::onSignOutIn(uint32_t remainingMs)
{
    if (step == Step::Contents || step == Step::Page || step == Step::Qr)
        Display::documentationScreen.showSignOutWarning(remainingMs <= WarningMs ? (remainingMs + 999) / 1000 : 0);
}
#endif
