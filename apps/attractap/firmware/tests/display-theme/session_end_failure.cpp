#include "render_harness.hpp"
#include "display/screens/confirm/confirmScreen.hpp"
#include "display/screens/sessionEndFailure/sessionEndFailureScreen.hpp"
#include "display/screens/sessionSummary/sessionSummaryScreen.hpp"
#include "display/screens/status/statusScreen.hpp"
#include "display/shared/deviceFailureText.hpp"

// ATT-1760, ATT-1764: every text about a device that did not end or start a session is shown whole, in both languages,
// inside the display, and nothing lies on anything else. All variants have the same 480 x 480 display.
namespace {
using FirmwareI18n::Message;
using Failure = ApiDeviceFailure::DeviceFailure;
using Kind = Failure::Kind;
using Contact = SessionEndFailureScreen::Contact;

constexpr Kind Kinds[] = {Kind::NoAnswer, Kind::Refused, Kind::Unconfirmed, Kind::Failed};
constexpr const char *KindNames[] = {"no-answer", "refused", "unconfirmed", "failed"};

lv_area_t areaOf(lv_obj_t *obj)
{
    lv_area_t area;
    lv_obj_get_coords(obj, &area);
    return area;
}

// The shown label with this text, not cut: LV_LABEL_LONG_DOT and height limits keep the text but not the space.
void expectWhole(lv_obj_t *root, const FirmwareI18n::Text &text, const std::string &language, const std::string &what)
{
    const std::string shown = text.render(language);
    lv_obj_t *line = requireObject(root, &lv_label_class, shown.c_str());
    expect(lv_obj_is_visible(line), what + " is visible: " + shown);
    lv_point_t size{};
    lv_text_get_size(&size, shown.c_str(), lv_obj_get_style_text_font(line, LV_PART_MAIN), 0, 0,
                     lv_obj_get_content_width(line), LV_TEXT_FLAG_NONE);
    expect(size.x <= lv_obj_get_content_width(line) && size.y <= lv_obj_get_content_height(line),
           what + " fits (" + std::to_string(size.x) + "x" + std::to_string(size.y) + " of " +
               std::to_string(lv_obj_get_content_width(line)) + "x" + std::to_string(lv_obj_get_content_height(line)) + "): " + shown);
}

void visibleLabels(lv_obj_t *root, std::vector<lv_obj_t *> &labels)
{
    if (lv_obj_has_flag(root, LV_OBJ_FLAG_HIDDEN)) return;
    if (lv_obj_check_type(root, &lv_label_class) && *lv_label_get_text(root)) labels.push_back(root);
    for (uint32_t i = 0; i < lv_obj_get_child_count(root); ++i) visibleLabels(lv_obj_get_child(root, i), labels);
}

void expectInsideAndApart(lv_obj_t *root, const std::string &what)
{
    lv_obj_update_layout(root);
    std::vector<lv_obj_t *> labels;
    visibleLabels(root, labels);
    for (size_t i = 0; i < labels.size(); ++i) {
        const auto a = areaOf(labels[i]);
        // A button's text also stays inside its button.
        const auto parent = areaOf(lv_obj_get_parent(labels[i]));
        const std::string text = lv_label_get_text(labels[i]);
        expect(a.x1 >= 0 && a.y1 >= 0 && a.x2 < 480 && a.y2 < 480, what + ": inside the display: " + text);
        expect(a.x1 >= parent.x1 && a.y1 >= parent.y1 && a.x2 <= parent.x2 && a.y2 <= parent.y2, what + ": inside its area: " + text);
        for (size_t j = i + 1; j < labels.size(); ++j) {
            const auto b = areaOf(labels[j]);
            expect(a.x2 < b.x1 || b.x2 < a.x1 || a.y2 < b.y1 || b.y2 < a.y1,
                   what + ": apart: " + text + " / " + lv_label_get_text(labels[j]));
        }
    }
}

Failure failureOf(Kind kind, bool everything)
{
    Failure failure;
    failure.kind = kind;
    failure.usageId = 9;
    if (!everything) return failure;
    failure.deviceName = "Shelly Plus 1PM Bandsäge";
    failure.reasonDe = "Das Gerät ist seit 3 Minuten nicht mehr im Netzwerk erreichbar.";
    failure.reasonEn = "The device has not been reachable on the network for 3 minutes.";
    failure.canForceEnd = failure.canContactManager = true;
    return failure;
}
} // namespace

