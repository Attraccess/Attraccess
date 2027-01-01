cmake_minimum_required(VERSION 3.24)
project(attractap_ui_schema_tests LANGUAGES CXX)

get_filename_component(FIRMWARE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../.." ABSOLUTE)
include(FetchContent)
FetchContent_Declare(ArduinoJson
    URL https://codeload.github.com/bblanchon/ArduinoJson/tar.gz/refs/tags/v7.4.2
    URL_HASH SHA256=681f703dd237f5b7f1dc1d7009a9cf246e88676b349572e73eae9154e8994a55)
FetchContent_MakeAvailable(ArduinoJson)

add_executable(ui-schema-test ui_schema_test.cpp "${FIRMWARE_DIR}/src/display/ui/ui_record.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_screen_record.cpp" "${FIRMWARE_DIR}/src/display/ui/ui_canvas_parse.cpp" "${FIRMWARE_DIR}/src/display/ui/ui_slot_cache.cpp")
target_compile_features(ui-schema-test PRIVATE cxx_std_17)
target_compile_options(ui-schema-test PRIVATE -Wall -Wextra -Wpedantic)
target_compile_definitions(ui-schema-test PRIVATE UI_FIXTURE_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../ui-fixtures"
    API_HEADER="${FIRMWARE_DIR}/src/api/api.hpp"
    AUTH_SOURCE="${FIRMWARE_DIR}/src/api/handlers/auth.cpp")
target_include_directories(ui-schema-test PRIVATE "${FIRMWARE_DIR}/src/display/ui" "${FIRMWARE_DIR}/src/ble_proxy")
target_link_libraries(ui-schema-test PRIVATE ArduinoJson)

# Plugin screens and buttons (ATT-1572): parser, tap and answer rules, hit testing.
add_executable(ui-screen-test ui_screen_test.cpp "${FIRMWARE_DIR}/src/display/ui/ui_record.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_screen_record.cpp" "${FIRMWARE_DIR}/src/display/ui/ui_canvas_parse.cpp")
target_compile_features(ui-screen-test PRIVATE cxx_std_17)
target_compile_options(ui-screen-test PRIVATE -Wall -Wextra -Wpedantic)
target_compile_definitions(ui-screen-test PRIVATE
    UI_SCREEN_FIXTURE_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../ui-fixtures/screens")
target_include_directories(ui-screen-test PRIVATE "${FIRMWARE_DIR}/src/display/ui")
target_link_libraries(ui-screen-test PRIVATE ArduinoJson)

enable_testing()
add_test(NAME ui-schema-test COMMAND ui-schema-test)
add_test(NAME ui-screen-test COMMAND ui-screen-test)
