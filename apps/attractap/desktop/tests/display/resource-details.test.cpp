#include "fixtures.hpp"

#include <ArduinoJson.h>
#include <fstream>
#include <iostream>

#include "display/shared/resourcePicture.hpp"
#include "display/ui/ui_record.hpp"
#include "display/ui/ui_slots.hpp"

// The resource page with everything it can show at once (reservations, maintenance, introductions, documentation,
// sessions, prices and pictures), per role and state, in German and English (ATT-1581). Each state passes the layout
// check and keeps the four places: the name with its status line, the card, the tiles and the main action. With a
// screenshot directory it is written to <directory>/resource-details/<language>/<name>-<page>.png, one picture per
// scroll position, and layout.tsv lists every button with its place.
namespace
{
    constexpr uint32_t Noon = 1767268800;

    using Brief = API::ResourceBrief;
    using User = ResourceDetailsScreen::UserDetails;
    using FirmwareI18n::Message;

    // A plain picture in the size the server sends; only its colours matter here.
    class TestPicture : public ResourcePicture::Source
    {
    public:
        TestPicture()
        {
            for (int32_t y = 0; y < ResourcePicture::BannerHeight; ++y)
                for (int32_t x = 0; x < ResourcePicture::BannerWidth; ++x)
                {
                    const bool bench = y > 120;
                    const bool machine = x > 150 && x < 350 && y > 50 && y <= 120;
                    const bool window = machine && x > 170 && x < 280 && y > 65 && y < 105;
                    const lv_color_t color = window ? lv_color_make(250, 170, 60) : machine ? lv_color_make(60, 130, 170)
                                             : bench ? lv_color_make(150, 105, 70) : lv_color_make(130 + x / 8, 140 + x / 8, 150 + x / 8);
                    pixels.push_back(lv_color_to_u16(color));
                }
            descriptor.header.magic = LV_IMAGE_HEADER_MAGIC;
            descriptor.header.cf = LV_COLOR_FORMAT_RGB565;
            descriptor.header.w = ResourcePicture::BannerWidth;
            descriptor.header.h = ResourcePicture::BannerHeight;
            descriptor.header.stride = ResourcePicture::BannerWidth * 2;
            descriptor.data = reinterpret_cast<const uint8_t *>(pixels.data());
            descriptor.data_size = pixels.size() * 2;
        }
        const lv_image_dsc_t *image(uint32_t, ResourcePicture::Variant variant) override
        {
            return shown && variant == ResourcePicture::Variant::Banner ? &descriptor : nullptr;
        }
        const lv_image_dsc_t *greyed(uint32_t, ResourcePicture::Variant) override { return nullptr; }
        void want(uint32_t, ResourcePicture::Variant) override {}
        void release(ResourcePicture::Variant) override {}
        uint32_t generation() const override { return changes; }
        void show(bool value)
        {
            shown = value;
            ++changes;
        }

    private:
        std::vector<uint16_t> pixels;
        lv_image_dsc_t descriptor{};
        bool shown = false;
        uint32_t changes = 1;
    };

    struct Slots
    {
        int bookings = -1; // -1: no reservations here at all
        bool mayReserve = true;
        std::array<const char *, 2> status{}; // German, English; none: nullptr
        std::array<const char *, 2> card{};
        bool olderPlugin = false; // buttons and rows in place of the status line and the card
        bool otherPlugin = false; // another plugin fills every slot
        bool taken = false; // the booking of somebody else is running
    };

    struct Case
    {
        const char *name;
        std::function<void(Brief &, User &)> shape;
        Slots slots{};
        bool elsewhere = false;
        uint32_t manage = UINT32_MAX; // the number on "Manage"; UINT32_MAX: no button
        bool picture = false;
        std::vector<API::ResourceFault> faults{};
        // The main action, from left to right, and what a German page says besides.
        std::vector<Message> main{};
        std::vector<const char *> says{};
        std::vector<const char *> saysNot{};
    };

    void price(Brief &b)
    {
        b.price.known = true;
        b.price.perUse = "1,00 EUR";
        b.price.perMinute = "0,25 EUR";
        b.price.factorPercent = 100;
    }

    void runBy(Brief &b, const char *name, bool own)
    {
        b.hasActiveUsage = true;
        b.activeUsageId = 7;
        b.hasOwnUsage = own;
        b.ownUsageId = own ? 7 : 0;
        b.canStart = false;
        b.activeSessionCount = 1;
        std::snprintf(b.activeUser, sizeof(b.activeUser), "%s", own ? "Alex" : "kim");
        std::snprintf(b.activeUserDisplayName, sizeof(b.activeUserDisplayName), "%s", name);
        b.activeStartEpoch = static_cast<uint32_t>(time(nullptr)) - 1426;
    }

    void stopsIn(Brief &b, uint32_t seconds)
    {
        b.hasAutoEnd = b.hasMaxSessionTime = true;
        b.autoEndInSeconds = seconds;
        b.extendLimitInSeconds = seconds + 4 * 3600;
        b.autoEndReceivedMs = millis();
        b.autoEndEpoch = Noon + seconds;
        b.autoEndUtcOffsetMinutes = 60;
    }

    void flowButtons(Brief &b, std::initializer_list<const char *> labels)
    {
        for (const char *label : labels)
        {
            auto &button = b.flowButtons[b.flowButtonCount++];
            std::snprintf(button.id, sizeof(button.id), "flow-%u", b.flowButtonCount);
            std::snprintf(button.label, sizeof(button.label), "%s", label);
        }
    }

    void maintenance(Brief &b, User &, bool manager)
    {
        b.isUnderMaintenance = true;
        b.maintenance.count = 1;
        b.maintenance.reason = "Laserröhre wird getauscht. Bitte nicht einschalten.";
        b.maintenance.start = {Noon - 7200, 60};
        b.maintenance.end = {Noon + 5 * 3600, 60};
        b.canManageMaintenance = b.maintenanceManagement.allowed = b.maintenanceManagement.licensed = manager;
        b.introducers = {"jana", "sam"};
        b.introducerDisplayNames = {"Jana Beck", "Sam Okoye"};
    }

