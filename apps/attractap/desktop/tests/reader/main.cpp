#include "workflow.hpp"
#include "../controlled-clock.hpp"

namespace
{
// The journeys in the order they build on each other. testWallClock starts from an unknown time, so it only runs
// when the reader does not know the time yet.
void runJourney(ReaderWorkflow &workflow, bool timeKnown)
{
    // With the clock, the reader also carries a name as long as pairing allows (64 characters): every capture's
    // layout check then sees it end with dots before the clock. The localization journey renames the reader.
    const auto longReaderName = [&] {
        if (timeKnown) Display::setDeviceName("Werkstatt Nord, Lasercutter-Arbeitsplatz am Fenster in Halle 3EG");
    };
    workflow.testListAndAuthentication();
    if (timeKnown) WallClock::onServerTime(static_cast<int64_t>(time(nullptr)) * 1000, 120);
    longReaderName();
    workflow.testSessionStart();
    workflow.testUsageStats();
    workflow.testProjectSearch();
    workflow.testFormsAndLogout();
    workflow.testSupervisionAndCorrelation();
    workflow.testMassIntroduction();
    workflow.testCardRelay();
    workflow.testIdentityAndPendingAuthentication();
    workflow.testLocalization();
    workflow.testNetworkStatus();
    longReaderName();
    workflow.testSessionSummary();
    workflow.testScreenOwnedUi();
    workflow.testButtonErrors();
    workflow.testFormErrors();
    workflow.testFormImageField();
    workflow.testTransientRouting();
    workflow.testParallelSessions();
    workflow.testSessionDuration();
    workflow.testMaintenance();
    workflow.testProjectSwitch();
    workflow.testRefusedCardSuppression();
    if (!timeKnown) workflow.testWallClock();
}
}

int main(int argc, char **argv)
{
    const bool timeouts = argc > 1 && std::string(argv[1]) == "--timeouts";
    if (argc > 1 && std::string(argv[1]) == "--ui") {
        ReaderWorkflow workflow("");
        workflow.testUiPlugins();
        workflow.testFooterClockAndLockscreenStatus();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1187 plugin UI journeys\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--ack-message-ids") {
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        workflow.testAckMessageIds();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS every ACK echoes the messageId\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--plugin-screens") {
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        workflow.testPluginScreens();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1572 plugin screens\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--refused-card") {
        // ATT-882 variants on the test clock: no real waits for the 2000 ms window or the 30 s sign-in timeout.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        hostFreezeMillis();
        workflow.boot();
        workflow.testRefusedCardVariants();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-882 refused card journeys\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--form-limits") {
        // ATT-1905: a refused number names its limits.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        workflow.boot();
        workflow.testFormNumberLimits();
        std::filesystem::remove_all(workflow.storage);
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--display-names") {
        // ATT-1385: the reader shows display names and keeps the username as the identity.
        testDisplayNameParsing();
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        workflow.boot();
        workflow.testDisplayNames();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1385 display names\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--sessions") {
        // ATT-1569 on the test clock: own sessions elsewhere, warnings before an automatic stop, other people's sessions.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        hostFreezeMillis();
        workflow.boot();
        workflow.testSessionsElsewhere();
        workflow.testStopWarnings();
        workflow.testOtherSessions();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1569 sessions at the reader\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--end-failure") {
        // ATT-1760 and ATT-1764 on the test clock: ends and starts of a session that a device did not carry out.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        hostFreezeMillis();
        workflow.boot();
        workflow.testSessionEndFailure();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1760 session ends that a device did not carry out\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--manage") {
        // ATT-1567: maintenance, problem reports and faults at the reader.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        workflow.boot();
        workflow.testManage();
        workflow.testMaintenanceCard();
        workflow.testMaintenanceStart();
        workflow.testMaintenanceFinish();
        workflow.testReports();
        workflow.testFaults();
        workflow.testManageSessions();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1567 maintenance at the reader\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--pictures") {
        // ATT-1574 on the test clock: pictures of resources in the list, on the lock screen, in the details and in the result.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        hostFreezeMillis();
        workflow.boot();
        TestClock::set(1797085800);
        WallClock::onServerTime(1797085800000, 60);
        workflow.testResourcePictures();
        workflow.testBillingBesidePictures();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1574 pictures of resources\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--thumbnail-taps") {
        // ATT-1599: a tap on the picture of a row opens the resource; a swipe from it scrolls the list.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        hostFreezeMillis();
        workflow.boot();
        TestClock::set(1797085800);
        WallClock::onServerTime(1797085800000, 60);
        workflow.testThumbnailTaps();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1599 taps on the pictures of the list\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--introductions") {
        // ATT-1568 on the test clock: no real waits for the sign-out, the minute for a card or the running countdown.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        hostFreezeMillis();
        workflow.boot();
        TestClock::set(1797085800); // 2026-12-12 15:30 at the reader
        WallClock::onServerTime(1797085800000, 60);
        workflow.testIntroductionRequest();
        workflow.testDocumentation();
        workflow.testIntroductionGrant();
        workflow.testReaderMassIntroduction();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1568 introductions and documentation\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--billing") {
        // ATT-1570 on the test clock: no real waits for the sign-out countdown or the two minutes of a payment.
        ReaderWorkflow workflow(argc > 2 ? argv[2] : "");
        hostFreezeMillis();
        workflow.boot();
        workflow.testBilling();
        workflow.testRunningCost();
        workflow.testTopUp();
        workflow.testBillingBesideOtherOffers();
        workflow.testBillingBesideSessions();
        workflow.testTopUpDuringFirmwareUpdate();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1570 balance, prices, running cost and top-up\n";
        return 0;
    }
    if (argc > 1 && std::string(argv[1]) == "--with-clock") {
        // The same journeys on a reader that knows the time: the footer clock is on every screen and every
        // capture checks that it collides with no hint line, keyboard or button.
        ReaderWorkflow workflow("");
        runJourney(workflow, true);
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS ATT-1225 production application journeys with the footer clock\n";
        return 0;
    }
    const bool ota = argc > 1 && std::string(argv[1]).find("--ota-") == 0;
    ReaderWorkflow workflow(argc > 1 && !timeouts && !ota ? argv[1] : "");
    if (ota) {
        workflow.testFirmwareUpdate(std::string(argv[1]) == "--ota-reset");
        std::filesystem::remove_all(workflow.storage);
        return 0;
    }
    if (timeouts) {
        // The expiry windows set up what they need; the journey runs in the main suite.
        workflow.boot();
        workflow.testTimeouts();
        std::filesystem::remove_all(workflow.storage);
        std::cout << "PASS reader timeouts\n";
        return 0;
    }
    runJourney(workflow, false);
    std::filesystem::remove_all(workflow.storage);
    std::cout << "PASS ATT-880 production application journeys\n";
}