void testSessionEndFailureScreen(Renderer &renderer)
{
    unsigned retries = 0, contacts = 0, forces = 0, backs = 0;
    SessionEndFailureScreen screen;
    const auto show = [&](const Failure &failure, const char *machine = "Bandsäge") {
        screen.configure({machine, failure, [&] { ++retries; }, [&] { ++contacts; }, [&] { ++forces; }, [&] { ++backs; }});
    };
    show(failureOf(Kind::NoAnswer, true));
    screen.init();
    ScreenGuard guard(screen.getScreen(), &screen);
    const auto click = [&](const FirmwareI18n::Text &text, const std::string &language) {
        lv_obj_t *label = requireObject(guard.root, &lv_label_class, text.render(language).c_str());
        lv_obj_send_event(lv_obj_get_parent(label), LV_EVENT_CLICKED, nullptr);
    };
    for (const std::string language : {"de", "en"}) {
        Fixtures::activeLanguage = language;
        const auto settleIn = [&] {
            screen.loop();
            FirmwareI18n::refreshTree(guard.root, language);
        };
        for (size_t i = 0; i < std::size(Kinds); ++i) {
            for (const bool everything : {false, true}) {
                const std::string what = std::string(KindNames[i]) + (everything ? "-full-" : "-minimal-") + language;
                const Failure failure = failureOf(Kinds[i], everything);
                screen.reset();
                show(failure);
                settleIn();
                expectWhole(guard.root, Message::SessionNotEnded, language, what);
                expectWhole(guard.root, DeviceFailureText::notEnded(failure.kind), language, what);
                expectWhole(guard.root, Message::TryAgain, language, what);
                expectWhole(guard.root, Message::Back, language, what);
                if (everything) {
                    expectWhole(guard.root, DeviceFailureText::device(failure), language, what);
                    expectWhole(guard.root, DeviceFailureText::reason(failure, language), language, what);
                    expectWhole(guard.root, Message::ContactManager, language, what);
                    expectWhole(guard.root, Message::ForceEnd, language, what);
                } else {
                    for (const auto button : {Message::ContactManager, Message::ForceEnd})
                        expect(!findObject(guard.root, &lv_label_class, FirmwareI18n::Text(button).render(language).c_str()),
                               what + ": a button that is not allowed is not there");
                }
                expectInsideAndApart(guard.root, what);
                renderer.capture("end-failure-" + what);
            }
        }

        // What became of the message to the manager, and each answer to the last try, with all the other texts.
        // The first of the longest explanation: the most text there can be.
        show(failureOf(Kind::Unconfirmed, true), "Fünfachs-Portalfräsmaschine mit Absaugung und Werkzeugwechsler");
        const struct { Message notice; const char *name; } notices[] = {
            {Message::NoManagerToContact, "no-manager"}, {Message::TooManyMessages, "too-many"},
            {Message::ManagerNotContacted, "not-sent"}, {Message::FailedThisTimeToo, "failed-again"}, {Message::ErrorNotAllowedToForceEnd, "force-refused"}};
        for (const auto &c : notices) {
            screen.showNotice(c.notice);
            settleIn();
            expectWhole(guard.root, c.notice, language, c.name);
            expectWhole(guard.root, DeviceFailureText::notEnded(Kind::Unconfirmed), language, c.name);
            expectInsideAndApart(guard.root, std::string(c.name) + " " + language);
            renderer.capture(std::string("end-failure-notice-") + c.name + "-" + language);
        }
        const unsigned before = contacts;
        click(Message::ContactManager, language);
        expect(contacts == before + 1, "Contact manager reports the press");
        screen.showNotice(FirmwareI18n::Text());
        for (const auto state : {Contact::Sending, Contact::Sent}) {
            const Message text = state == Contact::Sending ? Message::ContactingManager : Message::ManagerContacted;
            screen.setContact(state);
            settleIn();
            expectWhole(guard.root, text, language, "contact state");
            click(text, language);
            expect(contacts == before + 1, "A second press sends nothing");
            expectInsideAndApart(guard.root, "contact state " + language);
            renderer.capture(std::string("end-failure-contact-") + (state == Contact::Sending ? "sending-" : "sent-") + language);
        }
        // Another failure of the same session keeps it; leaving forgets it.
        show(failureOf(Kind::NoAnswer, true));
        settleIn();
        expectWhole(guard.root, Message::ManagerContacted, language, "sent message after another failure");
        screen.reset();
        show(failureOf(Kind::NoAnswer, true));
        settleIn();
        expectWhole(guard.root, Message::ContactManager, language, "contact after leaving");

        const unsigned r = retries, f = forces, b = backs;
        click(Message::TryAgain, language);
        click(Message::ForceEnd, language);
        click(Message::Back, language);
        expect(retries == r + 1 && forces == f + 1 && backs == b + 1, "Each button does its own thing");

        // The reason follows a language change while the screen is open.
        Fixtures::activeLanguage = language == "de" ? "en" : "de";
        settleIn();
        screen.loop();
        FirmwareI18n::refreshTree(guard.root, Fixtures::activeLanguage);
        expectWhole(guard.root, DeviceFailureText::reason(failureOf(Kind::NoAnswer, true), Fixtures::activeLanguage),
                    Fixtures::activeLanguage, "reason after a language change");
    }
    Fixtures::activeLanguage = "de";
}

