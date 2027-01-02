cmake_minimum_required(VERSION 3.24)
project(attractap_lvgl_memory_tests LANGUAGES C CXX ASM)
set(CMAKE_C_STANDARD 99)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(LV_BUILD_CONF_PATH "${CMAKE_CURRENT_SOURCE_DIR}/lv_conf.h" CACHE PATH "" FORCE)
set(CONFIG_LV_BUILD_DEMOS OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_USE_THORVG_INTERNAL OFF CACHE BOOL "" FORCE)
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
get_filename_component(FIRMWARE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../.." ABSOLUTE)
set(LVGL_SOURCE_DIR "" CACHE PATH "Existing LVGL 9.3.0 source tree")
if(NOT LVGL_SOURCE_DIR AND EXISTS "${FIRMWARE_DIR}/managed_components/lvgl__lvgl/CMakeLists.txt")
    set(LVGL_SOURCE_DIR "${FIRMWARE_DIR}/managed_components/lvgl__lvgl")
endif()
if(LVGL_SOURCE_DIR)
    add_subdirectory("${LVGL_SOURCE_DIR}" "${CMAKE_CURRENT_BINARY_DIR}/lvgl" EXCLUDE_FROM_ALL)
else()
    include(FetchContent)
    FetchContent_Declare(lvgl
        URL https://codeload.github.com/lvgl/lvgl/tar.gz/108e5aff3c90cc4d969331ed61aff2bbd365d430
        DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
    FetchContent_MakeAvailable(lvgl)
endif()
target_compile_definitions(lvgl PRIVATE ESP_PLATFORM LV_CONF_KCONFIG_EXTERNAL_INCLUDE="sdkconfig.h")
target_include_directories(lvgl PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/fakes")
# The live-node cap comes from the same header the firmware uses, so the two cannot drift.
file(STRINGS "${FIRMWARE_DIR}/src/display/ui/ui_schema.hpp" UI_LIVE_NODES_LINE REGEX "MAX_LIVE_NODES *=")
string(REGEX MATCH "= *([0-9]+)" _ "${UI_LIVE_NODES_LINE}")
set(UI_LIVE_NODES "${CMAKE_MATCH_1}")
add_executable(lvgl_memory_test lvgl_memory_test.c)
target_compile_definitions(lvgl_memory_test PRIVATE PLUGIN_LIVE_NODES=${UI_LIVE_NODES})
target_compile_definitions(lvgl_memory_test PRIVATE ESP_PLATFORM LV_CONF_KCONFIG_EXTERNAL_INCLUDE="sdkconfig.h")
target_include_directories(lvgl_memory_test PRIVATE fakes)
target_link_libraries(lvgl_memory_test PRIVATE lvgl m)
enable_testing()
add_test(NAME lvgl_memory_pool_in_psram COMMAND lvgl_memory_test)
set_tests_properties(lvgl_memory_pool_in_psram PROPERTIES TIMEOUT 20)

# Plugin screens (ATT-1572): the production builder on the production pool.
include("${FIRMWARE_DIR}/tools/latin1_fonts.cmake")
attractap_latin1_fonts(ATTRACTAP_LATIN1_FONTS)
include(FetchContent)
FetchContent_Declare(ArduinoJson
    URL https://codeload.github.com/bblanchon/ArduinoJson/tar.gz/refs/tags/v7.4.2
    URL_HASH SHA256=681f703dd237f5b7f1dc1d7009a9cf246e88676b349572e73eae9154e8994a55)
FetchContent_MakeAvailable(ArduinoJson)
set(UI_DIR "${FIRMWARE_DIR}/src/display/ui")
add_executable(plugin_screen_memory_test plugin_screen_memory_test.cpp
    "${FIRMWARE_DIR}/src/display/theme.cpp"
    "${FIRMWARE_DIR}/src/display/screens/pluginScreen/pluginScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/pluginScreen/tabsFrame.cpp"
    "${UI_DIR}/ui_builder.cpp" "${UI_DIR}/ui_calendar.cpp" "${UI_DIR}/ui_canvas.cpp" "${UI_DIR}/ui_canvas_parse.cpp" "${UI_DIR}/ui_symbols.cpp" "${UI_DIR}/ui_plugin_button.cpp" "${UI_DIR}/ui_record.cpp"
    "${UI_DIR}/ui_screen_builder.cpp" "${UI_DIR}/ui_screen_draw.cpp" "${UI_DIR}/ui_screen_record.cpp"
    "${UI_DIR}/ui_slot_cache.cpp" "${UI_DIR}/ui_slots.cpp" "${UI_DIR}/ui_timeline.cpp"
    ${ATTRACTAP_LATIN1_FONTS})
target_compile_definitions(plugin_screen_memory_test PRIVATE
    UI_SCREEN_FIXTURE_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../ui-fixtures/screens")
target_include_directories(plugin_screen_memory_test PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/../display-theme/shims"
    "${FIRMWARE_DIR}/src")
target_include_directories(plugin_screen_memory_test BEFORE PRIVATE "${ArduinoJson_SOURCE_DIR}/src")
target_link_libraries(plugin_screen_memory_test PRIVATE lvgl)
add_test(NAME plugin_screen_memory COMMAND plugin_screen_memory_test)
set_tests_properties(plugin_screen_memory PROPERTIES TIMEOUT 60)
