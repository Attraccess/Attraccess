#include "fixtures.hpp"

// The screens about running sessions (ATT-1569) in German and English with the longest names: each state passes the
// layout check and is written to <directory>/sessions/<language>/<name>.png.
namespace
{
    constexpr char longName[] = "Maximiliane-Charlotte von Hohenzollern-Sigmaringen";
    constexpr char longResource[] = "Lasercutter Großformat mit extrem langem Maschinennamen und Zusatz";
    constexpr uint32_t Noon = 1767268800;

    SessionDeadline stopsIn(uint32_t seconds, uint32_t room = 4 * 3600)
    {
        SessionDeadline deadline;
        deadline.hasAutoEnd = deadline.hasMaxSessionTime = true;
        deadline.inSeconds = seconds;
        deadline.extendLimitInSeconds = seconds + room;
        deadline.receivedMs = millis();
        deadline.epoch = Noon + seconds;
        deadline.utcOffsetMinutes = 60;
        return deadline;
    }

    API::ActiveSession session(uint32_t id, const char *name, const SessionDeadline &deadline = {})
    {
        API::ActiveSession result;
        result.id = id;
        result.canManage = true;
        std::snprintf(result.username, sizeof(result.username), "user%u", static_cast<unsigned>(id));
        std::snprintf(result.displayName, sizeof(result.displayName), "%s", name);
        result.deadline = deadline;
        return result;
    }

    API::SessionElsewhere elsewhere(uint32_t id, const char *name, const SessionDeadline &deadline = {})
    {
        API::SessionElsewhere result;
        result.id = id;
        std::snprintf(result.resourceName, sizeof(result.resourceName), "%s", name);
        result.startEpoch = Noon - 108 * 60;
        result.startUtcOffsetMinutes = 60;
        result.runningSeconds = 108 * 60;
        result.receivedMs = millis();
        result.deadline = deadline;
        return result;
    }
}

void testSessionScreens(SdlDisplay &display, const std::filesystem::path &screenshots)
{
    for (const char *language : {"de", "en"})
    {
        State::setDefaultLanguage(language);
        const std::filesystem::path directory = screenshots.empty() ? std::filesystem::path() : screenshots / "sessions" / language;
        const auto shot = [&](const char *name) {
            Display::loop();
            for (int i = 0; i < 8; ++i)
            {
                lv_timer_handler();
                SDL_Delay(25);
            }
            expectCleanLayout(name);
            lv_refr_now(nullptr);
            assert(display.pollEvents());
            screenshotScreen(directory, std::string(name) + ".png");
        };
        const auto show = [&](IScreen *screen, const char *name) {
            Display::transitionToScreen(screen);
            shot(name);
        };

        auto &mine = Display::sessionsElsewhereScreen;
        mine.setUser(longName);
        mine.setSessionTimeoutTime(millis() + 30000);
        mine.setSessions({elsewhere(1, longResource, stopsIn(660)), elsewhere(2, "Tischkreissäge"),
                          elsewhere(3, "CNC-Fräse", stopsIn(3 * 3600))}, 5);
        show(&mine, "elsewhere");
        mine.setSessions({}, 0);
        shot("elsewhere-empty");

        auto &others = Display::otherSessionsScreen;
        others.reset();
        others.setUser(longName);
        others.setSessionTimeoutTime(millis() + 30000);
        others.setSessions(longResource, {session(1, longName, stopsIn(660)), session(2, "Sam", stopsIn(3000, 0)),
                                          session(3, "Kim", stopsIn(2 * 3600)), session(4, "Robin")});
        show(&others, "others");
        others.markExtended(3);
        others.showNotice(FirmwareI18n::Text::format(FirmwareI18n::Message::OtherAlreadyEnded,
                                                     {FirmwareI18n::Text::literal(longName) /* i18n-data: Test fixture. */}));
        shot("others-notice");
        others.reset();
        others.setSessions("CNC", {});
        shot("others-empty");

        auto &warning = Display::stopWarningScreen;
        warning.configure({{longResource, longName, false, stopsIn(299)}});
        show(&warning, "warning-one");
        warning.configure({{longResource, longName, true, stopsIn(299, 0)}});
        shot("warning-maximum");
        warning.configure({{longResource, longName, true, stopsIn(120)}, {"Tischkreissäge", "Alex", false, stopsIn(240)},
                           {"CNC-Fräse", "Kim", false, stopsIn(290)}, {"Drehbank", "Sam", false, stopsIn(299)}});
        shot("warning-several");

        // The lock screen of one machine, free to extend and at its maximum; the rows and the line above them.
        API::ResourceList list{};
        list.count = 3;
        std::snprintf(list.authenticatedUsername, sizeof(list.authenticatedUsername), "Alex");
        for (uint16_t i = 0; i < list.count; ++i)
        {
            auto &item = list.items[i];
            item.id = i + 1;
            item.isHealthy = item.accessKnown = item.hasIntroduction = item.hasActiveUsage = true;
            item.maxParallelSessions = i == 1 ? 6 : 1;
            item.activeSessions = {session(10 + i, i == 2 ? "Kim" : longName, stopsIn(800, i == 2 ? 0 : 3600))};
            item.activeSessionCount = 1;
            item.activeUsageId = 10 + i;
            std::snprintf(item.name, sizeof(item.name), "%s", i == 2 ? "Drehbank" : longResource);
            std::snprintf(item.activeUserDisplayName, sizeof(item.activeUserDisplayName), "%s", i == 2 ? "Kim" : longName);
        }
        for (uint16_t i = 0; i < list.count; ++i)
        {
            Display::lockscreen.setResourceName(list.items[i].name);
            Display::lockscreen.setUsageInfo(list.items[i]);
            const std::string name = "lock-" + std::to_string(i + 1);
            show(&Display::lockscreen, name.c_str());
        }
        // In maintenance too: the countdown stands where the maintenance card would be.
        auto maintained = list.items[1];
        maintained.isUnderMaintenance = true;
        maintained.maintenance.count = 1;
        Display::lockscreen.setUsageInfo(maintained);
        shot("lock-in-maintenance");
        list.sessionsElsewhere = {elsewhere(1, longResource, stopsIn(660)), elsewhere(2, "Tischkreissäge")};
        list.sessionsElsewhereTotal = 2;
        Display::resourceListScreen.setResourceList(list);
        Display::resourceListScreen.setAuthenticatedUser("");
        show(&Display::resourceListScreen, "list-signed-out");
        Display::resourceListScreen.setAuthenticatedUser("Alex", longName);
        shot("list-signed-in");
        Display::resourceListScreen.setAuthenticatedUser("");

        Display::resourceDetailsScreen.setResourceAndUsageDetails(list.items[2]);
        Display::resourceDetailsScreen.setUserDetails({"Alex", true, false, false, false});
        Display::resourceDetailsScreen.setSessionsElsewhere(list.sessionsElsewhere, 2);
        show(&Display::resourceDetailsScreen, "details-without-rights");
        Display::resourceDetailsScreen.setSessionsElsewhere({}, 0);
    }
    State::setDefaultLanguage("de");
}
