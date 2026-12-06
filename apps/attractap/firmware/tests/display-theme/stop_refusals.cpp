#include "render_harness.hpp"
#include "display/screens/status/statusScreen.hpp"

// ATT-1459: a refused stop shows translated text for every code the server sends, never a server sentence, and the
// project change forms carry one title that fits both choices. The title is one line of 24 px on every variant (all
// have a 480 px wide display): "Please complete before changing the project" (550 px) and "Bitte vor der
// Projektänderung ausfüllen" (484 px) do not fit its 448 px.
namespace {
// The label shows `text` whole: no dots from LV_LABEL_LONG_DOT and its width fits the label's content width.
void expectWholeOnOneLine(lv_obj_t *root, const std::string &text, const std::string &what)
{
    auto *line = requireObject(root, &lv_label_class, text.c_str());
    lv_obj_update_layout(line);
    lv_point_t size{};
    lv_text_get_size(&size, text.c_str(), lv_obj_get_style_text_font(line, LV_PART_MAIN), 0, 0, LV_COORD_MAX,
                     LV_TEXT_FLAG_NONE);
    expect(size.x <= lv_obj_get_content_width(line),
           what + " fits its label (" + std::to_string(size.x) + " of " +
               std::to_string(lv_obj_get_content_width(line)) + " px): " + text);
}

bool anyLabelContains(lv_obj_t *root, const std::string &part)
{
    if (lv_obj_check_type(root, &lv_label_class) && std::string(lv_label_get_text(root)).find(part) != std::string::npos)
        return true;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
        if (anyLabelContains(lv_obj_get_child(root, i), part)) return true;
    return false;
}
} // namespace

void testStopRefusalTexts()
{
    struct Case {
        const char *code;
        const char *en;
        const char *de;
    };
    const Case cases[] = {
        {"SESSION_CHANGE_IN_PROGRESS", "Session is being changed. Try again shortly.",
         "Sitzung wird geändert. Gleich erneut versuchen."},
        {"MachineBusyError", "Session is being changed. Try again shortly.",
         "Sitzung wird geändert. Gleich erneut versuchen."},
        {"SessionChangeInterruptedError", "Server restart, nothing recorded. Try again.",
         "Server-Neustart, nichts erfasst. Erneut versuchen."},
        {"SESSION_NOT_ACTIVE", "This session is no longer running.", "Diese Sitzung läuft nicht mehr."},
        {"NOT_ALLOWED_TO_END_SESSION", "You may not end this session.", "Sie dürfen diese Sitzung nicht beenden."},
        {"PROJECT_SWITCH_SESSION_CHANGED", "Your session was changed meanwhile.", "Ihre Sitzung wurde inzwischen geändert."},
    };
    for (const auto &c : cases) {
        const auto text = FirmwareI18n::knownReaderError(c.code);
        expect(!text.empty(), std::string("The reader knows ") + c.code);
        expect(text.render("en") == c.en, std::string(c.code) + " in English");
        expect(text.render("de") == c.de, std::string(c.code) + " in German");
    }
    // Unknown codes keep the general message.
    expect(FirmwareI18n::knownReaderError("STOP_FAILED").empty(), "STOP_FAILED has no text of its own");
    expect(FirmwareI18n::knownReaderError("No active session found").empty(), "A server sentence is not a known code");
}

void testGenericErrorDetail(Renderer &renderer)
{
    // Tokens are shown; sentences of older servers, long or non-ASCII strings are not.
    expect(StatusScreen::isShowableErrorCode("SESSION_CHANGE_IN_PROGRESS"), "A code is shown");
    expect(StatusScreen::isShowableErrorCode("MachineBusyError"), "A class name token is shown");
    expect(!StatusScreen::isShowableErrorCode(""), "No code, no detail line");
    expect(!StatusScreen::isShowableErrorCode("No active session found"), "A sentence is hidden");
    expect(!StatusScreen::isShowableErrorCode("A usage lifecycle operation is already in progress for this resource"),
           "A long sentence is hidden");
    expect(!StatusScreen::isShowableErrorCode("METER_SWITCH_FAILED:\tmeter"), "A tab counts as whitespace");
    expect(!StatusScreen::isShowableErrorCode(std::string(49, 'A')), "More than 48 bytes is hidden");
    expect(StatusScreen::isShowableErrorCode(std::string(48, 'A')), "48 bytes is shown");
    expect(!StatusScreen::isShowableErrorCode("Gerät"), "Non-ASCII text is hidden");

    expect(StatusScreen::generic(FirmwareI18n::Message::PleaseTryAgain, "You are not authorized to end this session")
               .detail.empty(),
           "A sentence gets no detail line");

    StatusScreen status;
    status.configure(StatusScreen::generic(FirmwareI18n::knownReaderError("SESSION_CHANGE_IN_PROGRESS"),
                                           "SESSION_CHANGE_IN_PROGRESS"));
    status.init();
    ScreenGuard guard(status.getScreen(), &status);
    FirmwareI18n::refreshTree(guard.root, "de");
    requireObject(guard.root, &lv_label_class, "Sitzung wird geändert. Gleich erneut versuchen.");
    requireObject(guard.root, &lv_label_class, "Code: SESSION_CHANGE_IN_PROGRESS");
    renderer.capture("stop-refused-session-change-german");
    FirmwareI18n::refreshTree(guard.root, "en");
    requireObject(guard.root, &lv_label_class, "Session is being changed. Try again shortly.");
    renderer.capture("stop-refused-session-change-english");

    status.configure(StatusScreen::generic(FirmwareI18n::Message::PleaseTryAgain, "No active session found"));
    FirmwareI18n::refreshTree(guard.root, "en");
    expect(!anyLabelContains(guard.root, "No active session found"), "An older server's sentence is not on screen");
    expect(!anyLabelContains(guard.root, "Code:"), "No detail line for a sentence");
    renderer.capture("stop-refused-sentence-hidden");
}