    void canExtendOthers(Brief &b, User &u)
    {
        b.canManageResource = u.canManageResource = u.canEndOtherSessions = true;
        b.canEndOtherSessions = b.canManageSessions = b.canManageMaintenance = true;
        b.maintenanceManagement.allowed = b.maintenanceManagement.licensed = true;
        API::ActiveSession session;
        session.id = 7;
        session.canManage = true;
        std::snprintf(session.displayName, sizeof(session.displayName), "Kim Sommer");
        b.activeSessions = {session};
    }

    void needsIntroduction(Brief &b, User &u, bool asked)
    {
        b.hasIntroduction = u.hasIntroduction = false;
        b.introducers = {"jana", "sam"};
        b.introductionRequest.state = IntroductionRequestInfo::State::Allowed;
        b.introductionRequest.receivers = {"Jana Beck", "Sam Okoye"};
        b.introductionRequest.receiverCount = 4;
        if (asked) b.introductionRequest.requestedAt = 1790251920; // 24 September, with the longest month and a year
        b.introductionRequest.requestedAtUtcOffsetMinutes = 60;
    }

    void withOwnSession(Brief &b, User &)
    {
        runBy(b, "Alex Beispiel", true);
        price(b);
        stopsIn(b, 2 * 3600);
        b.canSwitchProject = true;
        b.ownProjectId = 4;
        b.ownProjectName = "Möbelbau Kita am Stadtpark";
    }

