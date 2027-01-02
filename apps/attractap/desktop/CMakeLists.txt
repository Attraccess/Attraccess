cmake_minimum_required(VERSION 3.24)
project(attractap_desktop LANGUAGES C CXX ASM)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

get_filename_component(FIRMWARE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../firmware" ABSOLUTE)

include("${FIRMWARE_DIR}/tools/latin1_fonts.cmake")
attractap_latin1_fonts(ATTRACTAP_LATIN1_FONTS)

set(LVGL_SOURCE_DIR "" CACHE PATH "Existing LVGL 9.3.0 source tree (never modified)")
set(LV_BUILD_CONF_PATH "${CMAKE_CURRENT_SOURCE_DIR}/lv_conf.h" CACHE PATH "" FORCE)
set(CONFIG_LV_BUILD_DEMOS OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_USE_THORVG_INTERNAL OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)

if(NOT LVGL_SOURCE_DIR AND EXISTS "${FIRMWARE_DIR}/managed_components/lvgl__lvgl/CMakeLists.txt")
    set(LVGL_SOURCE_DIR "${FIRMWARE_DIR}/managed_components/lvgl__lvgl")
endif()
if(LVGL_SOURCE_DIR)
    add_subdirectory("${LVGL_SOURCE_DIR}" "${CMAKE_CURRENT_BINARY_DIR}/lvgl" EXCLUDE_FROM_ALL)
else()
    include(FetchContent)
    FetchContent_Declare(lvgl
        URL https://codeload.github.com/lvgl/lvgl/tar.gz/108e5aff3c90cc4d969331ed61aff2bbd365d430
        URL_HASH SHA256=6a3a9960c544a0339d831fbf7b63d24d048e8f9a606f0b245ad5f1c165bae921
        DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
    FetchContent_MakeAvailable(lvgl)
endif()

find_package(SDL3 3.4 REQUIRED CONFIG) # Built-in PNG loading for the CAD device shell.
# The macOS SDK libcurl omits WebSocket support. Prefer Homebrew's curl when
# available so the host transport can use CURLOPT_CONNECT_ONLY with WebSocket URLs.
if(APPLE)
    foreach(CURL_PREFIX /opt/homebrew/opt/curl /usr/local/opt/curl)
        if(EXISTS "${CURL_PREFIX}/include/curl/curl.h" AND EXISTS "${CURL_PREFIX}/lib/libcurl.dylib")
            set(CURL_INCLUDE_DIR "${CURL_PREFIX}/include" CACHE PATH "" FORCE)
            set(CURL_LIBRARY_RELEASE "${CURL_PREFIX}/lib/libcurl.dylib" CACHE FILEPATH "" FORCE)
            set(CURL_LIBRARY_DEBUG "${CURL_PREFIX}/lib/libcurl.dylib" CACHE FILEPATH "" FORCE)
            break()
        endif()
    endforeach()
endif()
find_package(CURL 8.7 REQUIRED)
find_package(Threads REQUIRED)

include(FetchContent)
FetchContent_Declare(ArduinoJson
    URL https://codeload.github.com/bblanchon/ArduinoJson/tar.gz/refs/tags/v7.4.2
    URL_HASH SHA256=681f703dd237f5b7f1dc1d7009a9cf246e88676b349572e73eae9154e8994a55)
FetchContent_MakeAvailable(ArduinoJson)
# Same Mbed TLS as ESP-IDF v6.0.2: the reader's pairing client and TLS 1.3 session run unchanged.
include("${FIRMWARE_DIR}/tools/mbedtls_host.cmake")

file(GLOB_RECURSE ATTRACTAP_FIRMWARE_SOURCES "${FIRMWARE_DIR}/src/*.cpp")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/main\\.cpp$")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/restart_core\\.cpp$")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/rfid/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/websocket/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/api/demo/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/api/ota/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/display/driver/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/network/(wifi|ethernet)/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/ioexpander/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/led/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/beeper/beeper\\.cpp$")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/serial/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/testhooks/")
list(FILTER ATTRACTAP_FIRMWARE_SOURCES EXCLUDE REGEX "/utils[^/]*\\.cpp$")

