#include "workflow.hpp"

void ReaderWorkflow::testUsageStats()
{
    const auto statsRequest = server.last("RESOURCE_USAGE_STATS")["data"]["payload"]["requestId"].as<uint32_t>();
    assert(server.last("RESOURCE_USAGE_STATS")["data"]["payload"]["resourceId"].as<uint32_t>() == 1);
    auto stats = [&](uint32_t request, uint32_t usage, const char *values) {
        server.push("RESOURCE_USAGE_STATS", "{\"resourceId\":1,\"requestId\":" + std::to_string(request) +
            ",\"usage\":{\"id\":" + std::to_string(usage) + "," + values + "}}");
        pump(600); // an open consumption page follows twice a second
    };
    const auto shown = [](const char *text) { auto *found = label(lv_screen_active(), text); return found && lv_obj_is_visible(found); };
    const auto onConsumption = [] { return lv_screen_active() == Display::factsScreen.getScreen(); };
    const auto onDetails = [] { return lv_screen_active() == Display::resourceDetailsScreen.getScreen(); };
    // Nothing is known yet: no tile, and no invented value on the card.
    assert(!shown("Verbrauch"));
    display.capture(output, "05c-usage-stats-waiting");
    stats(statsRequest, 99,
          "\"meters\":[{\"name\":\"Heartbeats\",\"value\":null,\"creditsPerUnit\":0,\"formattedRate\":\"0,00 EUR\"}]");
    assert(shown("Warte auf Messwert") && shown("Verbrauch"));
    click("Verbrauch");
    assert(onConsumption() && shown("Heartbeats") && shown("Warte auf Messwert") && shown("0,00 EUR / Wert"));
    stats(statsRequest, 99,
          "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"9007199254740993.125\",\"creditsPerUnit\":9007199254740991,\"formattedRate\":\"90.071.992.547.409,91 EUR\"}]");
    assert(shown("9007199254740993,125") && shown("90.071.992.547.409,91 EUR / Wert"));
    stats(statsRequest, 99,
          "\"meters\":[{\"name\":\"Energy (kWh)\",\"value\":\"0.125\",\"creditsPerUnit\":30,\"formattedRate\":\"0,30 EUR\"},"
          "{\"name\":\"Heartbeats\",\"value\":\"0\",\"creditsPerUnit\":0,\"formattedRate\":\"0,00 EUR\"}],\"operatingDurationMs\":123000,\"isOperating\":true");
    assert(shown("Energy (kWh)") && shown("0,125") && shown("0,30 EUR / Wert") && shown("Heartbeats") && shown("0") && shown("0,00 EUR / Wert"));
    assert(shown("Betriebszeit") && shown("00:02:03 · Läuft"));
    display.capture(output, "05f-usage-stats-captured-rates");
    stats(statsRequest, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"0.125\"}],\"operatingDurationMs\":123000,\"isOperating\":true");
    assert(shown("0,125") && !shown("Energy (kWh)") && !shown("0,00 EUR / Wert"));
    display.capture(output, "05d-usage-stats-running");
    // Replies for earlier requests or another usage cannot overwrite the displayed reading.
    stats(statsRequest - 1, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"9\"}]");
    stats(statsRequest, 100, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"9\"}]");
    assert(shown("0,125"));
    stats(statsRequest, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"0\"}],\"operatingDurationMs\":0,\"isOperating\":false");
    assert(shown("0") && shown("00:00:00 · Leerlauf"));
    display.capture(output, "05e-usage-stats-idle");
    stats(statsRequest, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"0.125\"}],\"operatingDurationMs\":null,\"isOperating\":null");
    assert(shown("Keine Daten"));
    // Neither a meter nor an operating time: the page has nothing to show and closes.
    stats(statsRequest, 99, "\"meters\":[],\"operatingDurationMs\":null,\"isOperating\":null");
    assert(onDetails() && !shown("Verbrauch"));
    // The card has the first meter and the state in short.
    stats(statsRequest, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"0.125\"}],\"operatingDurationMs\":123000,\"isOperating\":true");
    assert(shown("Heartbeats: 0,125 · läuft"));
    display.capture(output, "05-details-running");
    click("Verbrauch"); click(LV_SYMBOL_LEFT);
    assert(onDetails());
    lv_obj_send_event(lv_screen_active(), LV_EVENT_PRESSED, nullptr);
    const auto pollsBefore = server.count("RESOURCE_USAGE_STATS");
    pump(10000);
    assert(server.count("RESOURCE_USAGE_STATS") > pollsBefore);
    const auto latestStatsRequest = server.last("RESOURCE_USAGE_STATS")["data"]["payload"]["requestId"].as<uint32_t>();
    stats(latestStatsRequest, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"0.250\"}],\"operatingDurationMs\":130000,\"isOperating\":false");
    assert(shown("Heartbeats: 0,250 · Leerlauf"));
    // Changing sessions clears A's cached reading before B's reply arrives.
    activeUsageId = 100; list();
    const auto replacementStatsRequest = server.last("RESOURCE_USAGE_STATS")["data"]["payload"]["requestId"].as<uint32_t>();
    assert(replacementStatsRequest != latestStatsRequest);
    assert(!shown("Heartbeats: 0,250 · Leerlauf") && !shown("Verbrauch"));
    stats(latestStatsRequest, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"9\"}]");
    assert(!shown("9") && !shown("Verbrauch"));
    stats(replacementStatsRequest, 100, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"0.500\"}]");
    stats(latestStatsRequest, 99, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"9\"}]");
    server.push("RESOURCE_USAGE_STATS", "{\"resourceId\":1,\"requestId\":" + std::to_string(latestStatsRequest) + ",\"usage\":null}");
    pump();
    assert(shown("Heartbeats: 0,500"));
    // Ending a session while its lookup is outstanding keeps the reading away, and closes an open consumption page.
    click("Verbrauch");
    assert(onConsumption());
    activeUsageId = 101; list();
    const auto endingStatsRequest = server.last("RESOURCE_USAGE_STATS")["data"]["payload"]["requestId"].as<uint32_t>();
    active = false; list(); pump(600);
    assert(onDetails());
    stats(endingStatsRequest, 101, "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"9\"}]");
    assert(!shown("9") && !shown("Warte auf Messwert") && !shown("Verbrauch"));
    active = true; activeUsageId = 99; list();
    stats(server.last("RESOURCE_USAGE_STATS")["data"]["payload"]["requestId"].as<uint32_t>(), 99,
          "\"meters\":[{\"name\":\"Heartbeats\",\"value\":\"0.250\"}],\"operatingDurationMs\":130000,\"isOperating\":false");
    auto *backButton = lv_obj_get_parent(label(lv_screen_active(), LV_SYMBOL_LEFT));
    auto *logoutButton = lv_obj_get_parent(label(lv_screen_active(), "Abmelden"));
    assert(lv_obj_get_parent(backButton) == lv_obj_get_parent(logoutButton));
    assert(lv_obj_get_child(lv_obj_get_parent(backButton), 0) == backButton);
    lv_obj_add_state(backButton, LV_STATE_PRESSED);
    lv_obj_add_state(logoutButton, LV_STATE_PRESSED);
    pump(200);
    for (auto *button : {backButton, logoutButton}) {
        lv_area_t bounds, parent; lv_obj_get_coords(button, &bounds); lv_obj_get_coords(lv_obj_get_parent(button), &parent);
        assert(bounds.y1 == 20 && bounds.y1 >= parent.y1 && bounds.y2 <= parent.y2);
        assert(lv_obj_get_style_transform_width(button, LV_PART_MAIN) == 0);
        assert(lv_obj_get_style_transform_height(button, LV_PART_MAIN) == 0);
    }
    display.capture(output, "05b-header-pressed");
    lv_obj_remove_state(backButton, LV_STATE_PRESSED);
    lv_obj_remove_state(logoutButton, LV_STATE_PRESSED);
}