    std::vector<Case> cases()
    {
        const Slots none{};
        const Slots nextBooking{2, true, {"frei bis 14:00", "free until 14:00"}, {"Dann reserviert von Kim bis 15:00", "Then reserved by Kim until 15:00"}};
        const Slots duringSession{1, true, {}, {"Kim ab 14:00", "Kim from 14:00"}};
        const Slots oneBooking{1, true}, mayReserve{0, true};
        const std::vector<API::ResourceFault> fault = {{1, "Shelly Laser: keine Verbindung seit 10 Minuten", "Shelly Laser", {}}};
        std::vector<API::ResourceFault> faults = fault;
        faults.push_back({2, "Absaugung: Filter voll", "Absaugung", {}});
        faults.push_back({3, "Kühlung: Durchfluss zu gering", "Kühlung", {}});
        constexpr uint32_t NoManage = UINT32_MAX;
        return {
            {"01-free-plain", [](Brief &b, User &u) { u.billingCurrency = ""; b.canRequestMaintenance = b.hasDocumentation = false; }, none, false, NoManage, false, {}, {Message::UseResource}, {"Verfügbar", "Projekt", "Keins gewählt"}},
            {"02-free-price", [](Brief &b, User &) { price(b); }, none, false, NoManage, false, {}, {Message::UseResource}},
            {"03-free-reservations", [](Brief &b, User &) { price(b); }, nextBooking, false, NoManage, false, {}, {Message::UseResource}, {"Verfügbar · frei bis 14:00", "Dann reserviert von Kim bis 15:00", "Reservieren", "2 eigene Buchungen"}},
            {"04-free-picture", [](Brief &b, User &) { price(b); }, nextBooking, false, NoManage, true, {}, {Message::UseResource}},
            {"05-free-everything-manager", [](Brief &b, User &u) { price(b); canExtendOthers(b, u); b.activeSessions.clear(); }, {3, true, nextBooking.status, nextBooking.card}, true, 2, true, {}, {Message::UseResource}},
            {"06-no-introduction", [](Brief &b, User &u) { needsIntroduction(b, u, false); }, {0, true, nextBooking.status, nextBooking.card}, false, NoManage, false, {}, {Message::RequestIntroduction}, {"Einweisung nötig", "Einweisung fehlt", "Einweiser: Jana Beck, Sam Okoye +2", "Frei bis 14:00"}},
            {"07-introduction-requested", [](Brief &b, User &u) { needsIntroduction(b, u, true); }, none, false, NoManage, false, {}, {Message::RequestIntroductionAgain}},
            {"08-supervised-start", [](Brief &b, User &u) { needsIntroduction(b, u, false); price(b); b.requiresSupervisor = u.requiresSupervisor = true; }, none, false, NoManage, false, {}, {Message::UseResource}, {"Einweisung fehlt", "Einweisung anfragen", "Preis"}},
            {"10-own-session-plain", [](Brief &b, User &u) { runBy(b, "Alex Beispiel", true); u.billingCurrency = ""; b.canRequestMaintenance = b.hasDocumentation = false; }, none, false, NoManage, false, {}, {Message::EndSession}},
            {"11-own-session-typical", [](Brief &b, User &u) { withOwnSession(b, u); }, none, false, NoManage, false, {}, {Message::EndSession}, {"2,4 kWh · läuft", "Projekt wechseln", "Möbelbau Kita am", "Verbrauch", "Anleitung", "Problem melden"}},
            {"12-own-session-flow-buttons", [](Brief &b, User &u) { withOwnSession(b, u); flowButtons(b, {"Absaugung an", "Absaugung aus"}); }, oneBooking, false, NoManage, false, {}, {Message::EndSession}, {"Absaugung an", "1 eigene Buchung"}},
            {"13-own-session-everything", [](Brief &b, User &u) { withOwnSession(b, u); stopsIn(b, 700); flowButtons(b, {"Absaugung an", "Absaugung aus"}); canExtendOthers(b, u); }, {3, true, {}, duringSession.card}, true, 2, true, {}, {Message::EndSession}, {"Kim ab 14:00"}},
            {"20-in-use-other", [](Brief &b, User &) { runBy(b, "Kim Sommer", false); }, oneBooking, false, NoManage, false, {}, {}, {"Belegt von Kim Sommer"}},
            {"21-in-use-takeover", [](Brief &b, User &) { runBy(b, "Kim Sommer", false); b.allowTakeOver = true; price(b); }, oneBooking, false, NoManage, false, {}, {Message::TakeOver}},
            {"22-in-use-manager", [](Brief &b, User &u) { runBy(b, "Kim Sommer", false); stopsIn(b, 2 * 3600); b.allowTakeOver = true; price(b); canExtendOthers(b, u); }, oneBooking, false, 0, false, {}, {Message::TakeOver, Message::EndSessionOf}, {"Sitzung von Kim beenden", "für Kim"}},
            {"30-shared-free-place", [](Brief &b, User &) { price(b); b.maxParallelSessions = 3; b.activeSessionCount = 2; b.hasActiveUsage = true; b.activeUsageId = 8; std::snprintf(b.activeUser, sizeof(b.activeUser), "kim"); }, mayReserve, false, NoManage, false, {}, {Message::UseResource}, {"In Verwendung 2/3"}},
            {"31-shared-own-session", [](Brief &b, User &u) { withOwnSession(b, u); b.maxParallelSessions = 3; b.activeSessionCount = 2; }, mayReserve, false, NoManage, false, {}, {Message::EndSession}},
            {"40-maintenance-user", [](Brief &b, User &u) { maintenance(b, u, false); }, {1, false}, false, NoManage, false, {}, {}, {"Laserröhre wird getauscht.", "Bitte nicht einschalten.", "Deine Buchungen"}},
            {"41-maintenance-manager", [](Brief &b, User &u) { maintenance(b, u, true); price(b); canExtendOthers(b, u); b.activeSessions.clear(); }, oneBooking, false, 2, false, {}, {Message::UseDespiteMaintenance}, {"Preis"}},
            {"42-fault-user", [](Brief &b, User &) { b.isHealthy = false; }, oneBooking, false, NoManage, false, fault, {}, {"Außer Betrieb"}},
            {"43-fault-manager", [](Brief &b, User &u) { b.isHealthy = false; price(b); canExtendOthers(b, u); b.activeSessions.clear(); }, oneBooking, false, 1, false, fault, {Message::UseDespiteFault}},
            {"44-maintenance-and-fault-manager", [](Brief &b, User &u) { b.isHealthy = false; maintenance(b, u, true); price(b); canExtendOthers(b, u); b.activeSessions.clear(); }, oneBooking, false, 2, true, fault, {Message::UseDespiteMaintenance}, {"Laserröhre wird getauscht."}},
            {"50-door", [](Brief &b, User &) { b.type = 1; }, none, false, NoManage, false, {}, {Message::Lock, Message::Unlock}, {"Tür"}},
            {"51-door-latch-reservations", [](Brief &b, User &) { b.type = 1; b.separateUnlockAndUnlatch = true; }, oneBooking, false, 0, false, {}, {Message::Lock, Message::Unlock, Message::ReleaseLatch}},
            {"52-door-access-only", [](Brief &b, User &) { b.type = 1; b.accessOnly = true; }, none, false, NoManage, false, {}, {Message::Open}},
            // Beyond the variations: long texts, everything at once, and what other servers and plugins send.
            {"60-long-names-own-session", [](Brief &b, User &u) {
                withOwnSession(b, u); stopsIn(b, 700); flowButtons(b, {"Absaugung und Beleuchtung einschalten", "Absaugung aus"});
                std::snprintf(b.name, sizeof(b.name), "Fünf-Achs-CNC-Bearbeitungszentrum Halle 3 Nord");
                b.ownProjectName = "Restaurierung der historischen Treppe im Rathaus"; }, {2, true, {}, duringSession.card}, true, 12, true, {}, {Message::EndSession}},
            {"61-long-names-manager", [](Brief &b, User &u) {
                runBy(b, "Maximiliane-Charlotte von Hohenstein-Wolfenbüttel", false); stopsIn(b, 700); b.allowTakeOver = true; price(b); canExtendOthers(b, u);
                std::snprintf(b.name, sizeof(b.name), "Fünf-Achs-CNC-Bearbeitungszentrum Halle 3 Nord"); }, {2, true, {}, duringSession.card}, true, 12, true, {}, {Message::TakeOver, Message::EndSessionOf}},
            {"62-several-faults", [](Brief &b, User &u) { b.isHealthy = false; canExtendOthers(b, u); b.activeSessions.clear(); }, none, false, 1, false, faults, {Message::UseDespiteFault}, {"Und 2 weitere Störungen"}},
            {"63-several-meters", [](Brief &b, User &u) { withOwnSession(b, u); }, none, false, NoManage, false, {}, {Message::EndSession}, {"Verbrauch"}},
            {"64-booking-without-right", [](Brief &b, User &) { price(b); }, {1, false}, false, NoManage, false, {}, {Message::UseResource}, {"Deine Buchungen"}},
            {"65-other-plugin", [](Brief &b, User &u) { withOwnSession(b, u); }, {2, true, {}, {}, false, true}, false, NoManage, true, {}, {Message::EndSession}, {"Spülen starten", "Filterzustand", "Nächste Reinigung: Freitag", "Materialvorrat niedrig"}},
            {"66-older-plugin", [](Brief &b, User &) { price(b); }, {3, true, {}, {}, true}, false, NoManage, false, {}, {Message::UseResource}, {"Reservieren", "Do 17. Dez., 14:00-15:00", "Fr 18. Dez., 15:00-17:00", "Alle 3 Buchungen", "Frei bis 14:00,"}},
            {"67-own-session-in-maintenance", [](Brief &b, User &u) { withOwnSession(b, u); maintenance(b, u, false); }, none, false, NoManage, false, {}, {Message::EndSession}, {"Kosten bisher", "Sitzung 23:4"}},
            {"68-hidden-name", [](Brief &b, User &u) { runBy(b, "", false); b.activeUser[0] = '\0'; b.allowTakeOver = true; canExtendOthers(b, u); b.activeSessions.front().displayName[0] = '\0'; }, none, false, 0, false, {}, {Message::TakeOver, Message::EndOtherUserSSession}, {"Belegt"}},
            {"70-free-during-a-booking", [](Brief &b, User &) { price(b); }, {1, true, {"reserviert bis 16:00", "reserved until 16:00"}, {"Reserviert von Kim 14:00-16:00", "Reserved by Kim 14:00-16:00"}, false, false, true}, false, NoManage, false, {}, {Message::UseResource}, {"Reserviert bis 16:00"}, {"Verfügbar"}},
            {"71-shared-nobody", [](Brief &b, User &) { price(b); b.maxParallelSessions = 3; }, nextBooking, false, NoManage, false, {}, {Message::UseResource}, {"Verfügbar · frei bis 14:00"}, {"In Verwendung"}},
            {"72-waiting-for-the-first-reading", [](Brief &b, User &u) { withOwnSession(b, u); }, none, false, NoManage, false, {}, {Message::EndSession}, {"Warte auf Messwert", "| läuft |"}, {"Warte auf Messwert · "}},
            {"73-short-reading", [](Brief &b, User &u) { withOwnSession(b, u); }, none, false, NoManage, false, {}, {Message::EndSession}, {"| 2 |"}},
            {"74-in-use-other-in-maintenance", [](Brief &b, User &u) { runBy(b, "Kim Sommer", false); maintenance(b, u, true); b.allowTakeOver = true; price(b); u.canManageResource = true; }, none, false, NoManage, false, {}, {Message::TakeOver, Message::EndSessionOf}, {"Preis", "Kim · 23:4"}},
            {"75-in-use-manager-about-to-stop", [](Brief &b, User &u) { runBy(b, "Kim Sommer", false); stopsIn(b, 700); b.allowTakeOver = true; canExtendOthers(b, u); }, none, false, 0, false, {}, {Message::TakeOver, Message::EndSessionOf}, {"Stoppt in 11:", "Verlängern | für Kim"}},
            {"76-shared-last-place-is-reserved", [](Brief &b, User &) { price(b); b.maxParallelSessions = 3; b.activeSessionCount = 2; b.hasActiveUsage = true; b.activeUsageId = 8; std::snprintf(b.activeUser, sizeof(b.activeUser), "kim"); }, {1, true, {"reserviert bis 16:00", "reserved until 16:00"}, {"Reserviert bis 16:00", "Reserved until 16:00"}, false, false, true}, false, NoManage, false, {}, {Message::UseResource}, {"Reserviert bis 16:00 · 2/3"}, {"Verfügbar"}},
            {"77-door-during-a-booking", [](Brief &b, User &) { b.type = 1; }, {1, true, {"reserviert bis 16:00", "reserved until 16:00"}, {"Reserviert von Kim 14:00-16:00", "Reserved by Kim 14:00-16:00"}, false, false, true}, false, 0, false, {}, {Message::Lock, Message::Unlock}, {"Tür · reserviert bis 16:00", "1 eigene Buchung"}},
            {"78-in-use-other-in-maintenance-about-to-stop", [](Brief &b, User &u) { runBy(b, "Kim Sommer", false); stopsIn(b, 700); maintenance(b, u, true); b.allowTakeOver = true; canExtendOthers(b, u); }, none, false, NoManage, false, {}, {Message::TakeOver, Message::EndSessionOf}, {"Verlängern | Stoppt in 11:"}, {"für Kim"}},
            {"69-door-in-maintenance", [](Brief &b, User &u) { b.type = 1; maintenance(b, u, true); canExtendOthers(b, u); b.activeSessions.clear(); }, none, false, 1, false, {}, {Message::Lock, Message::Unlock}, {"Laserröhre wird getauscht."}},
        };
    }