set(ATTRACTAP_IMAGE_DIR "${FIRMWARE_DIR}/src/display/images")
configure_file("${ATTRACTAP_IMAGE_DIR}/logos.S.in" "${CMAKE_CURRENT_BINARY_DIR}/logos.S" @ONLY)
set_source_files_properties("${CMAKE_CURRENT_BINARY_DIR}/logos.S" PROPERTIES
    OBJECT_DEPENDS "${ATTRACTAP_IMAGE_DIR}/logo_133x40.rgb565a8;${ATTRACTAP_IMAGE_DIR}/logo_400x120.rgb565a8;${ATTRACTAP_IMAGE_DIR}/lockscreen.rgb565;${ATTRACTAP_IMAGE_DIR}/resource_default_72.rgb565;${ATTRACTAP_IMAGE_DIR}/resource_default_136.rgb565")

add_library(attractap-production-host
    ${ATTRACTAP_FIRMWARE_SOURCES}
    ${ATTRACTAP_LATIN1_FONTS}
    src/host_beeper.cpp
    src/host_utils.cpp
    "${CMAKE_CURRENT_BINARY_DIR}/logos.S")
target_include_directories(attractap-production-host PUBLIC
    "${CMAKE_CURRENT_SOURCE_DIR}/src/shims"
    "${CMAKE_CURRENT_SOURCE_DIR}/src"
    "${FIRMWARE_DIR}/src")
target_compile_definitions(attractap-production-host PUBLIC
    ATTRACTAP_HOST
    HAS_LVGL_DISPLAY
    FIRMWARE_NAME="attractap-desktop"
    FIRMWARE_VARIANT="desktop"
    PIN_ETH_SPI_CS=-1
    LOG_LEVEL_NUM=3
    FIRMWARE_VERSION="desktop"
    FIRMWARE_FRIENDLY_NAME="Attractap"
    FIRMWARE_VARIANT_FRIENDLY_NAME="Desktop")
target_link_libraries(attractap-production-host PUBLIC SDL3::SDL3 lvgl::lvgl ArduinoJson Threads::Threads ${ATTRACTAP_MBEDTLS_LIBRARIES})

