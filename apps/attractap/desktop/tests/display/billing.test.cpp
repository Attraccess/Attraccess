#include "fixtures.hpp"

#include "display/shared/billingText.hpp"

// Every screen and state of balance, prices, running cost and top-up (ATT-1570), in German and English. Like the
// gallery: each state passes the layout check, and with a screenshot directory it is written to
// <directory>/billing/<language>/<name>.png.
namespace
{
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;
    using CostRow = API::CostRow;
    using Cost = API::SessionCost;

    constexpr char longName[] = "Maximiliane-Charlotte von Hohenzollern-Sigmaringen";
    constexpr char longResource[] = "Lasercutter Großformat mit extrem langem Maschinennamen und Zusatz";

    class BillingGallery
    {
    public:
        BillingGallery(SdlDisplay &display, const std::filesystem::path &screenshots, const std::string &language)
            : display(display), directory(screenshots.empty() ? std::filesystem::path() : screenshots / "billing" / language),
              german(language == "de")
        {
            State::setDefaultLanguage(language.c_str());
        }

        void run()
        {
            balance();
            prices();
            cost();
            topUp();
            waitAndResults();
            list();
            details();
        }

    private:
        SdlDisplay &display;
        std::filesystem::path directory;
        bool german;

        const char *pick(const char *de, const char *en) const { return german ? de : en; }
        void has(const char *de, const char *en) const { assert(findLabel(lv_screen_active(), pick(de, en))); }
        void hasNot(const char *de, const char *en) const { assert(!findLabel(lv_screen_active(), pick(de, en))); }

        void shot(const std::string &name)
        {
            Display::loop();
            // Let the theme's short state transitions (a button turning disabled) finish.
            for (int i = 0; i < 8; ++i)
            {
                lv_timer_handler();
                SDL_Delay(25);
            }
            expectCleanLayout(name.c_str());
            lv_refr_now(nullptr);
            assert(display.pollEvents());
            screenshotScreen(directory, name + ".png");
        }
        void show(IScreen *screen, const std::string &name)
        {
            Display::transitionToScreen(screen);
            shot(name);
        }

        void balance()
        {
            auto &screen = Display::balanceScreen;
            screen.setUser("Alex Beispiel");
            screen.setSessionDeadline(millis() + 25000);
            screen.showLoading();
            show(&screen, "balance-loading");
            has("Laden ...", "Loading ...");

            API::BalanceResult result;
            result.balance = "24,50 EUR";
            result.topUpAvailable = true;
            screen.showBalance(result);
            shot("balance-ready");
            has("24,50 EUR", "24,50 EUR");
            has("Guthaben aufladen", "Top up balance");
            result.runningSession = true;
            screen.showBalance(result);
            shot("balance-running-session");
            has("Laufende Sitzungen sind noch nicht abgezogen.", "Running sessions are not deducted yet.");
            result.balance = "-3,20 EUR";
            result.negative = true;
            screen.showBalance(result);
            shot("balance-negative-running-session");
            result.runningSession = false;
            result.topUpAvailable = false;
            screen.showBalance(result);
            shot("balance-no-terminal");
            hasNot("Guthaben aufladen", "Top up balance");
            has("Mein Guthaben", "My balance");
            result.balance = "0,40 EUR";
            result.negative = false;
            screen.setTitle(FirmwareI18n::Message::InsufficientBalance);
            screen.showBalance(result);
            shot("balance-refused-no-terminal");
            has("Unzureichendes Guthaben", "Insufficient balance");
            hasNot("Mein Guthaben", "My balance");
            screen.clear();
            has("Mein Guthaben", "My balance");
            result.negative = true;
            result.balance = "-12.345.678.901,23 EUR";
            screen.setUser(longName);
            screen.showBalance(result);
            shot("balance-long");
            result = {};
            result.error = "TIMEOUT";
            screen.showBalance(result);
            shot("balance-failed");
            has("Nicht verfügbar", "Not available");
            has("Erneut versuchen", "Try again");
            screen.clear();
        }

