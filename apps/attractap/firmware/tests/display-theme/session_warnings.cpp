#include "application/stop_warnings.hpp"
#include "display/screens/otherSessions/otherSessionsScreen.hpp"
#include "render_harness.hpp"

// ATT-1569: when the reader warns before a session stops by itself, and that the buttons for other people's sessions
// name the session of their row.
namespace {
API::ActiveSession sessionOf(uint32_t id, const char *username, uint32_t stopsInSeconds, uint32_t nowMs)
{
    API::ActiveSession session;
    session.id = id;
    std::snprintf(session.username, sizeof(session.username), "%s", username);
    session.canManage = true;
    session.deadline.hasAutoEnd = true;
    session.deadline.inSeconds = stopsInSeconds;
    session.deadline.extendLimitInSeconds = stopsInSeconds + 4 * 3600;
    session.deadline.receivedMs = nowMs;
    return session;
}

ApiResources::ResourceList listOf(std::vector<API::ActiveSession> sessions)
{
    ApiResources::ResourceList list;
    list.count = 1;
    list.items[0].id = 1;
    list.items[0].activeSessions = std::move(sessions);
    return list;
}
} // namespace

void testStopWarningRules()
{
    using Cue = StopWarnings::Cue;
    const auto at = [](uint32_t seconds) { return 1000 + seconds * 1000; };
    StopWarnings warnings;
    warnings.update(listOf({sessionOf(41, "alex", 20 * 60, at(0))}), at(0));
    expect(warnings.tick(at(0)) == Cue::None, "Twenty minutes before the stop the reader is silent");
    expect(warnings.tick(at(5 * 60)) == Cue::FifteenMinutes, "Fifteen minutes before the stop it warns");
    expect(warnings.tick(at(5 * 60 + 1)) == Cue::None, "It warns once");
    // The next list tells the same stop, a few seconds off.
    warnings.update(listOf({sessionOf(41, "alex", 14 * 60 + 3, at(6 * 60))}), at(6 * 60));
    expect(warnings.tick(at(6 * 60)) == Cue::None, "A fresh list about the same stop does not repeat the warning");
    expect(warnings.tick(at(15 * 60 + 3)) == Cue::FiveMinutes, "Five minutes before the stop it warns again");
    expect(warnings.tick(at(16 * 60)) == Cue::None, "The last warning comes once too");
    // Extended by an hour: both marks are ahead again.
    warnings.update(listOf({sessionOf(41, "alex", 64 * 60, at(16 * 60))}), at(16 * 60));
    expect(warnings.tick(at(65 * 60)) == Cue::FifteenMinutes, "An extended session is warned about again at fifteen");
    expect(warnings.tick(at(75 * 60)) == Cue::FiveMinutes, "An extended session is warned about again at five");

    // A mark that is behind when the session is first seen stays silent; the next one does not.
    StopWarnings late;
    late.update(listOf({sessionOf(42, "kim", 10 * 60, at(0))}), at(0));
    expect(late.tick(at(0)) == Cue::None, "A passed fifteen-minute mark stays silent");
    expect(late.tick(at(5 * 60)) == Cue::FiveMinutes, "The five-minute mark still comes");
    late.update(listOf({sessionOf(43, "kim", 4 * 60, at(0))}), at(0));
    expect(late.tick(at(0)) == Cue::None, "A passed five-minute mark stays silent");

    // The connection dropped: what comes next is seen for the first time.
    StopWarnings cleared;
    cleared.update(listOf({sessionOf(44, "robin", 16 * 60, at(0))}), at(0));
    cleared.clear();
    expect(cleared.tick(at(2 * 60)) == Cue::None, "Nothing is tracked after a lost connection");
    cleared.update(listOf({sessionOf(44, "robin", 14 * 60, at(2 * 60))}), at(2 * 60));
    expect(cleared.tick(at(2 * 60)) == Cue::None, "A mark that passed meanwhile stays silent");
}

void testOtherSessionsButtons(Renderer &renderer)
{
    Fixtures::activeLanguage = "en";
    OtherSessionsScreen screen;
    std::vector<uint32_t> extended, ended;
    screen.setCallbacks([&](uint32_t id) { extended.push_back(id); }, [&](uint32_t id) { ended.push_back(id); });
    // Robin stops first, so the rows are not in the order of the list.
    screen.setSessions("Soldering station", {sessionOf(51, "Kim", 3 * 3600, Fixtures::nowMs),
                                             sessionOf(52, "Robin", 20 * 60, Fixtures::nowMs)});
    screen.init();
    ScreenGuard guard(screen.getScreen(), &screen);
    FirmwareI18n::refreshTree(guard.root, "en");
    settle();
    const auto press = [&](const char *person, const char *button) {
        auto *row = lv_obj_get_parent(lv_obj_get_parent(requireObject(guard.root, &lv_label_class, person)));
        lv_obj_send_event(lv_obj_get_parent(requireObject(row, &lv_label_class, button)), LV_EVENT_CLICKED, nullptr);
    };
    press("Kim", "Extend");
    press("Robin", "End");
    expect(extended == std::vector<uint32_t>{51} && ended == std::vector<uint32_t>{52},
           "Each button names the session of its own row");
    auto *const kim = requireObject(guard.root, &lv_label_class, "Kim");
    screen.setSessions("Soldering station", {sessionOf(51, "Kim", 3 * 3600 - 5, Fixtures::nowMs),
                                             sessionOf(52, "Robin", 20 * 60 - 5, Fixtures::nowMs)});
    expect(requireObject(guard.root, &lv_label_class, "Kim") == kim, "A fresh list about the same people keeps the rows");
    // Kim has ended and started again: the row stands for the new session.
    screen.setSessions("Soldering station", {sessionOf(53, "Kim", 3600, Fixtures::nowMs),
                                             sessionOf(52, "Robin", 20 * 60, Fixtures::nowMs)});
    press("Kim", "End");
    expect(ended.back() == 53, "A new session of the same person replaces the one behind the buttons");
    settle();
    renderer.capture("other-sessions-english");
}
