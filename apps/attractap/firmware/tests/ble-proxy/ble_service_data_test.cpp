// Host tests of service data (AD types 0x16, 0x20, 0x21; `capabilities.ble.serviceData`): parsing with its bounds,
// the `serviceDataUuids` filter of scans and watches, the wire shape and the watch's change detection.
#include "ble_test_support.hpp"
#include "ble_adv.hpp"
#include "ble_capability.hpp"
#include "ble_watch.hpp"

namespace bletest
{
    namespace
    {
        // Matter's commissionable advertisement: 16-bit UUID 0xfff6 as service data only.
        constexpr const char *FFF6 = "0000fff6-0000-1000-8000-00805f9b34fb";

        std::vector<uint8_t> serviceData16(uint16_t uuid, std::vector<uint8_t> data)
        {
            std::vector<uint8_t> out = {static_cast<uint8_t>(data.size() + 3), 0x16, static_cast<uint8_t>(uuid),
                                        static_cast<uint8_t>(uuid >> 8)};
            out.insert(out.end(), data.begin(), data.end());
            return out;
        }

        std::string uuidText(const Uuid &uuid)
        {
            char text[37];
            formatUuid(uuid, text);
            return text;
        }

        bool parses(const char *type, const std::string &payload)
        {
            JsonDocument doc;
            expect(!deserializeJson(doc, payload), "test payload is JSON");
            Command command;
            Error error;
            return parseCommand(type, doc.as<JsonObjectConst>(), command, error);
        }

        std::string scanWith(const std::string &filter)
        {
            return "{\"v\":1,\"sessionId\":\"scan-1\",\"requestId\":1,\"durationMs\":3000,\"filter\":{" + filter + "}}";
        }

        std::string list(size_t count, const char *uuid)
        {
            std::string out = "[";
            for (size_t i = 0; i < count; i++) out += std::string(i ? "," : "") + "\"" + uuid + "\"";
            return out + "]";
        }

        void parsesEveryUuidWidth()
        {
            Advertisement ad;
            const auto matter = serviceData16(0xfff6, {0x00, 0x01, 0x0f, 0xf1, 0xff, 0x01, 0x80, 0x00});
            mergeAdvertisingData(matter.data(), matter.size(), ad);
            expect(ad.serviceData.size() == 1 && uuidText(ad.serviceData[0].uuid) == FFF6 &&
                       ad.serviceData[0].length == 8 && ad.serviceData[0].data[3] == 0xf1,
                   "16-bit service data: the UUID in 128-bit form, the bytes after it");
            expect(ad.serviceUuids.empty(), "service data is no service UUID");

            const uint8_t uuid32[] = {7, 0x20, 0x78, 0x56, 0x34, 0x12, 0xaa, 0xbb};
            mergeAdvertisingData(uuid32, sizeof uuid32, ad);
            expect(ad.serviceData.size() == 2 && uuidText(ad.serviceData[1].uuid) == "12345678-0000-1000-8000-00805f9b34fb" &&
                       ad.serviceData[1].length == 2,
                   "32-bit service data");

            uint8_t uuid128[19] = {18, 0x21};
            for (int i = 0; i < 16; i++) uuid128[2 + i] = static_cast<uint8_t>(i);
            uuid128[18] = 0x42;
            mergeAdvertisingData(uuid128, sizeof uuid128, ad);
            expect(ad.serviceData.size() == 3 && uuidText(ad.serviceData[2].uuid) == "0f0e0d0c-0b0a-0908-0706-050403020100" &&
                       ad.serviceData[2].length == 1 && ad.serviceData[2].data[0] == 0x42,
                   "128-bit service data, reversed from air order");

            // The scan response repeats a UUID: its data replaces the old one, no second entry.
            const auto again = serviceData16(0xfff6, {9});
            mergeAdvertisingData(again.data(), again.size(), ad);
            expect(ad.serviceData.size() == 3 && ad.serviceData[0].length == 1 && ad.serviceData[0].data[0] == 9,
                   "the same UUID again replaces its data");

            // No data after the UUID is still an entry.
            Advertisement empty;
            const uint8_t bare[] = {3, 0x16, 0xf6, 0xff};
            mergeAdvertisingData(bare, sizeof bare, empty);
            expect(empty.serviceData.size() == 1 && empty.serviceData[0].length == 0, "an entry without data");
        }