        void prices()
        {
            using Kind = API::PriceRow::Kind;
            auto &screen = Display::billingTableScreen;
            screen.setUser("Alex Beispiel");
            screen.setCurrency("EUR");
            screen.setSessionDeadline(millis() + 25000);
            API::PricesResult result;
            result.rows = {{Kind::Use, "", "1,00 EUR"}, {Kind::Minute, "", "0,25 EUR"}};
            screen.showTable(BillingText::priceTable("CNC-Fräse", result));
            show(&screen, "prices-short");
            has("Angefangene Minuten zählen voll.", "Started minutes count in full.");
            result.rows.push_back({Kind::OperatingMinute, "", "0,10 EUR"});
            result.rows.push_back({Kind::Meter, "Strom", "0,35 EUR"});
            result.rows.push_back({Kind::Item, "Absaugung", "2,00 EUR"});
            result.factorPercent = 50;
            screen.showTable(BillingText::priceTable("CNC-Fräse", result));
            shot("prices-all-kinds-factor");
            has("Sie zahlen 50 % dieser Preise.", "You pay 50% of these prices.");
            has("Absaugung (Zusatzposten)", "Absaugung (extra item)");
            has("Strom, pro Einheit", "Strom, per unit");
            for (int i = 0; i < 8; ++i)
                result.rows.push_back({i % 2 ? Kind::Meter : Kind::Item, "Druckluftverbrauch der Absauganlage in Halle 3", "12.345.678,90 EUR"});
            result.omitted = 4;
            screen.setUser(longName);
            screen.showTable(BillingText::priceTable(longResource, result));
            shot("prices-long");
            has("und 4 weitere", "and 4 more");
            BillingText::Table failed;
            failed.title = Message::Prices;
            failed.resourceName = "CNC-Fräse";
            failed.placeholder = Message::NotAvailable;
            failed.retry = true;
            screen.showTable(failed);
            shot("prices-failed");
            screen.clear();
        }

        static Cost runningCost()
        {
            Cost cost;
            cost.known = true;
            cost.state = Cost::State::Amount;
            cost.total = "7,09 EUR";
            cost.rows = {{CostRow::Kind::Use, "", "", "", "1,00 EUR", false},
                         {CostRow::Kind::Minutes, "", "21", "0,25 EUR", "5,25 EUR", false},
                         {CostRow::Kind::Meter, "Strom", "2,4", "0,35 EUR", "0,84 EUR", false}};
            return cost;
        }