    void applySlot(const char *owner, const char *slot, const char *key, JsonDocument tree)
    {
        static uint32_t revision = 0;
        JsonDocument payload;
        payload["resourceId"] = 1;
        payload["slot"] = slot;
        payload["revision"] = ++revision;
        payload["owner"] = owner;
        payload["key"] = key;
        payload["serverNowMs"] = 1797340320000ULL;
        payload["tree"] = tree;
        auto *record = ui::allocRecord();
        assert(record);
        assert(ui::parseSlotUpdate(payload.as<JsonObjectConst>(), measureJson(payload), *record) == ui::Verdict::Accept);
        ui::slotCache().apply(*record, millis());
        ui::freeRecord(record);
    }

    JsonObject addNode(JsonArray parent, const char *type, const char *text)
    {
        JsonObject node = parent.add<JsonObject>();
        node["t"] = type;
        node["text"] = text;
        return node;
    }

    JsonObject addButton(JsonArray parent, const char *id, const char *text, const char *variant)
    {
        JsonObject node = addNode(parent, "button", text);
        node["id"] = id;
        node["variant"] = variant;
        return node;
    }

    void applyText(const char *owner, const char *slot, const char *text, const char *tone = nullptr)
    {
        JsonDocument tree;
        tree["t"] = tone ? "badge" : "text";
        if (tone) tree["tone"] = tone;
        tree["text"] = text;
        applySlot(owner, slot, "text", tree);
    }

    // What a reservations plugin sends to a reader that does not announce texts for the status line and the card.
    void applyOlderReservations(bool german)
    {
        JsonDocument actions;
        actions["t"] = "col";
        JsonArray buttons = actions["c"].to<JsonArray>();
        addButton(buttons, "reserve", german ? "Reservieren" : "Reserve", "auto");
        addNode(buttons, "text", german ? "Deine Buchungen" : "Your bookings")["style"] = "small";
        JsonObject first = addButton(buttons, "booking", german ? "Do 17. Dez., 14:00-15:00" : "Thu 17 Dec, 14:00-15:00", "secondary");
        first["value"] = 1;
        first["chevron"] = true;
        JsonObject second = addButton(buttons, "booking", german ? "Fr 18. Dez., 15:00-17:00" : "Fri 18 Dec, 15:00-17:00", "secondary");
        second["value"] = 2;
        second["chevron"] = true;
        addButton(buttons, "bookings", german ? "Alle 3 Buchungen" : "All 3 bookings", "secondary")["chevron"] = true;
        applySlot("reservations", "resource.details.actions", "actions", actions);
        JsonDocument body;
        body["t"] = "col";
        JsonArray rows = body["c"].to<JsonArray>();
        addNode(rows, "text", german ? "Frei bis 14:00," : "Free until 14:00,");
        addNode(rows, "text", german ? "dann reserviert von Kim bis 15:00" : "then reserved by Kim until 15:00");
        applySlot("reservations", "resource.details.body", "body", body);
    }

    // A plugin that fills every slot, also with what is no button among its buttons, and asks for a loud one.
    void applyOtherPlugin()
    {
        JsonDocument actions;
        actions["t"] = "col";
        JsonArray children = actions["c"].to<JsonArray>();
        addNode(children, "text", "Filterzustand");
        JsonObject progress = children.add<JsonObject>();
        progress["t"] = "progress";
        progress["value"] = 40;
        progress["max"] = 100;
        addButton(children, "flush", "Spülen starten", "auto");
        addButton(children, "reset", "Filterzähler der Absauganlage zurücksetzen", "danger")["caption"] = "Zuletzt am 3. Dezember von Jana Beck";
        applySlot("filter", "resource.details.actions", "actions", actions);
        applyText("filter", "resource.details.header", "Materialvorrat niedrig");
        applyText("filter", "resource.details.body", "Nächste Reinigung: Freitag");
        applyText("filter", "resource.details.session", "Filter reicht noch für diese Sitzung");
    }