        void malformedAndOversizedStructuresAreSkipped()
        {
            Advertisement ad;
            // Too short for its UUID: skipped, the parse goes on with the next structure.
            const uint8_t shortUuid[] = {2, 0x16, 0xf6, 5, 0x09, 'D', 'e', 'm', 'o'};
            mergeAdvertisingData(shortUuid, sizeof shortUuid, ad);
            expect(ad.serviceData.empty() && ad.name == "Demo", "a 16-bit structure with one byte is skipped");
            const uint8_t short128[] = {9, 0x21, 1, 2, 3, 4, 5, 6, 7, 8};
            mergeAdvertisingData(short128, sizeof short128, ad);
            expect(ad.serviceData.empty(), "a 128-bit structure shorter than its UUID is skipped");

            // Truncated: the length runs past the payload, the parse ends.
            const uint8_t truncated[] = {10, 0x16, 0xf6, 0xff, 1, 2};
            mergeAdvertisingData(truncated, sizeof truncated, ad);
            expect(ad.serviceData.empty(), "a truncated structure is ignored");

            // More than MAX_SERVICE_DATA_BYTES (only possible beyond a legacy packet): skipped, never truncated.
            const auto big = serviceData16(0xfff6, std::vector<uint8_t>(MAX_SERVICE_DATA_BYTES + 1, 7));
            mergeAdvertisingData(big.data(), big.size(), ad);
            expect(ad.serviceData.empty(), "oversized service data is skipped");
            const auto biggest = serviceData16(0xfff6, std::vector<uint8_t>(MAX_SERVICE_DATA_BYTES, 7));
            mergeAdvertisingData(biggest.data(), biggest.size(), ad);
            expect(ad.serviceData.size() == 1 && ad.serviceData[0].length == MAX_SERVICE_DATA_BYTES,
                   "MAX_SERVICE_DATA_BYTES fit");

            // At most MAX_SERVICE_DATA_ENTRIES distinct UUIDs; known ones still update.
            Advertisement many;
            for (uint16_t i = 0; i < MAX_SERVICE_DATA_ENTRIES + 3; i++)
            {
                const auto entry = serviceData16(static_cast<uint16_t>(0x1800 + i), {static_cast<uint8_t>(i)});
                mergeAdvertisingData(entry.data(), entry.size(), many);
            }
            expect(many.serviceData.size() == MAX_SERVICE_DATA_ENTRIES, "entries are bounded");
            const auto update = serviceData16(0x1800, {0xee});
            mergeAdvertisingData(update.data(), update.size(), many);
            expect(many.serviceData[0].data[0] == 0xee, "a known UUID still updates at the bound");
        }