        void cost()
        {
            auto &screen = Display::billingTableScreen;
            screen.setUser("Alex Beispiel");
            screen.setSessionDeadline(millis() + 25000);
            const auto page = [&](const Cost &value, const std::string &name, bool fresh = true) {
                screen.showTable(BillingText::costTable("CNC-Fräse", value, fresh));
                show(&screen, name);
            };
            page(runningCost(), "cost-all-parts");
            has("ca. 7,09 EUR", "approx. 7,09 EUR");
            has("21 Min. × 0,25 EUR", "21 min × 0,25 EUR");
            has("Strom: 2,4 × 0,35 EUR", "Strom: 2,4 × 0,35 EUR");
            has("Schätzung. Abgerechnet wird beim Beenden.", "Estimate. You are charged when you end the session.");

            Cost factor = runningCost();
            factor.rows.pop_back();
            factor.rows.push_back({CostRow::Kind::Factor, "", "50", "", "-3,13 EUR", false});
            factor.total = "3,12 EUR";
            page(factor, "cost-factor");
            has("Zahlungsfaktor 50 %", "Billing factor 50%");

            Cost shared = runningCost();
            shared.rows[2] = {CostRow::Kind::Meter, "Strom", "1,2", "0,35 EUR", "0,42 EUR", true};
            shared.total = "6,67 EUR";
            shared.provisional = true;
            shared.provisionalMeter = "Strom";
            shared.missingOperating = true;
            shared.missingItems = {"Absaugung"};
            page(shared, "cost-shared-missing");
            has("Strom: Ihr Anteil 1,2", "Strom: your share 1,2");

            Cost split = runningCost();
            split.split = true;
            split.total = "2,50 EUR";
            page(split, "cost-since-split");
            has("Seit der letzten Aufteilung", "Since the last split");

            Cost waiting;
            waiting.known = true;
            waiting.state = Cost::State::Waiting;
            page(waiting, "cost-waiting");
            Cost after = waiting;
            after.state = Cost::State::AfterUse;
            after.missingOperating = true;
            after.missingItems = {"Absaugung", "Werkzeugverschleiß"};
            after.moreMissingItems = true;
            page(after, "cost-after-use");
            page(runningCost(), "cost-stale", false);
            hasNot("ca. 7,09 EUR", "approx. 7,09 EUR");

            // A long label breaks between its parts, never within a value: "12340," / "678" reads like another one.
            Cost wrapped = runningCost();
            wrapped.rows.push_back({CostRow::Kind::Meter, "Druckluft aus der Zen...", "12340,678", "1,20 EUR", "14.808,81 EUR", false});
            wrapped.rows.push_back({CostRow::Kind::Meter, "Druckluft", "12,5", "12.345,67 EUR", "154.320,88 EUR", false});
            wrapped.rows.push_back({CostRow::Kind::Meter, "Druckluft aus der Zen...", "12340,678", "", "14.808,81 EUR", true});
            page(wrapped, "cost-wrapped-meter");
            has("Druckluft aus der Zen...:\n12340,678 × 1,20 EUR", "Druckluft aus der Zen...:\n12340,678 × 1,20 EUR");
            has("Druckluft: 12,5\n× 12.345,67 EUR", "Druckluft: 12,5\n× 12.345,67 EUR");
            for (const std::string number : {"12340,678 ×", "12.345,67 EUR", "12340,678"})
            {
                lv_obj_t *row = findLabelContaining(lv_screen_active(), number);
                assert(row);
                const std::string text = lv_label_get_text(row);
                // LVGL counts characters: every byte that does not continue one.
                const auto letter = [&](size_t bytes) { return static_cast<uint32_t>(std::count_if(text.begin(), text.begin() + bytes, [](char c) { return (c & 0xC0) != 0x80; })); };
                lv_point_t first, last;
                lv_label_get_letter_pos(row, letter(text.find(number)), &first);
                lv_label_get_letter_pos(row, letter(text.find(number) + number.size()) - 1, &last);
                assert(first.y == last.y);
            }

            screen.showTable(BillingText::costTable("CNC-Fräse", {}, false, true));
            shot("cost-loading");
            has("Laden ...", "Loading ...");
            hasNot("Nicht verfügbar", "Not available");

            Cost longest = shared;
            for (auto &row : longest.rows) row.amount = "12.345.678,90 EUR";
            for (int i = 0; i < 6; ++i)
                longest.rows.push_back({CostRow::Kind::Meter, "Druckluftverbrauch der Absauganlage", "123.456,789", "12.345,67 EUR", "12.345.678,90 EUR", i % 2 == 0});
            longest.omitted = 3;
            longest.total = "123.456.789,01 EUR";
            screen.setUser(longName);
            page(longest, "cost-long");
            screen.clear();
        }

        void topUp()
        {
            auto &amounts = Display::topUpAmountsScreen;
            const Text balance = Text::format(Message::BalanceLine, {BillingText::amount("24,50 EUR")});
            amounts.configure({Message::TopUpBalance, Text(), "EUR"});
            amounts.setBalance(balance);
            show(&amounts, "topup-1-amounts");
            has("Guthaben: 24,50 EUR", "Balance: 24,50 EUR");
            for (const char *amount : {"10 EUR", "20 EUR", "50 EUR", "100 EUR"}) has(amount, amount);
            amounts.setSending(20);
            shot("topup-3-sending");
            amounts.showError(20, FirmwareI18n::readerError("SUMUP_TOPUP_FAILED"));
            shot("topup-4-refused");
            amounts.setBalance(Text::format(Message::BalanceLine, {BillingText::amount("-0,40 EUR")}));
            amounts.configure({Message::InsufficientBalance, Text(Message::TopUpToContinue), "EUR"});
            shot("topup-7-after-refused-start");
            amounts.setBalance(Text::format(Message::BalanceLine, {BillingText::amount("-12.345.678.901,23 EUR")}));
            shot("topup-7-long-balance");
            amounts.setBalance({});

            auto &keypad = Display::topUpScreen;
            keypad.reset();
            keypad.configure({Message::OtherAmount, Message::OtherAmountHint, "EUR"});
            keypad.setCallbacks([](uint32_t) {}, [] {});
            keypad.setBalance(balance);
            show(&keypad, "topup-2-keypad-empty");
            const auto press = [&](const char *caption) {
                lv_obj_send_event(lv_obj_get_parent(findLabel(keypad.getScreen(), caption)), LV_EVENT_CLICKED, nullptr);
            };
            press(pick("Aufladen", "Top up"));
            shot("topup-5-amount-missing");
            press("3");
            press("5");
            shot("topup-2-keypad-amount");
            has("35 EUR", "35 EUR");
            keypad.setSending(true);
            shot("topup-3-keypad-sending");
            keypad.showError(FirmwareI18n::readerError("SUMUP_TOPUP_FAILED"));
            shot("topup-6-keypad-refused");
            has("35 EUR", "35 EUR");
            keypad.reset();
            keypad.setBalance({});
            keypad.setCallbacks({}, {});
        }