    // What the reservations plugin sends (reader-screens/actions-slot.ts and reader-ui/texts.ts).
    void applySlots(const Slots &slots, bool german)
    {
        ui::slotCache().clear();
        if (slots.otherPlugin) applyOtherPlugin();
        if (slots.olderPlugin) return applyOlderReservations(german);
        const size_t language = german ? 0 : 1;
        if (slots.status[language]) applyText("reservations", "resource.details.status", slots.status[language], slots.taken ? "warning" : nullptr);
        if (slots.card[language]) applyText("reservations", "resource.details.card", slots.card[language]);
        if (slots.bookings < 0 || (!slots.mayReserve && slots.bookings == 0)) return;
        JsonDocument tree;
        tree["t"] = "button";
        tree["id"] = slots.bookings > 0 ? "bookings" : "reserve";
        tree["text"] = slots.mayReserve ? (german ? "Reservieren" : "Reserve") : (german ? "Deine Buchungen" : "Your bookings");
        if (slots.bookings > 0)
            tree["caption"] = german ? std::to_string(slots.bookings) + (slots.bookings == 1 ? " eigene Buchung" : " eigene Buchungen")
                                     : std::to_string(slots.bookings) + (slots.bookings == 1 ? " booking of yours" : " bookings of yours");
        applySlot("reservations", "resource.details.actions", "actions", tree);
    }

    // Card and tiles; the main action stands below and is made last.
    lv_obj_t *scrollingBody(lv_obj_t *screen)
    {
        lv_obj_t *body = lv_obj_get_child(screen, -2);
        return lv_obj_has_flag(body, LV_OBJ_FLAG_SCROLLABLE) ? body : nullptr;
    }
    lv_obj_t *mainActionOf(lv_obj_t *screen) { return lv_obj_get_child(screen, -1); }