void testProjectChangeFormTitle(Renderer &renderer)
{
    for (const auto action : {API::ResourceUsageFormActionType::PROJECT_SWITCH, API::ResourceUsageFormActionType::PROJECT_REASSIGN}) {
        const bool split = action == API::ResourceUsageFormActionType::PROJECT_SWITCH;
        FormsScreen forms;
        API::ResourceUsageFormRequest request{};
        request.resourceId = 1;
        request.action = action;
        request.resourceName = "Lasercutter";
        request.formCount = 1;
        request.forms[0] = {1, "Projektbuchung", 1};
        forms.showForm(request);
        API::ResourceUsageFormFieldsPage page{};
        page.formId = 1;
        page.fieldCount = 1;
        page.fields[0].id = 5;
        page.fields[0].name = "Kostenstelle";
        page.fields[0].type = API::ResourceUsageFormFieldType::TEXT;
        forms.renderFormField(page, false, true, 1, 1);
        ScreenGuard guard(forms.getScreen(), &forms);
        const std::string kind = split ? "split" : "whole session";
        FirmwareI18n::refreshTree(guard.root, "de");
        expectWholeOnOneLine(guard.root, "Vor der Projektänderung ausfüllen", "German project form title (" + kind + ")");
        renderer.capture(split ? "project-form-title-split-german" : "project-form-title-whole-german");
        FirmwareI18n::refreshTree(guard.root, "en");
        expectWholeOnOneLine(guard.root, "Fill in before changing the project",
                             "English project form title (" + kind + ")");
        renderer.capture(split ? "project-form-title-split-english" : "project-form-title-whole-english");
        forms.resetForm();
    }
}

namespace {
// The in-place error skin on `button`: its label starts with the warning sign.
lv_obj_t *errorLabelOn(lv_obj_t *root)
{
    if (lv_obj_check_type(root, &lv_label_class) &&
        std::string(lv_label_get_text(root)).rfind(LV_SYMBOL_WARNING, 0) == 0)
        return root;
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i)
        if (auto *found = errorLabelOn(lv_obj_get_child(root, i))) return found;
    return nullptr;
}

// ButtonError cuts what does not fit with dots: the whole caption must fit the label's lines.
void expectErrorWhole(lv_obj_t *root, const std::string &what)
{
    auto *label = errorLabelOn(root);
    expect(label != nullptr, what + " shows an in-place error");
    if (!label) return;
    lv_obj_update_layout(label);
    const std::string text = lv_label_get_text(label);
    expect(text.find("...") == std::string::npos, what + " is not cut: " + text);
    lv_point_t size{};
    lv_text_get_size(&size, text.c_str(), lv_obj_get_style_text_font(label, LV_PART_MAIN), 0, 0,
                     lv_obj_get_content_width(label), LV_TEXT_FLAG_NONE);
    expect(size.y <= lv_obj_get_content_height(label),
           what + " fits its lines (" + std::to_string(size.y) + " of " +
               std::to_string(lv_obj_get_content_height(label)) + " px): " + text);
}
} // namespace

// ATT-1459 QA: a refused stop answers in place on End session, which shares its row with Report a problem. Tapping the
// error retries the stop, so the in-place text is all the person reads: it must not be cut.
void testStopRefusalInPlace(Renderer &renderer)
{
    const char *codes[] = {"SESSION_CHANGE_IN_PROGRESS", "SessionChangeInterruptedError", "SESSION_NOT_ACTIVE", "NOT_ALLOWED_TO_END_SESSION"};
    API::ResourceBrief own{};
    own.id = 1;
    std::strcpy(own.name, "Lasercutter");
    own.isHealthy = true;
    own.accessKnown = true;
    own.hasIntroduction = true;
    own.maxParallelSessions = 1;
    own.activeSessionCount = 1;
    own.canRequestMaintenance = true;
    API::ActiveSession session{};
    session.id = 6;
    std::strcpy(session.username, "Alex");
    own.activeSessions.push_back(session);
    own.hasOwnUsage = true;
    own.ownUsageId = 6;
    own.hasActiveUsage = true;
    own.activeUsageId = 6;
    std::strcpy(own.activeUser, "Alex");
    ResourceDetailsScreen details;
    details.setButtonClickCallback([](ResourceDetailsScreen::ButtonClickEventData) {});
    details.setResourceAndUsageDetails(own);
    details.setUserDetails({"Alex", false, true, false, false, false, true});
    details.init();
    ScreenGuard guard(details.getScreen(), &details);
    settle();
    for (const char *language : {"de", "en"}) {
        Fixtures::activeLanguage = language;
        FirmwareI18n::refreshTree(guard.root, language);
        auto *stop = lv_obj_get_parent(
            requireObject(guard.root, &lv_label_class, std::string(language) == "de" ? "Sitzung beenden" : "End session"));
        requireObject(guard.root, &lv_label_class, std::string(language) == "de" ? "Problem melden" : "Report a problem");
        for (const char *code : codes) {
            lv_obj_send_event(stop, LV_EVENT_CLICKED, nullptr);
            details.hideActionProgress();
            expect(details.showActionError(FirmwareI18n::knownReaderError(code)), std::string(code) + " shows on End session");
            settle();
            expectErrorWhole(guard.root, std::string(code) + " in place (" + language + ")");
            if (std::string(code) == "SESSION_CHANGE_IN_PROGRESS")
                renderer.capture(std::string("stop-refused-in-place-") + (std::string(language) == "de" ? "german" : "english"));
        }
    }
    Fixtures::activeLanguage = "de";
}