        void waitAndResults()
        {
            auto &wait = Display::paymentWaitScreen;
            wait.configure("20,00 EUR", "Werkstatt");
            wait.setRemaining(60);
            show(&wait, "topup-8-waiting");
            has("Bitte am Terminal bezahlen", "Please pay at the terminal");
            wait.configure("123.456,00 EUR", "Zahlungsterminal in der Holzwerkstatt am Eingang Nord");
            shot("topup-8-waiting-long");
            wait.configure("20,00 EUR", "");
            shot("topup-8-waiting-unnamed");

            StatusScreen::Config paid;
            paid.variant = StatusScreen::Variant::Success;
            paid.title = Message::ToppedUp;
            paid.message = Text::format(Message::Lines, {Text::format(Message::AmountIsOnYourAccount, {BillingText::amount("20,00 EUR")}),
                                                         Text::format(Message::NewBalance, {BillingText::amount("44,50 EUR")})});
            paid.buttonLabel = Message::Ok;
            paid.buttonWidth = 220;
            Display::showStatus(paid);
            shot("topup-9-paid");
            StatusScreen::Config declined;
            declined.variant = StatusScreen::Variant::Error;
            declined.title = Message::NotPaid;
            declined.message = Message::PaymentCancelledOrDeclined;
            declined.secondaryLabel = Message::Ok;
            declined.buttonLabel = Message::Again;
            declined.buttonWidth = 145;
            Display::showStatus(declined);
            shot("topup-10-not-paid");
            StatusScreen::Config open = StatusScreen::warning(Message::PaymentStillOpen, Message::PaymentWillAppear);
            open.buttonWidth = 220;
            Display::showStatus(open);
            shot("topup-11-still-open");
        }

        static API::ResourcePrice price(const char *use, const char *minute, const char *operating = "", bool meters = false, bool items = false, uint16_t factor = 100)
        {
            API::ResourcePrice result;
            result.known = true;
            result.perUse = use;
            result.perMinute = minute;
            result.perOperatingMinute = operating;
            result.hasMeters = meters;
            result.hasItems = items;
            result.factorPercent = factor;
            return result;
        }

        static API::ResourceList resources(std::vector<API::ResourcePrice> prices)
        {
            API::ResourceList list{};
            list.count = prices.size();
            list.billingCurrency = "EUR";
            std::snprintf(list.authenticatedUsername, sizeof(list.authenticatedUsername), "Alex");
            for (uint16_t i = 0; i < list.count; ++i)
            {
                auto &item = list.items[i];
                item.id = i + 1;
                item.isHealthy = item.accessKnown = item.hasIntroduction = true;
                item.price = prices[i];
                std::snprintf(item.name, sizeof(item.name), "%s", i == 1 ? longResource : i == 0 ? "CNC-Fräse" : "Drehbank");
            }
            return list;
        }