    std::string captionOf(lv_obj_t *object)
    {
        std::string text;
        if (lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN)) return text;
        if (lv_obj_check_type(object, &lv_label_class)) text = lv_label_get_text(object);
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i)
        {
            const std::string more = captionOf(lv_obj_get_child(object, i));
            if (!more.empty()) text += (text.empty() ? "" : " | ") + more;
        }
        for (char &c : text) if (c == '\n' || c == '\t') c = ' ';
        return text;
    }

    void collectButtons(lv_obj_t *object, std::vector<lv_obj_t *> &buttons)
    {
        if (lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN)) return;
        if (lv_obj_check_type(object, &lv_button_class)) return buttons.push_back(object);
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) collectButtons(lv_obj_get_child(object, i), buttons);
    }

    std::vector<lv_obj_t *> buttonsIn(lv_obj_t *object)
    {
        std::vector<lv_obj_t *> buttons;
        collectButtons(object, buttons);
        return buttons;
    }

    // Every button of the page: its distance from the top of the page, its height, and whether the page shows all of it
    // before anybody scrolls.
    void listButtons(std::ofstream &out, const std::string &page, lv_obj_t *body, const lv_area_t &fold)
    {
        for (lv_obj_t *button : buttonsIn(body))
        {
            const lv_area_t area = coordsOf(button);
            out << page << '\t' << captionOf(button) << '\t' << area.y1 - fold.y1 << '\t' << lv_area_get_height(&area) << '\t'
                << (area.y2 <= fold.y2 ? "visible" : area.y1 <= fold.y2 ? "cut" : "below") << '\n';
        }
    }

    bool sameColor(lv_color_t a, lv_color_t b) { return lv_color_to_u32(a) == lv_color_to_u32(b); }

    // Filled with the colour of a main action.
    bool isLoud(lv_obj_t *button)
    {
        const lv_color_t color = lv_obj_get_style_bg_color(button, LV_PART_MAIN);
        return sameColor(color, DisplayTheme::primary()) || sameColor(color, DisplayTheme::warning()) || sameColor(color, DisplayTheme::danger());
    }

    void smallestFont(lv_obj_t *object, int32_t &height)
    {
        if (lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN)) return;
        if (lv_obj_check_type(object, &lv_label_class) && *lv_label_get_text(object))
            height = std::min(height, lv_font_get_line_height(lv_obj_get_style_text_font(object, LV_PART_MAIN)));
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i) smallestFont(lv_obj_get_child(object, i), height);
    }

    lv_obj_t *labelStartingWith(lv_obj_t *object, const std::string &start)
    {
        if (lv_obj_has_flag(object, LV_OBJ_FLAG_HIDDEN)) return nullptr;
        if (lv_obj_check_type(object, &lv_label_class) && std::string(lv_label_get_text(object)).rfind(start, 0) == 0) return object;
        for (uint32_t i = 0; i < lv_obj_get_child_count(object); ++i)
            if (lv_obj_t *found = labelStartingWith(lv_obj_get_child(object, i), start)) return found;
        return nullptr;
    }

    // Amber, red or neither: what the colours of the status line and of the card say about this state.
    struct Looks
    {
        Message status;
        lv_color_t statusColor, cardBorder;
        bool hasCard;
    };
    Looks looksOf(const Case &entry, const Brief &b)
    {
        const bool door = b.type == 1, multi = b.maxParallelSessions > 1, usedByOther = !multi && b.hasActiveUsage && !b.hasOwnUsage;
        const lv_color_t warning = DisplayTheme::warning(), danger = DisplayTheme::danger(), plain = DisplayTheme::border();
        const lv_color_t session = b.hasAutoEnd && b.autoEndInSeconds <= SessionDeadline::WarnSeconds ? warning : plain;
        if (b.isUnderMaintenance) return {Message::InMaintenanceNow, warning, warning, true};
        if (!b.isHealthy) return {Message::OutOfOrder, danger, danger, true};
        if (b.hasOwnUsage) return {Message::OccupiedByYou, DisplayTheme::primary(), session, true};
        if (usedByOther) return {Message::InUseAlt, danger, session, true};
        if (!b.hasIntroduction) return {Message::IntroductionIsNeeded, warning, warning, true};
        if (door) return {Message::DoorCaption, entry.slots.taken ? warning : DisplayTheme::primary(), plain, false};
        // A warning of a plugin stands in place of "Available"; its text is in `says`.
        return {entry.slots.taken ? Message::Count : Message::Available, entry.slots.taken ? warning : DisplayTheme::success(), plain, b.price.known};
    }

    // Where a tile belongs, by its first line; -1: the button of a flow or of another plugin.
    int rankOf(const std::string &caption)
    {
        static const std::vector<std::vector<const char *>> order = {
            {"Preis", "Kosten bisher"}, {"Verlängern"}, {"Projekt"}, {"Einweisung anfragen", "Erneut anfragen"},
            {"Reservieren", "Deine Buchungen"}, {"Verbrauch"}, {"Anleitung"}, {"Problem melden"}};
        for (size_t i = 0; i < order.size(); ++i)
            for (const char *start : order[i])
                if (caption.rfind(start, 0) == 0) return static_cast<int>(i);
        return -1;
    }

    // The rules every variation keeps (ATT-1581), for the part that does not scroll and for the tiles.
    void expectFourPlaces(const Case &entry, const Brief &brief, lv_obj_t *screen, lv_obj_t *body)
    {
        const bool german = State::getActiveLanguage() == "de";
        const auto check = [&](bool holds, const char *rule) {
            if (!holds) std::fprintf(stderr, "PLACES %s [%s]: %s\n", entry.name, State::getActiveLanguage().c_str(), rule);
            assert(holds || std::getenv("LAYOUT_REPORT"));
        };
        constexpr int32_t ScreenSize = 480, FooterTop = ScreenSize - 22;
        lv_obj_t *mainRow = mainActionOf(screen);
        const lv_area_t places = coordsOf(body);
        const auto mains = buttonsIn(mainRow);
        check(mains.size() == entry.main.size(), "other main buttons than expected");
        for (size_t i = 0; i < mains.size(); ++i)
        {
            const lv_area_t area = coordsOf(mains[i]);
            check(area.x1 >= 20 && area.x2 < ScreenSize - 20 && area.y1 > places.y2 && area.y2 < FooterTop, "a main button is not fully visible");
            check(lv_area_get_height(&area) == 60, "a main button has another height");
            check(i == 0 || area.x1 > coordsOf(mains[i - 1]).x2, "main buttons overlap");
            if (entry.main[i] != Message::EndSessionOf)
                check(captionOf(mains[i]).find(FirmwareI18n::Text(entry.main[i]).render(State::getActiveLanguage())) != std::string::npos, "another main action");
        }
        const size_t loud = std::count_if(mains.begin(), mains.end(), isLoud);
        const bool door = !entry.main.empty() && (entry.main[0] == Message::Lock || entry.main[0] == Message::Open);
        const bool quiet = mains.empty() || entry.main[0] == Message::RequestIntroductionAgain;
        if (!door) check(loud == (quiet ? 0 : 1), "not exactly one loud main action");
        // Without a main action the tiles use its place.
        check(!mains.empty() || places.y2 > 430, "room is kept for a main action that does not exist");

        const Looks looks = looksOf(entry, brief);
        const std::string status = looks.status == Message::Count ? (german ? "Reserviert bis" : "Reserved until")
                                                                  : FirmwareI18n::Text(looks.status).render(State::getActiveLanguage());
        // The main action is no label of the status line: the search goes from top to bottom.
        lv_obj_t *statusLabel = labelStartingWith(screen, status == "In Benutzung" ? "Belegt" : status);
        check(statusLabel && sameColor(lv_obj_get_style_text_color(statusLabel, LV_PART_MAIN), looks.statusColor), "the status line has another text or colour");

        // The card comes first, the tiles last.
        lv_obj_t *card = lv_obj_get_child(body, 0);
        check(lv_obj_has_flag(card, LV_OBJ_FLAG_HIDDEN) != looks.hasCard, "a card that should not be there, or none");
        if (looks.hasCard)
        {
            check(sameColor(lv_obj_get_style_border_color(card, LV_PART_MAIN), looks.cardBorder), "the card has another colour");
            const lv_area_t area = coordsOf(card);
            check(area.x1 == 20 && lv_area_get_width(&area) == 440 && lv_area_get_height(&area) == 84, "the card has another place or size");
        }
        const auto tiles = buttonsIn(lv_obj_get_child(body, -1));
        check(!tiles.empty(), "no tiles");
        int last = -1;
        for (lv_obj_t *tile : tiles)
        {
            if (const int rank = german ? rankOf(captionOf(tile)) : -1; rank >= 0)
            {
                check(rank > last, "the tiles have another order");
                last = rank;
            }
            const lv_area_t area = coordsOf(tile);
            check(!isLoud(tile), "a tile looks like the main action");
            check(lv_area_get_width(&area) == 215 && lv_area_get_height(&area) == 60, "a tile has another size");
            check((area.x1 == 20 || area.x1 == 245), "a tile is outside the two columns");
        }
        if (lv_obj_get_scroll_bottom(body) > 0)
        {
            // The next row looks out, so one sees that there is more. Where a plugin puts so much above the tiles that the
            // first of them starts below the fold, its texts and the scrollbar have to say it.
            lv_obj_t *grid = lv_obj_get_child(body, -1);
            bool looksOut = tiles.empty() || coordsOf(tiles.front()).y1 > places.y2;
            for (uint32_t i = 0; i < lv_obj_get_child_count(grid); ++i)
            {
                const lv_area_t area = coordsOf(lv_obj_get_child(grid, i));
                looksOut = looksOut || (area.y1 < places.y2 - 4 && area.y2 > places.y2);
            }
            check(looksOut, "the page ends between two rows of tiles");
            // A finger anywhere in this area scrolls it: also between the tiles and on a card that opens nothing.
            for (int32_t y = places.y1 + 4; y < places.y2; y += 8)
                for (const int32_t x : {24, 120, 240, 360, 456})
                {
                    lv_point_t finger{x, y};
                    lv_obj_t *touched = lv_indev_search_obj(screen, &finger);
                    while (touched && touched != body) touched = lv_obj_has_flag(touched, LV_OBJ_FLAG_SCROLL_CHAIN_VER) ? lv_obj_get_parent(touched) : nullptr;
                    check(touched == body, "a swipe that starts here does not scroll the page");
                }
        }
        int32_t height = INT32_MAX;
        smallestFont(screen, height);
        check(height >= lv_font_get_line_height(&attractap_font_montserrat_latin1_14), "a text is smaller than normal small text");
        const std::string page = captionOf(screen);
        if (looks.status == Message::IntroductionIsNeeded)
            check(page.find(FirmwareI18n::Text(Message::IntroductionRequired).render(State::getActiveLanguage())) != std::string::npos, "the title of the card is cut off");
        if (german)
            for (const char *text : entry.says)
                check(page.find(text) != std::string::npos, text);
        if (german)
            for (const char *text : entry.saysNot)
                check(page.find(text) == std::string::npos, text);
    }
}