configure_file(src/device_shell.S.in "${CMAKE_CURRENT_BINARY_DIR}/device_shell.S" @ONLY)
set_source_files_properties("${CMAKE_CURRENT_BINARY_DIR}/device_shell.S" PROPERTIES
    OBJECT_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/assets/attractap.png")

add_library(attractap-desktop-runtime
    src/api_endpoint.cpp
    src/card_menu.cpp
    src/desktop_simulator.cpp
    src/host_connection_check.cpp
    src/host_runtime.cpp
    src/host_websocket.cpp
    src/host_websocket_worker.cpp
    src/profile_store.cpp
    src/virtual_card_chip.cpp
    src/virtual_rfid.cpp
    src/virtual_rfid_encoding.cpp
    src/virtual_rfid_cards.cpp
    src/sdl_display.cpp
    "${CMAKE_CURRENT_BINARY_DIR}/device_shell.S")
target_include_directories(attractap-desktop-runtime PUBLIC
    src/shims
    src
    "${FIRMWARE_DIR}/src")
target_link_libraries(attractap-desktop-runtime PUBLIC SDL3::SDL3 lvgl::lvgl CURL::libcurl Threads::Threads attractap-production-host)
target_compile_options(attractap-desktop-runtime PRIVATE "$<$<COMPILE_LANGUAGE:CXX>:-Wall;-Wextra;-Wpedantic>")

add_executable(attractap-desktop MACOSX_BUNDLE src/main.cpp)
target_link_libraries(attractap-desktop PRIVATE attractap-desktop-runtime attractap-production-host)
set_target_properties(attractap-desktop PROPERTIES
    MACOSX_BUNDLE_BUNDLE_NAME "Attractap Simulator"
    MACOSX_BUNDLE_GUI_IDENTIFIER "org.attraccess.attractap-desktop")
if(APPLE)
    enable_language(OBJCXX)
    target_sources(attractap-desktop PRIVATE src/endpoint_prompt.mm)
    target_compile_options(attractap-desktop PRIVATE "$<$<COMPILE_LANGUAGE:OBJCXX>:-fobjc-arc>")
    target_link_libraries(attractap-desktop PRIVATE "-framework Cocoa")
    target_sources(attractap-desktop PRIVATE assets/attractap.icns)
    set_source_files_properties(assets/attractap.icns PROPERTIES MACOSX_PACKAGE_LOCATION Resources)
    set_target_properties(attractap-desktop PROPERTIES MACOSX_BUNDLE_ICON_FILE attractap.icns)
endif()

add_executable(attractap-desktop-tests
    tests/main.cpp
    src/api_endpoint.cpp
    src/host_connection_check.cpp
    src/host_runtime.cpp
    src/host_websocket.cpp
    src/host_websocket_worker.cpp
    src/profile_store.cpp
    src/virtual_card_chip.cpp
    src/virtual_rfid.cpp
    src/virtual_rfid_encoding.cpp
    src/virtual_rfid_cards.cpp)
target_include_directories(attractap-desktop-tests PRIVATE src "${FIRMWARE_DIR}/src")
target_compile_definitions(attractap-desktop-tests PRIVATE ATTRACTAP_HOST)
target_link_libraries(attractap-desktop-tests PRIVATE CURL::libcurl Threads::Threads attractap-production-host)
target_compile_options(attractap-desktop-tests PRIVATE -Wall -Wextra -Wpedantic)

enable_testing()
add_test(NAME attractap-desktop-tests COMMAND attractap-desktop-tests)

add_executable(attractap-demo-protocol-tests
    tests/demo-protocol.test.cpp
    "${FIRMWARE_DIR}/src/api/demo/websocket.cpp"
    "${FIRMWARE_DIR}/src/api/demo/sessions.cpp" "${FIRMWARE_DIR}/src/api/demo/sessions_elsewhere.cpp"
    "${FIRMWARE_DIR}/src/api/demo/session_failure.cpp"
    "${FIRMWARE_DIR}/src/api/demo/form_helpers.cpp"
    "${FIRMWARE_DIR}/src/api/demo/projects.cpp"
    "${FIRMWARE_DIR}/src/api/demo/maintenance.cpp"
    "${FIRMWARE_DIR}/src/demo/demo_store.cpp")
target_compile_definitions(attractap-demo-protocol-tests PRIVATE DEMO_MODE)
target_compile_options(attractap-demo-protocol-tests PRIVATE -UNDEBUG)
target_link_libraries(attractap-demo-protocol-tests PRIVATE attractap-desktop-runtime)
add_test(NAME attractap-demo-protocol-tests COMMAND attractap-demo-protocol-tests)
set_tests_properties(attractap-demo-protocol-tests PROPERTIES
    ENVIRONMENT "SDL_VIDEODRIVER=dummy;SDL_RENDER_DRIVER=software;SDL_AUDIO_DRIVER=dummy")
add_executable(attractap-demo-clock-tests tests/demo-clock.test.cpp "${FIRMWARE_DIR}/src/clock/wall_clock.cpp")
target_include_directories(attractap-demo-clock-tests PRIVATE "${FIRMWARE_DIR}/src")
target_compile_options(attractap-demo-clock-tests PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)
target_link_libraries(attractap-demo-clock-tests PRIVATE Threads::Threads)
add_test(NAME attractap-demo-clock-tests COMMAND attractap-demo-clock-tests)
add_test(NAME attractap-api-clock-set-failure COMMAND attractap-demo-clock-tests api-set-failure)
add_test(NAME attractap-demo-clock-set-failure COMMAND attractap-demo-clock-tests demo-set-failure)
add_test(NAME attractap-sntp-clock-set-failure COMMAND attractap-demo-clock-tests sntp-set-failure)

add_executable(attractap-clock-race-tests tests/clock-race.test.cpp "${FIRMWARE_DIR}/src/clock/wall_clock.cpp")
target_include_directories(attractap-clock-race-tests PRIVATE "${FIRMWARE_DIR}/src")
target_compile_options(attractap-clock-race-tests PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)
target_link_libraries(attractap-clock-race-tests PRIVATE Threads::Threads)
add_test(NAME attractap-clock-race-tests COMMAND attractap-clock-race-tests)

add_executable(attractap-demo-session-clock-tests
    tests/demo-session-clock.test.cpp tests/controlled-clock.cpp src/profile_store.cpp
    "${FIRMWARE_DIR}/src/api/demo/websocket.cpp"
    "${FIRMWARE_DIR}/src/api/demo/sessions.cpp" "${FIRMWARE_DIR}/src/api/demo/sessions_elsewhere.cpp"
    "${FIRMWARE_DIR}/src/api/demo/session_failure.cpp"
    "${FIRMWARE_DIR}/src/api/demo/form_helpers.cpp"
    "${FIRMWARE_DIR}/src/api/demo/projects.cpp"
    "${FIRMWARE_DIR}/src/api/demo/maintenance.cpp"
    "${FIRMWARE_DIR}/src/demo/demo_store.cpp")
target_compile_definitions(attractap-demo-session-clock-tests PRIVATE DEMO_MODE)
target_compile_options(attractap-demo-session-clock-tests PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)
target_link_libraries(attractap-demo-session-clock-tests PRIVATE attractap-production-host)
add_test(NAME attractap-demo-session-clock-tests COMMAND attractap-demo-session-clock-tests)

add_executable(attractap-desktop-display-tests tests/display/main.cpp tests/display/form-screens.test.cpp tests/display/screens.test.cpp tests/display/pending-approval.test.cpp tests/display/connection-problem.test.cpp tests/display/layouts.test.cpp tests/display/gallery.test.cpp tests/display/connection-settings.test.cpp tests/display/resource-details.test.cpp tests/display/billing.test.cpp tests/display/session-screens.test.cpp tests/display/ui-slots.test.cpp)
target_compile_definitions(attractap-desktop-display-tests PRIVATE ATTRACTAP_UI_FIXTURES="${FIRMWARE_DIR}/tests/ui-fixtures")
target_link_libraries(attractap-desktop-display-tests PRIVATE attractap-desktop-runtime)
target_compile_options(attractap-desktop-display-tests PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)
add_test(NAME attractap-desktop-display-tests COMMAND attractap-desktop-display-tests)
set_tests_properties(attractap-desktop-display-tests PROPERTIES
    ENVIRONMENT "SDL_VIDEODRIVER=dummy;SDL_RENDER_DRIVER=software")

# Hardware variants on the host: the power button exists on V4 hardware only, so the production
# display is compiled with it (router, connection settings, the power-off confirmation and its
# wiring); and a panel without touch. The application is left out: it powers off through the V4
# IO expander.
set(ATTRACTAP_HARDWARE_SOURCES ${ATTRACTAP_FIRMWARE_SOURCES})
list(FILTER ATTRACTAP_HARDWARE_SOURCES EXCLUDE REGEX "/application/")
add_executable(attractap-hardware-tests
    tests/hardware/main.cpp
    src/profile_store.cpp
    ${ATTRACTAP_HARDWARE_SOURCES}
    ${ATTRACTAP_LATIN1_FONTS}
    src/host_beeper.cpp
    src/host_utils.cpp
    "${CMAKE_CURRENT_BINARY_DIR}/logos.S")
target_include_directories(attractap-hardware-tests PRIVATE src/shims src "${FIRMWARE_DIR}/src")
target_compile_definitions(attractap-hardware-tests PRIVATE
    ATTRACTAP_HOST
    HAS_LVGL_DISPLAY
    HAS_POWER_BUTTON
    DEMO_MODE
    FIRMWARE_NAME="attractap-desktop"
    FIRMWARE_VARIANT="desktop"
    PIN_ETH_SPI_CS=-1
    LOG_LEVEL_NUM=3
    FIRMWARE_VERSION="desktop"
    FIRMWARE_FRIENDLY_NAME="Attractap"
    FIRMWARE_VARIANT_FRIENDLY_NAME="Desktop")
target_compile_options(attractap-hardware-tests PRIVATE "$<$<COMPILE_LANGUAGE:CXX>:-UNDEBUG>")
target_link_libraries(attractap-hardware-tests PRIVATE SDL3::SDL3 lvgl::lvgl ArduinoJson Threads::Threads ${ATTRACTAP_MBEDTLS_LIBRARIES})
add_test(NAME attractap-hardware-tests COMMAND attractap-hardware-tests)

# The API E2E suite launches this probe against a disposable Nest application.
add_executable(attractap-desktop-real-api tests/real_api.cpp)
target_link_libraries(attractap-desktop-real-api PRIVATE attractap-desktop-runtime)
target_compile_options(attractap-desktop-real-api PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)

# Exercise the actual JSON-command implementation, including checkable widgets.
add_executable(attractap-real-api-controls-tests tests/real-api-controls.test.cpp)
target_link_libraries(attractap-real-api-controls-tests PRIVATE attractap-desktop-runtime)
target_compile_options(attractap-real-api-controls-tests PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)
add_test(NAME attractap-real-api-controls-tests COMMAND attractap-real-api-controls-tests)
set_tests_properties(attractap-real-api-controls-tests PROPERTIES
    ENVIRONMENT "SDL_VIDEODRIVER=dummy;SDL_RENDER_DRIVER=software;SDL_AUDIO_DRIVER=dummy")

file(GLOB ATTRACTAP_READER_TEST_SOURCES CONFIGURE_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/tests/reader/*.cpp")
add_executable(attractap-reader-workflow-tests ${ATTRACTAP_READER_TEST_SOURCES} tests/controlled-clock.cpp)
target_link_libraries(attractap-reader-workflow-tests PRIVATE attractap-desktop-runtime)
target_compile_definitions(attractap-reader-workflow-tests PRIVATE ATTRACTAP_UI_FIXTURES="${FIRMWARE_DIR}/tests/ui-fixtures")
target_compile_options(attractap-reader-workflow-tests PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)
add_test(NAME attractap-reader-workflow-tests COMMAND attractap-reader-workflow-tests)
add_test(NAME attractap-reader-ui-tests COMMAND attractap-reader-workflow-tests --ui)
add_test(NAME attractap-reader-plugin-screen-tests COMMAND attractap-reader-workflow-tests --plugin-screens)
add_test(NAME attractap-reader-ack-message-id-tests COMMAND attractap-reader-workflow-tests --ack-message-ids)
add_test(NAME attractap-reader-clock-journey-tests COMMAND attractap-reader-workflow-tests --with-clock)
add_test(NAME attractap-reader-refused-card-tests COMMAND attractap-reader-workflow-tests --refused-card)
add_test(NAME attractap-reader-display-name-tests COMMAND attractap-reader-workflow-tests --display-names)
add_test(NAME attractap-reader-form-limit-tests COMMAND attractap-reader-workflow-tests --form-limits)
add_test(NAME attractap-reader-manage-tests COMMAND attractap-reader-workflow-tests --manage)
add_test(NAME attractap-reader-introduction-tests COMMAND attractap-reader-workflow-tests --introductions)
add_test(NAME attractap-reader-picture-tests COMMAND attractap-reader-workflow-tests --pictures)
add_test(NAME attractap-reader-thumbnail-tap-tests COMMAND attractap-reader-workflow-tests --thumbnail-taps)
# The ATT-882 journeys run on the test clock: seconds, no real waits.
set_tests_properties(attractap-reader-refused-card-tests PROPERTIES TIMEOUT 120)
add_test(NAME attractap-reader-billing-tests COMMAND attractap-reader-workflow-tests --billing)
# Runs on the test clock: minutes of countdown pass in seconds.
set_tests_properties(attractap-reader-billing-tests PROPERTIES TIMEOUT 240)
add_test(NAME attractap-reader-session-tests COMMAND attractap-reader-workflow-tests --sessions)
set_tests_properties(attractap-reader-session-tests PROPERTIES TIMEOUT 120)
add_test(NAME attractap-reader-end-failure-tests COMMAND attractap-reader-workflow-tests --end-failure)
set_tests_properties(attractap-reader-end-failure-tests PROPERTIES TIMEOUT 120)
add_test(NAME attractap-ota-interrupt-enrollment COMMAND attractap-reader-workflow-tests --ota-enrollment)
add_test(NAME attractap-ota-interrupt-reset COMMAND attractap-reader-workflow-tests --ota-reset)
set_tests_properties(attractap-ota-interrupt-enrollment attractap-ota-interrupt-reset PROPERTIES TIMEOUT 20)
# About 160 s on a developer machine; leave room for loaded CI runners.
set_tests_properties(attractap-reader-workflow-tests attractap-reader-clock-journey-tests PROPERTIES TIMEOUT 300)

# The reader display pictures of the manual (scripts/docs/screenshots/reader.mjs). No test, and only built when asked for.
# The two files that name the firmware are compiled again, so the pictures say what a real reader says.
file(STRINGS "${FIRMWARE_DIR}/version.txt" ATTRACTAP_DOCS_VERSION LIMIT_COUNT 1)
set(ATTRACTAP_DOCS_NAMED_SOURCES
    "${FIRMWARE_DIR}/src/display/display_overlay.cpp"
    "${FIRMWARE_DIR}/src/display/screens/sessionSummary/sessionSummaryScreen.cpp")
add_executable(attractap-docs-pictures EXCLUDE_FROM_ALL
    tests/docs_pictures.cpp tests/controlled-clock.cpp ${ATTRACTAP_DOCS_NAMED_SOURCES})
target_link_libraries(attractap-docs-pictures PRIVATE attractap-desktop-runtime)
target_compile_definitions(attractap-docs-pictures PRIVATE ATTRACTAP_UI_FIXTURES="${FIRMWARE_DIR}/tests/ui-fixtures")
target_compile_options(attractap-docs-pictures PRIVATE -UNDEBUG
    -UFIRMWARE_VERSION -DFIRMWARE_VERSION="${ATTRACTAP_DOCS_VERSION}"
    -UFIRMWARE_VARIANT_FRIENDLY_NAME -DFIRMWARE_VARIANT_FRIENDLY_NAME="WiFi")

# A reader without credentials: pairing channel, pending screen with and without QR, approval.
add_executable(attractap-reader-pairing-tests tests/pairing/main.cpp)
target_link_libraries(attractap-reader-pairing-tests PRIVATE attractap-desktop-runtime)
target_compile_options(attractap-reader-pairing-tests PRIVATE -Wall -Wextra -Wpedantic -UNDEBUG)
add_test(NAME attractap-reader-pairing-tests COMMAND attractap-reader-pairing-tests)
set_tests_properties(attractap-reader-pairing-tests PROPERTIES TIMEOUT 60)

add_test(NAME attractap-reader-timeout-tests COMMAND attractap-reader-workflow-tests --timeouts)
# Twelve real 30-second expiry windows without the journey (about 6.5 minutes).
set_tests_properties(attractap-reader-timeout-tests PROPERTIES TIMEOUT 780)

# Exercise the production beeper without playing sound on the developer's machine.
set_property(TEST
    attractap-desktop-tests
    attractap-demo-protocol-tests
    attractap-desktop-display-tests
    attractap-reader-workflow-tests
    attractap-reader-form-limit-tests
    attractap-reader-clock-journey-tests
    attractap-reader-ui-tests
    attractap-reader-plugin-screen-tests
    attractap-reader-ack-message-id-tests
    attractap-reader-refused-card-tests
    attractap-reader-display-name-tests
    attractap-reader-session-tests
    attractap-reader-end-failure-tests
    attractap-reader-manage-tests
    attractap-reader-introduction-tests
    attractap-reader-billing-tests
    attractap-reader-picture-tests
    attractap-ota-interrupt-enrollment
    attractap-ota-interrupt-reset
    attractap-reader-timeout-tests
    attractap-reader-pairing-tests
    attractap-hardware-tests
    APPEND PROPERTY ENVIRONMENT "SDL_AUDIO_DRIVER=dummy")