        void list()
        {
            auto &list = Display::resourceListScreen;
            list.setAuthenticatedUser("Alex", "Alex Beispiel");
            list.setResourceList(resources({price("1,00 EUR", "0,25 EUR"), price("12.345,00 EUR", "1.234,56 EUR", "0,10 EUR", true, true), {}}));
            show(&list, "list-prices");
            has("1,00 EUR\n+ 0,25 EUR/Min.", "1,00 EUR\n+ 0,25 EUR/min");
            has("12.345,00 EUR\n+ weitere", "12.345,00 EUR + more");
            list.setResourceList(resources({price("", "", "", true), price("1,00 EUR", "0,25 EUR", "", true, false, 50), price("", "0,25 EUR", "", false, false, 50)}));
            shot("list-prices-meter-factor");
            has("Preis nach Zähler", "Metered price");
            // A third price part alone makes it "+ more"; with neither amounts nor meters the extra items are the price.
            list.setResourceList(resources({price("1,00 EUR", "0,25 EUR", "0,10 EUR"), price("", "", "", false, true), price("", "", "", true, true)}));
            shot("list-prices-more");
            assert(findLabelContaining(list.getScreen(), pick("+ weitere", "+ more")));
            has("Preis: siehe Details", "Price by extra items");
            list.setResourceList(resources({price("", "", "0,50 EUR"), price("", "", "0,50 EUR", false, false, 50), price("1,00 EUR", "", "0,50 EUR")}));
            shot("list-prices-operating");
            has("0,50 EUR\n/Betriebsmin.", "0,50 EUR/oper. min");
            has("0,50 EUR\n/Betriebsmin. · 50 %", "0,50 EUR\n/oper. min · 50%");
            // Only a button that starts a session of one's own shows what it costs.
            for (const auto &[action, shows] : {std::pair{ResourceListAction::Takeover, true}, {ResourceListAction::Supervision, true},
                                                {ResourceListAction::Stop, false}, {ResourceListAction::None, false}})
            {
                auto one = resources({price("1,00 EUR", "")});
                auto &item = one.items[0];
                if (action == ResourceListAction::Takeover || action == ResourceListAction::Stop)
                {
                    item.hasActiveUsage = true;
                    item.hasOwnUsage = action == ResourceListAction::Stop;
                    std::snprintf(item.activeUser, sizeof(item.activeUser), "%s", action == ResourceListAction::Stop ? "Alex" : "Kim");
                    item.allowTakeOver = true;
                }
                else if (action == ResourceListAction::Supervision) { item.hasIntroduction = false; item.requiresSupervisor = true; }
                else item.isUnderMaintenance = true;
                assert(resourceListAction(item, "Alex") == action);
                list.setResourceList(one);
                Display::loop();
                assert((findLabel(list.getScreen(), "1,00 EUR") != nullptr) == shows);
            }
            list.setResourceList(resources({price("1,00 EUR", "0,25 EUR"), {}, {}}));
            list.setAuthenticatedUser("Alex", longName);
            shot("list-prices-long-name");
            list.setAuthenticatedUser("");
            list.setResourceList(resources({{}, {}, {}}));
        }

        void details()
        {
            auto &screen = Display::resourceDetailsScreen;
            ResourceDetailsScreen::UserDetails user{"Alex", false, true, false, false};
            user.displayName = "Alex Beispiel";
            user.billingCurrency = "EUR";
            user.listPersonalized = true;
            auto list = resources({price("1,00 EUR", "0,25 EUR"), price("12.345.678,00 EUR", "1.234.567,89 EUR", "0,10 EUR", true, true, 50)});
            screen.setResourceAndUsageDetails(list.items[0]);
            screen.setUserDetails(user);
            show(&screen, "details-price");
            has("1,00 EUR + 0,25 EUR/Min.", "1,00 EUR + 0,25 EUR/min");
            // A person billed in euros has the balance button on the list only (ATT-1595), not in the details.
            hasNot("€", "€");
            user.displayName = longName;
            screen.setUserDetails(user);
            screen.setResourceAndUsageDetails(list.items[1]);
            shot("details-price-long-factor");
            screen.forgetBilling();
            hasNot("€", "€");
        }
    };
}

void testBillingScreens(SdlDisplay &display, const std::filesystem::path &screenshots)
{
    for (const char *language : {"de", "en"}) BillingGallery(display, screenshots, language).run();
    Display::transitionToScreen(&Display::initScreen);
    Display::loop();
    State::setDefaultLanguage("de");
}