// A thumb that scrolls the page often starts on the main action. Only a finger that also lifts there has pressed it.
void testSwipeFromMainAction(SdlDisplay &display)
{
    static lv_indev_data_t finger{};
    static int clicks;
    auto &screen = Display::resourceDetailsScreen;
    Brief brief{};
    User user{};
    brief.id = 1;
    brief.isHealthy = brief.accessKnown = brief.hasIntroduction = true;
    brief.canRequestMaintenance = brief.hasDocumentation = true;
    flowButtons(brief, {"Absaugung an", "Absaugung aus"});
    withOwnSession(brief, user);
    screen.setResourceAndUsageDetails(brief);
    Display::transitionToScreen(&screen);
    lv_indev_t *touch = lv_indev_create();
    lv_indev_set_type(touch, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(touch, [](lv_indev_t *, lv_indev_data_t *data) { *data = finger; });
    const auto settle = [&] {
        Display::loop();
        for (int i = 0; i < 12; ++i) { lv_timer_handler(); SDL_Delay(5); }
        assert(display.pollEvents());
    };
    settle();
    lv_obj_update_layout(screen.getScreen());
    const auto count = [](lv_event_t *) { ++clicks; };
    std::vector<lv_obj_t *> buttons = buttonsIn(screen.getScreen());
    for (lv_obj_t *button : buttons) lv_obj_add_event_cb(button, count, LV_EVENT_CLICKED, nullptr);
    lv_obj_t *mainButton = buttonsIn(mainActionOf(screen.getScreen())).front();
    const lv_area_t area = coordsOf(mainButton);
    const auto move = [&](int32_t y, lv_indev_state_t state) { finger.point = {120, y}; finger.state = state; settle(); };
    clicks = 0;
    for (const int32_t end : {area.y1 - 30, area.y1 - 200})
    {
        for (int32_t y = area.y1 + 30; y > end; y -= 15) move(y, LV_INDEV_STATE_PRESSED);
        move(end, LV_INDEV_STATE_PRESSED);
        move(end, LV_INDEV_STATE_RELEASED);
        assert(clicks == 0); // neither the main action nor the tile where the finger lifts
    }
    // Without the way the button works, also with a finger that trembles.
    move(area.y1 + 30, LV_INDEV_STATE_PRESSED);
    move(area.y1 + 38, LV_INDEV_STATE_PRESSED);
    move(area.y1 + 38, LV_INDEV_STATE_RELEASED);
    assert(clicks == 1);
    for (lv_obj_t *button : buttons) lv_obj_remove_event_cb(button, count);
    std::cout << "PASS a swipe from the main action presses nothing" << std::endl;

    // New texts of a plugin, and a tile that comes, leave the page where the person scrolled it to.
    lv_obj_t *body = scrollingBody(screen.getScreen());
    applyText("filter", "resource.details.header", "Materialvorrat niedrig");
    screen.refreshUiSlots();
    settle();
    // To the end: while the old text is gone the page is shorter than that.
    lv_obj_scroll_to_y(body, lv_obj_get_scroll_y(body) + lv_obj_get_scroll_bottom(body), LV_ANIM_OFF);
    const int32_t scrolled = lv_obj_get_scroll_y(body);
    assert(scrolled > 60);
    applyText("filter", "resource.details.header", "Materialvorrat sehr niedrig");
    screen.refreshUiSlots();
    settle();
    assert(lv_obj_get_scroll_y(body) == scrolled);
    applySlots({1, true}, true);
    screen.refreshUiSlots();
    settle();
    assert(captionOf(body).find("1 eigene Buchung") != std::string::npos && lv_obj_get_scroll_y(body) == scrolled);
    std::cout << "PASS new plugin content leaves the page where it was scrolled to" << std::endl;

    // What a button does changes while a finger is on it: the finger meant the button it saw.
    static std::vector<int> pressed;
    screen.setButtonClickCallback([](ResourceDetailsScreen::ButtonClickEventData data) { pressed.push_back(data.buttonClickType); });
    const auto tapThrough = [&](const Brief &before, const Brief &after, lv_area_t target) {
        screen.setResourceAndUsageDetails(before);
        settle();
        pressed.clear();
        finger.point = {(target.x1 + target.x2) / 2, (target.y1 + target.y2) / 2};
        finger.state = LV_INDEV_STATE_PRESSED; settle();
        screen.setResourceAndUsageDetails(after); settle();
        finger.state = LV_INDEV_STATE_RELEASED; settle();
        return pressed.size();
    };
    Brief free{};
    free.id = 1;
    free.isHealthy = free.accessKnown = free.hasIntroduction = free.canManageMaintenance = free.maintenanceSupported = true;
    User manager{"Alex", true, true, false, false, true, true, "Alex Beispiel", "EUR"};
    screen.setUserDetails(manager);
    Brief blocked = free, running = free, broken = free;
    maintenance(blocked, manager, true);
    runBy(running, "Alex Beispiel", true);
    broken.isHealthy = false;
    screen.setResourceAndUsageDetails(free);
    settle();
    const lv_area_t mainPlace = coordsOf(buttonsIn(mainActionOf(screen.getScreen())).front());
    assert(tapThrough(free, free, mainPlace) == 1);
    assert(tapThrough(free, blocked, mainPlace) == 0);  // "Use resource" became "Use despite maintenance"
    assert(tapThrough(free, running, mainPlace) == 0);  // ... "End session"
    assert(tapThrough(blocked, free, mainPlace) == 0);
    screen.setResourceAndUsageDetails(broken);
    settle();
    const lv_area_t cardPlace = coordsOf(lv_obj_get_child(scrollingBody(screen.getScreen()), 0));
    assert(tapThrough(broken, broken, cardPlace) == 1);
    assert(tapThrough(broken, free, cardPlace) == 0);   // the fault has gone, and with it the card
    screen.setButtonClickCallback(nullptr);
    lv_indev_delete(touch);
    ui::slotCache().clear();
    std::cout << "PASS a finger on a button that changes presses nothing" << std::endl;
}

void testResourceDetails(SdlDisplay &display, const std::filesystem::path &screenshots)
{
    testSwipeFromMainAction(display);
    static TestPicture picture;
    ResourcePicture::Source *previous = ResourcePicture::source();
    ResourcePicture::setSource(&picture);
    auto &screen = Display::resourceDetailsScreen;
    for (const char *language : {"de", "en"})
    {
        State::setDefaultLanguage(language);
        const bool german = std::string(language) == "de";
        const std::filesystem::path directory = screenshots.empty() ? std::filesystem::path() : screenshots / "resource-details" / language;
        std::ofstream table;
        if (!directory.empty())
        {
            std::filesystem::create_directories(directory);
            table.open(directory / "layout.tsv");
        }
        for (const Case &entry : cases())
        {
            Display::transitionToScreen(&Display::initScreen);
            Display::loop();
            Brief brief{};
            brief.id = 1;
            brief.isHealthy = brief.accessKnown = brief.hasIntroduction = brief.maintenanceSupported = true;
            brief.canRequestMaintenance = brief.hasDocumentation = true;
            std::snprintf(brief.name, sizeof(brief.name), "Lasercutter");
            brief.description = "Epilog Zing 40 W, Raum 1.12";
            User user{"Alex", false, true, false, false, false, true, "Alex Beispiel", "EUR"};
            entry.shape(brief, user);
            if (brief.type == 1) std::snprintf(brief.name, sizeof(brief.name), german ? "Werkstatttür" : "Workshop door"), brief.description = "";

            picture.show(entry.picture);
            applySlots(entry.slots, german);
            screen.setResourceAndUsageDetails(brief);
            screen.setUserDetails(user);
            screen.setSessionTimeoutTime(millis() + 25000);
            screen.setManageButton(entry.manage != UINT32_MAX, entry.manage == UINT32_MAX ? 0 : entry.manage);
            screen.setFaults(1, entry.faults);
            API::SessionElsewhere elsewhere;
            elsewhere.id = 9;
            std::snprintf(elsewhere.resourceName, sizeof(elsewhere.resourceName), "Tischkreissäge");
            elsewhere.runningSeconds = 108 * 60;
            elsewhere.receivedMs = millis();
            elsewhere.deadline.hasAutoEnd = true;
            elsewhere.deadline.inSeconds = 600;
            elsewhere.deadline.receivedMs = millis();
            screen.setSessionsElsewhere(entry.elsewhere ? std::vector{elsewhere} : std::vector<API::SessionElsewhere>{}, entry.elsewhere ? 1 : 0);
            if (brief.hasOwnUsage)
            {
                API::UsageStats stats{};
                stats.resourceId = 1;
                stats.usageId = 7;
                stats.meters.push_back({});
                // What the server sends: a number, and the unit in the name of the meter.
                stats.meters.back().name = german ? "Strom (kWh)" : "Power (kWh)";
                stats.meters.back().value = "2.4";
                const std::string name = entry.name;
                if (name == "63-several-meters")
                {
                    stats.meters.back().formattedRate = "0,35 EUR";
                    stats.meters.back().creditsPerUnit = 350000;
                    stats.meters.push_back({"Druckluft", "", -1, ""});
                    stats.meters.push_back({"Kühlwasser (l)", "12.5", -1, ""});
                }
                if (name == "73-short-reading") stats.meters.back() = {"Gefertigte Teile", "2", -1, ""};
                else stats.operatingDurationMs = 754000, stats.isOperating = 1;
                stats.cost.known = brief.price.known;
                stats.cost.state = API::SessionCost::State::Amount;
                stats.cost.total = "7,09 EUR";
                if (name == "72-waiting-for-the-first-reading")
                    stats.meters.back().value = "", stats.cost.total = "", stats.cost.state = API::SessionCost::State::Waiting;
                screen.setUsageStats(stats);
            }
            Display::transitionToScreen(&screen);
            lv_obj_t *body = scrollingBody(screen.getScreen());
            assert(body);
            const auto settle = [&] {
                Display::loop();
                for (int i = 0; i < 8; ++i)
                {
                    lv_timer_handler();
                    SDL_Delay(5);
                }
                lv_obj_update_layout(screen.getScreen());
            };
            settle();
            const lv_area_t fold = coordsOf(body);
            if (table)
            {
                const int32_t height = lv_obj_get_height(body) + lv_obj_get_scroll_bottom(body);
                table << entry.name << "\t#page\t" << fold.y1 << '\t' << lv_obj_get_height(body) << '\t' << height << '\n';
                listButtons(table, entry.name, body, fold);
            }
            expectFourPlaces(entry, brief, screen.getScreen(), body);
            for (int page = 1;; ++page)
            {
                expectCleanLayout(entry.name);
                lv_refr_now(nullptr);
                assert(display.pollEvents());
                screenshotScreen(directory, std::string(entry.name) + "-" + std::to_string(page) + ".png");
                if (lv_obj_get_scroll_bottom(body) <= 0) break;
                lv_obj_scroll_by_bounded(body, 0, -(lv_obj_get_height(body) - 20), LV_ANIM_OFF);
                if (table) table << entry.name << "\t#scroll\t" << lv_obj_get_scroll_y(body) << "\t0\t0\n";
                settle();
            }
            // A new list while somebody reads further down.
            const int32_t scrolled = lv_obj_get_scroll_y(body);
            screen.setResourceAndUsageDetails(brief);
            settle();
            assert(lv_obj_get_scroll_y(body) == scrolled);
        }
        std::cout << "PASS resource details in every variation (" << language << ")" << std::endl;
    }
    ui::slotCache().clear();
    screen.setManageButton(false, 0);
    screen.setFaults(1, {});
    screen.setSessionsElsewhere({}, 0);
    Display::transitionToScreen(&Display::initScreen);
    Display::loop();
    picture.show(false);
    ResourcePicture::setSource(previous);
    State::setDefaultLanguage("de");
}