        void filtersParseAndAreBounded()
        {
            Command scan = make("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]"));
            expect(scan.filterServiceData.size() == 1 && uuidText(scan.filterServiceData[0]) == FFF6 &&
                       scan.filterServices.empty(),
                   "a scan filter on service data alone");
            expect(parses("BLE_SCAN", scanWith("\"serviceDataUuids\":" + list(MAX_FILTER_UUIDS, FFF6))),
                   "MAX_FILTER_UUIDS service data UUIDs");
            expect(!parses("BLE_SCAN", scanWith("\"serviceDataUuids\":" + list(MAX_FILTER_UUIDS + 1, FFF6))),
                   "more are refused");
            expect(!parses("BLE_SCAN", scanWith("\"serviceDataUuids\":\"" + std::string(FFF6) + "\"")),
                   "a string is no list");
            expect(!parses("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"fff6\"]")), "short UUIDs are not from the API");
            expect(!parses("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"0000FFF6-0000-1000-8000-00805F9B34FB\"]")),
                   "uppercase is not from the API");

            Command watch = make("BLE_WATCH_SET", "{\"v\":1,\"requestId\":7,\"filters\":[{\"id\":4,\"serviceDataUuids\":[\"" +
                                                      std::string(FFF6) + "\"]},{\"id\":5,\"serviceDataUuids\":null,"
                                                                          "\"manufacturerIds\":[1]}]}");
            expect(watch.watchFilters.size() == 2 && watch.watchFilters[0].serviceData.size() == 1 &&
                       watch.watchFilters[1].serviceData.empty(),
                   "watch filters take serviceDataUuids, null is none");
            expect(!parses("BLE_WATCH_SET", "{\"v\":1,\"requestId\":7,\"filters\":[{\"id\":4,\"serviceDataUuids\":" +
                                                list(MAX_FILTER_UUIDS + 1, FFF6) + "}]}"),
                   "a watch filter with too many service data UUIDs is refused");
        }

        void filtersMatchServiceData()
        {
            Advertisement matter;
            const auto data = serviceData16(0xfff6, {1, 2, 3});
            mergeAdvertisingData(data.data(), data.size(), matter);
            Advertisement listed; // lists fff6 as a service UUID, without service data
            const uint8_t uuidOnly[] = {3, 0x03, 0xf6, 0xff};
            mergeAdvertisingData(uuidOnly, sizeof uuidOnly, listed);

            Command onlyData = make("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]"));
            expect(matchesFilter(matter, onlyData), "service data alone is a criterion");
            expect(!matchesFilter(listed, onlyData), "a service UUID is no service data");

            Command named = make("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) +
                                                      "\"],\"namePrefix\":\"Demo\""));
            expect(!matchesFilter(matter, named), "every criterion must match");
            matter.name = "Demo";
            expect(matchesFilter(matter, named), "service data and the name");

            Command other = make("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(SVC) + "\"]"));
            expect(!matchesFilter(matter, other), "another UUID does not match");
            Command none = make("BLE_SCAN", scanWith("\"serviceDataUuids\":[]"));
            expect(!matchesFilter(matter, none), "a filter without any criterion matches nothing");
        }

        void scanReportsServiceData()
        {
            Fixture f;
            f.request("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]"));
            const auto matter = serviceData16(0xfff6, {0x00, 0x01, 0x0f});
            const uint8_t plain[] = {2, 0x01, 0x06, 3, 0x03, 0xf6, 0xff};
            f.core.onAdvertisement(address("AA:BB:CC:DD:EE:01"), -50, true, matter.data(), matter.size(), f.now);
            f.core.onAdvertisement(address("AA:BB:CC:DD:EE:02"), -50, true, plain, sizeof plain, f.now);
            f.core.onScanComplete(f.now);
            JsonArrayConst ads = f.sink.answer(1)["advertisements"].as<JsonArrayConst>();
            expect(ads.size() == 1 && std::strcmp(ads[0]["address"] | "", "AA:BB:CC:DD:EE:01") == 0,
                   "only the device with the service data matches");
            expect(ads[0]["serviceData"].size() == 1 && std::strcmp(ads[0]["serviceData"][0]["uuid"] | "", FFF6) == 0 &&
                       std::strcmp(ads[0]["serviceData"][0]["data"] | "", "AAEP") == 0,
                   "service data goes out as 128-bit UUID and base64");

            Fixture g;
            g.request("BLE_SCAN", scanPayload(1));
            const uint8_t named[] = {3, 0x03, 0xf0, 0xff, 5, 0x09, 'D', 'e', 'm', 'o'};
            g.core.onAdvertisement(address("AA:BB:CC:DD:EE:03"), -70, true, named, sizeof named, g.now);
            g.core.onScanComplete(g.now);
            JsonArrayConst plainAds = g.sink.answer(1)["advertisements"].as<JsonArrayConst>();
            expect(plainAds.size() == 1 && plainAds[0]["serviceData"].isNull(), "no field without service data");
        }

        void crowdedBandKeepsRoomForServiceDataMatches()
        {
            Fixture f;
            f.request("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]"));
            const auto other = serviceData16(0xfe2c, {1}); // another service's data: ruled out by the filter
            for (unsigned i = 0; i < MAX_SCAN_CANDIDATES + 10; i++)
            {
                char text[18];
                std::snprintf(text, sizeof text, "10:00:00:00:%02X:%02X", (i >> 8) & 0xff, i & 0xff);
                f.core.onAdvertisement(address(text), -80, true, other.data(), other.size(), f.now);
            }
            const auto matter = serviceData16(0xfff6, {2});
            f.core.onAdvertisement(address("AA:BB:CC:DD:EE:09"), -60, true, matter.data(), matter.size(), f.now);
            f.core.onScanComplete(f.now);
            JsonArrayConst ads = f.sink.answer(1)["advertisements"].as<JsonArrayConst>();
            expect(ads.size() == 1 && std::strcmp(ads[0]["address"] | "", "AA:BB:CC:DD:EE:09") == 0,
                   "devices with other service data make room for a match");
        }

        std::string fillerAddress(unsigned i)
        {
            char text[18];
            std::snprintf(text, sizeof text, "10:00:00:00:%02X:%02X", (i >> 8) & 0xff, i & 0xff);
            return text;
        }

        // Found in review: phones and laptops send manufacturer data only, so their own data never contradicts a
        // service data filter. Once their scan response is in they cannot match any more and make room.
        void devicesWithoutServiceDataMakeRoomOnceSettled()
        {
            Fixture f;
            f.request("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]"));
            const uint8_t phone[] = {5, 0xff, 0x4c, 0x00, 0x10, 0x05}; // manufacturer data only
            for (unsigned i = 0; i < MAX_SCAN_CANDIDATES + 10; i++)
                for (unsigned report = 0; report < SCAN_SETTLED_REPORTS; report++)
                    f.core.onAdvertisement(address(fillerAddress(i).c_str()), -80, true, phone, sizeof phone, f.now);
            const auto matter = serviceData16(0xfff6, {2});
            f.core.onAdvertisement(address("AA:BB:CC:DD:EE:09"), -60, true, matter.data(), matter.size(), f.now);
            f.core.onScanComplete(f.now);
            JsonArrayConst ads = f.sink.answer(1)["advertisements"].as<JsonArrayConst>();
            expect(ads.size() == 1 && std::strcmp(ads[0]["address"] | "", "AA:BB:CC:DD:EE:09") == 0,
                   "devices without service data make room for a match once they were heard out");
        }

        void newcomersKeepTheirSlotUntilTheScanResponse()
        {
            Fixture f;
            f.request("BLE_SCAN", scanWith("\"namePrefix\":\"Lock\",\"serviceDataUuids\":[\"" + std::string(FFF6) +
                                           "\"]"));
            const uint8_t phone[] = {5, 0xff, 0x4c, 0x00, 0x10, 0x05};
            const uint8_t named[] = {5, 0x09, 'L', 'o', 'c', 'k'};
            f.core.onAdvertisement(address(fillerAddress(0).c_str()), -80, true, named, sizeof named, f.now);
            for (unsigned i = 1; i < MAX_SCAN_CANDIDATES; i++)
                f.core.onAdvertisement(address(fillerAddress(i).c_str()), -80, true, phone, sizeof phone, f.now);
            // A crowd that comes later does not push out devices whose scan response is still to come.
            for (unsigned i = 0; i < 10; i++)
                for (unsigned report = 0; report < SCAN_SETTLED_REPORTS; report++)
                    f.core.onAdvertisement(address(fillerAddress(1000 + i).c_str()), -80, true, phone, sizeof phone,
                                           f.now);
            // The scan response completes the match only if the advertisement before it (the name) was kept.
            const auto response = serviceData16(0xfff6, {3});
            f.core.onAdvertisement(address(fillerAddress(0).c_str()), -80, true, response.data(), response.size(), f.now);
            f.core.onScanComplete(f.now);
            JsonArrayConst ads = f.sink.answer(1)["advertisements"].as<JsonArrayConst>();
            expect(ads.size() == 1 && std::strcmp(ads[0]["address"] | "", fillerAddress(0).c_str()) == 0,
                   "a device heard once keeps its slot until its scan response");
        }

        void contradictingDevicesGoBeforeSettledOnes()
        {
            Fixture f;
            f.request("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]"));
            const uint8_t phone[] = {5, 0xff, 0x4c, 0x00, 0x10, 0x05};
            for (unsigned report = 0; report < SCAN_SETTLED_REPORTS; report++)
                f.core.onAdvertisement(address("AA:BB:CC:DD:EE:01"), -70, true, phone, sizeof phone, f.now);
            const auto other = serviceData16(0xfe2c, {1});
            for (unsigned i = 1; i < MAX_SCAN_CANDIDATES; i++)
                f.core.onAdvertisement(address(fillerAddress(i).c_str()), -80, true, other.data(), other.size(), f.now);
            const auto matter = serviceData16(0xfff6, {2});
            f.core.onAdvertisement(address("AA:BB:CC:DD:EE:09"), -60, true, matter.data(), matter.size(), f.now);
            // Had the settled device gone first, this late service data would find no candidate.
            f.core.onAdvertisement(address("AA:BB:CC:DD:EE:01"), -70, true, matter.data(), matter.size(), f.now);
            f.core.onScanComplete(f.now);
            JsonArrayConst ads = f.sink.answer(1)["advertisements"].as<JsonArrayConst>();
            expect(ads.size() == 2 && std::strcmp(ads[0]["address"] | "", "AA:BB:CC:DD:EE:01") == 0 &&
                       std::strcmp(ads[1]["address"] | "", "AA:BB:CC:DD:EE:09") == 0,
                   "a device whose data contradicts the filter goes before one that only lacks it");
        }

        void matchesAreNeverEvicted()
        {
            Fixture f;
            f.request("BLE_SCAN", scanWith("\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]"));
            const auto matter = serviceData16(0xfff6, {2});
            for (unsigned i = 0; i < MAX_SCAN_CANDIDATES; i++)
                for (unsigned report = 0; report < SCAN_SETTLED_REPORTS; report++)
                    f.core.onAdvertisement(address(fillerAddress(i).c_str()), -80, true, matter.data(), matter.size(),
                                           f.now);
            f.core.onAdvertisement(address("AA:BB:CC:DD:EE:09"), -60, true, matter.data(), matter.size(), f.now);
            f.core.onScanComplete(f.now);
            JsonArrayConst ads = f.sink.answer(1)["advertisements"].as<JsonArrayConst>();
            bool late = false;
            for (JsonObjectConst ad : ads) late = late || std::strcmp(ad["address"] | "", "AA:BB:CC:DD:EE:09") == 0;
            expect(!ads.isNull() && ads.size() > 0 && !late && std::strcmp(ads[0]["address"] | "", fillerAddress(0).c_str()) == 0,
                   "a full list of matches drops the newcomer, not a match");
        }

        void watchReportsServiceDataChanges()
        {
            Fixture f;
            f.request("BLE_WATCH_SET", "{\"v\":1,\"requestId\":7,\"keepaliveMs\":5000,\"filters\":[{\"id\":4,"
                                       "\"serviceDataUuids\":[\"" + std::string(FFF6) + "\"]}]}");
            auto events = [&f]() {
                std::vector<JsonObjectConst> out;
                for (JsonObjectConst message : f.sink.ofType("BLE_WATCH_EVENT"))
                    for (JsonObjectConst event : message["events"].as<JsonArrayConst>()) out.push_back(event);
                return out;
            };
            auto see = [&f](const std::vector<uint8_t> &data) {
                f.core.onAdvertisement(address("AA:BB:CC:DD:EE:01"), -60, true, data.data(), data.size(), f.now);
                f.core.tick(f.now);
            };
            see(serviceData16(0xfff6, {1, 2}));
            expect(events().size() == 1 && events()[0]["changed"] == true && events()[0]["filters"][0] == 4 &&
                       std::strcmp(events()[0]["serviceData"][0]["data"] | "", "AQI=") == 0,
                   "a device with the service data is reported with it");
            f.now += 1000;
            see(serviceData16(0xfff6, {1, 2}));
            expect(events().size() == 1, "the same service data is no change");
            f.now += 1000;
            see(serviceData16(0xfff6, {1, 3}));
            expect(events().size() == 2 && events()[1]["changed"] == true, "other service data bytes are a change");
            f.now += 5000;
            see(serviceData16(0xfff6, {1, 3}));
            expect(events().size() == 3 && events()[2]["changed"] == false, "then a keepalive");

            Advertisement a, b;
            const auto first = serviceData16(0xfff6, {1});
            const auto second = serviceData16(0xfff7, {1});
            mergeAdvertisingData(first.data(), first.size(), a);
            mergeAdvertisingData(second.data(), second.size(), b);
            expect(advertisementHash(a) != advertisementHash(b), "the UUID is part of the hash");
        }

        void capabilityAnnouncesServiceData()
        {
            JsonDocument doc;
            JsonObject caps = doc["capabilities"].to<JsonObject>();
            char scratch[CAPABILITY_SCRATCH];
            fillCapability(caps, scratch, sizeof scratch);
            std::string json;
            serializeJson(doc, json);
            JsonDocument back;
            expect(!deserializeJson(back, json), "the capability is JSON");
            expect(back["capabilities"]["ble"]["serviceData"] == SERVICE_DATA_VERSION, "capabilities.ble.serviceData: 1");
        }
    }

    void runServiceDataTests()
    {
        parsesEveryUuidWidth();
        malformedAndOversizedStructuresAreSkipped();
        filtersParseAndAreBounded();
        filtersMatchServiceData();
        scanReportsServiceData();
        crowdedBandKeepsRoomForServiceDataMatches();
        devicesWithoutServiceDataMakeRoomOnceSettled();
        newcomersKeepTheirSlotUntilTheScanResponse();
        contradictingDevicesGoBeforeSettledOnes();
        matchesAreNeverEvicted();
        watchReportsServiceDataChanges();
        capabilityAnnouncesServiceData();
    }
}