void testForcedEndConfirmation(Renderer &renderer)
{
    expect(ConfirmScreen::titleFits(Message::ForceEndTitle), "The title of the forced end is complete");
    for (const std::string language : {"de", "en"}) {
        Fixtures::activeLanguage = language;
        ConfirmScreen screen;
        ConfirmScreen::Config config;
        config.title = Message::ForceEndTitle;
        config.message = Message::ForceEndHint;
        config.confirmLabel = Message::EndNow;
        config.warning = true;
        screen.configure(std::move(config));
        screen.init();
        ScreenGuard guard(screen.getScreen(), &screen);
        FirmwareI18n::refreshTree(guard.root, language);
        expectWhole(guard.root, Message::ForceEndHint, language, "warning before a forced end");
        expectInsideAndApart(guard.root, "forced end " + language);
        renderer.capture("end-failure-confirm-force-" + language);
    }
    Fixtures::activeLanguage = "de";
}

void testEndedDespiteSummary(Renderer &renderer)
{
    using Despite = ApiDeviceFailure::EndedDespite;
    const struct { Despite despite; int8_t filed; const char *name; } cases[] = {
        {Despite::MaintenanceStarted, -1, "maintenance-started"}, {Despite::MaintenanceActive, -1, "maintenance-active"},
        {Despite::MaintenanceRequested, 1, "maintenance-requested"},
        {Despite::MaintenanceRequestFailed, 0, "maintenance-request-failed"}, {Despite::Forced, -1, "forced"}};
    for (const std::string language : {"de", "en"}) {
        Fixtures::activeLanguage = language;
        for (const auto &c : cases) {
            SessionSummaryScreen screen;
            screen.setSummary("Alex", 5025, "12,50 EUR", c.filed, c.despite);
            expect(screen.displayDurationMs() == 9000, "A warning stays longer than a plain summary");
            screen.init();
            ScreenGuard guard(screen.getScreen(), &screen);
            FirmwareI18n::refreshTree(guard.root, language);
            const std::string what = std::string(c.name) + " " + language;
            expectWhole(guard.root, DeviceFailureText::endedDespite(c.despite), language, what);
            requireObject(guard.root, &lv_label_class, "01:23:45");
            requireObject(guard.root, &lv_label_class, "12,50 EUR");
            expectInsideAndApart(guard.root, what);
            renderer.capture(std::string("ended-despite-") + c.name + "-" + language);
        }
    }
    Fixtures::activeLanguage = "de";
}

void testStartFailureStatus(Renderer &renderer)
{
    for (const std::string language : {"de", "en"}) {
        Fixtures::activeLanguage = language;
        for (size_t i = 0; i < std::size(Kinds); ++i) {
            const Failure failure = failureOf(Kinds[i], true);
            StatusScreen::Config config = StatusScreen::warning(Message::SessionNotStarted, DeviceFailureText::notStarted(failure.kind));
            config.detail = DeviceFailureText::details(failure, language);
            StatusScreen status;
            status.configure(std::move(config));
            status.init();
            ScreenGuard guard(status.getScreen(), &status);
            FirmwareI18n::refreshTree(guard.root, language);
            const std::string what = std::string("start ") + KindNames[i] + " " + language;
            expectWhole(guard.root, Message::SessionNotStarted, language, what);
            expectWhole(guard.root, DeviceFailureText::notStarted(failure.kind), language, what);
            expectWhole(guard.root, DeviceFailureText::details(failure, language), language, what);
            expectInsideAndApart(guard.root, what);
            renderer.capture(std::string("start-failure-") + KindNames[i] + "-" + language);
        }
    }
    Fixtures::activeLanguage = "de";
}

void testDeviceFailureTexts()
{
    // Only "no answer" may say that the device did not answer.
    for (const auto kind : {Kind::Refused, Kind::Unconfirmed, Kind::Failed}) {
        for (const auto &text : {DeviceFailureText::notEnded(kind), DeviceFailureText::notStarted(kind)}) {
            expect(text.render("en").find("did not answer") == std::string::npos, "No false claim in English");
            expect(text.render("de").find("nicht geantwortet") == std::string::npos, "No false claim in German");
        }
    }
    expect(DeviceFailureText::endedDespite(ApiDeviceFailure::EndedDespite::No).empty(), "A normal end warns of nothing");
    const auto text = FirmwareI18n::knownReaderError("NOT_ALLOWED_TO_FORCE_END");
    expect(text.render("en") == "Only people who manage the machine may do this.", "Refused forced end in English");
    expect(text.render("de") == "Das darf nur, wer die Maschine verwaltet.", "Refused forced end in German");
}
