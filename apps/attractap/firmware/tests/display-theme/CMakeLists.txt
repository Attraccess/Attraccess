cmake_minimum_required(VERSION 3.24)
project(attractap_display_theme_host LANGUAGES C CXX ASM)

set(CMAKE_C_STANDARD 99)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
get_filename_component(FIRMWARE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../.." ABSOLUTE)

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
    # LVGL v9.3.0, pinned to the tag's commit rather than a moving branch.
    FetchContent_Declare(lvgl
        URL https://codeload.github.com/lvgl/lvgl/tar.gz/108e5aff3c90cc4d969331ed61aff2bbd365d430
        DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
    FetchContent_MakeAvailable(lvgl)
    set(LVGL_SOURCE_DIR "${lvgl_SOURCE_DIR}")
endif()
message(STATUS "Host renderer LVGL source: ${LVGL_SOURCE_DIR}")

# Use the production descriptors and bytes, not regenerated or recolored logos.
# Use the production alignment wrapper, also without an ESP-IDF installation.
set(ATTRACTAP_IMAGE_DIR "${FIRMWARE_DIR}/src/display/images")
configure_file("${ATTRACTAP_IMAGE_DIR}/logos.S.in" "${CMAKE_CURRENT_BINARY_DIR}/logos.S" @ONLY)
set_source_files_properties("${CMAKE_CURRENT_BINARY_DIR}/logos.S" PROPERTIES
    OBJECT_DEPENDS "${ATTRACTAP_IMAGE_DIR}/logo_133x40.rgb565a8;${ATTRACTAP_IMAGE_DIR}/logo_400x120.rgb565a8;${ATTRACTAP_IMAGE_DIR}/lockscreen.rgb565;${ATTRACTAP_IMAGE_DIR}/resource_default_72.rgb565;${ATTRACTAP_IMAGE_DIR}/resource_default_136.rgb565")

add_executable(display-theme-host
    main.cpp
    theme_surfaces.cpp
    theme_widgets.cpp
    boot_and_connection.cpp
    card_flows.cpp
    background_and_list.cpp
    wall_clock.cpp
    resource_details.cpp
    resource_pictures.cpp
    parallel_sessions.cpp
    session_duration.cpp
    session_warnings.cpp
    demo_form_options.cpp
    forms_screen.cpp
    stop_refusals.cpp
    session_end_failure.cpp
    host_shims.cpp
    "${CMAKE_CURRENT_BINARY_DIR}/logos.S"
    "${FIRMWARE_DIR}/src/application/stop_warnings.cpp"
    "${FIRMWARE_DIR}/src/display/theme.cpp"
    "${FIRMWARE_DIR}/src/display/screens/boot/bootscreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/init/initscreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/lockscreen/lockscreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/lockscreen/lockscreenStopPanel.cpp"
    "${FIRMWARE_DIR}/src/text/utf8_copy.cpp"
    "${FIRMWARE_DIR}/src/display/screens/noResources/noResourcesScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceList/resourceListScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceList/resourceListStopLine.cpp"
    "${FIRMWARE_DIR}/src/display/screens/enrollment/enrollmentScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/reset/resetScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/supervision/supervisionScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/massIntroduction/massIntroductionScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/massIntroduction/massIntroductionHere.cpp"
    "${FIRMWARE_DIR}/src/display/screens/demoSettings/demoSettingsScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/firmwareUpdate/firmwareUpdateScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsAccess.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsActionFeedback.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsBanner.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsBilling.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsButtons.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsCard.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsItems.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsName.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsStatus.cpp"
    "${FIRMWARE_DIR}/src/display/screens/resourceDetails/resourceDetailsUiSlots.cpp"
    "${FIRMWARE_DIR}/src/display/shared/pageButton.cpp"
    "${FIRMWARE_DIR}/src/display/shared/pageCard.cpp"
    "${FIRMWARE_DIR}/src/display/screens/manage/manageScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/manage/managePage.cpp"
    "${FIRMWARE_DIR}/src/display/shared/maintenanceCard.cpp"
    "${FIRMWARE_DIR}/src/display/screens/projectSelect/projectSelectScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/projectSelect/projectSelectSearch.cpp"
    "${FIRMWARE_DIR}/src/display/screens/projectSelect/projectSelectSwitch.cpp"
    "${FIRMWARE_DIR}/src/display/screens/duration/durationInputScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/extend/extendSessionScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/forms/navigation.cpp"
    "${FIRMWARE_DIR}/src/display/screens/status/statusScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/confirm/confirmScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/sessionEndFailure/sessionEndFailureScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/sessionSummary/sessionSummaryScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/maintenance/maintenanceCheckScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/maintenance/maintenanceReasonScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/topUp/topUpScreen.cpp"
    "${FIRMWARE_DIR}/src/display/shared/billingText.cpp"
    "${FIRMWARE_DIR}/src/display/shared/buttonError.cpp"
    "${FIRMWARE_DIR}/src/display/shared/sessionsElsewhereNotice.cpp"
    "${FIRMWARE_DIR}/src/display/screens/sessionPage/sessionPage.cpp"
    "${FIRMWARE_DIR}/src/display/screens/sessionsElsewhere/sessionsElsewhereScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/otherSessions/otherSessionsScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/stopWarning/stopWarningScreen.cpp"
    "${FIRMWARE_DIR}/src/bt_setup/bt_setup.cpp"
    "${FIRMWARE_DIR}/src/display/screens/forms/fields.cpp"
    "${FIRMWARE_DIR}/src/display/screens/forms/editor.cpp"
    "${FIRMWARE_DIR}/src/display/screens/forms/imageField.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_builder.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_calendar.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_canvas.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_symbols.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_plugin_button.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_screen_builder.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_screen_draw.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_timeline.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_slot_cache.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_slots.cpp"
    ${ATTRACTAP_LATIN1_FONTS}
    "${FIRMWARE_DIR}/src/display/shared/powerOff/powerOffButton.cpp"
    "${FIRMWARE_DIR}/src/display/shared/pinInput/pinInputPage.cpp")
target_include_directories(display-theme-host PRIVATE shims "${FIRMWARE_DIR}/src")
target_compile_definitions(display-theme-host PRIVATE
    FIRMWARE_FRIENDLY_NAME="Attractap Host"
    FIRMWARE_VARIANT_FRIENDLY_NAME="Attractap Host"
    FIRMWARE_VERSION="test"
    PIN_ETH_SPI_CS=1
    DEMO_MODE=1
    HAS_POWER_BUTTON=1
    LOGGER_LEVEL_NUM=0)
target_compile_options(display-theme-host PRIVATE
    "$<$<COMPILE_LANGUAGE:CXX>:-Wall;-Wextra>")
target_link_libraries(display-theme-host PRIVATE lvgl::lvgl)
if(UNIX AND NOT APPLE)
    target_link_libraries(display-theme-host PRIVATE m)
endif()

find_package(Python3 REQUIRED COMPONENTS Interpreter)
enable_testing()
add_test(NAME localization-audit COMMAND "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/audit_localization.py")
add_test(NAME localization-audit-tests COMMAND "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/test_localization_audit.py")
add_test(NAME display-theme-host COMMAND display-theme-host)
add_test(NAME display-theme-repeatability COMMAND "${CMAKE_COMMAND}"
    "-DHARNESS=$<TARGET_FILE:display-theme-host>"
    "-DOUTPUT=${CMAKE_CURRENT_BINARY_DIR}/repeatability"
    -P "${CMAKE_CURRENT_SOURCE_DIR}/verify_repeatability.cmake")
set_tests_properties(display-theme-host display-theme-repeatability PROPERTIES TIMEOUT 330)

# Exercise the production introducer parser with real ArduinoJson, not JSON shims.
include(FetchContent)
FetchContent_Declare(arduinojson
    URL https://codeload.github.com/bblanchon/ArduinoJson/tar.gz/e868711b56df8c9db2967fed989bd795e81866a3
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
FetchContent_MakeAvailable(arduinojson)
add_executable(resource-introducers-parser resource_introducers_test.cpp "${FIRMWARE_DIR}/src/text/utf8_copy.cpp")
target_include_directories(resource-introducers-parser PRIVATE "${FIRMWARE_DIR}/src")
target_link_libraries(resource-introducers-parser PRIVATE ArduinoJson)
add_test(NAME resource-introducers-parser COMMAND resource-introducers-parser)

# Plugin screens from the shared JSON fixtures (ATT-1572), with the production parser and real ArduinoJson.
add_executable(plugin-screens-host plugin_screens.cpp
    "${FIRMWARE_DIR}/src/display/theme.cpp"
    "${FIRMWARE_DIR}/src/display/screens/pluginScreen/pluginScreen.cpp"
    "${FIRMWARE_DIR}/src/display/screens/pluginScreen/tabsFrame.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_builder.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_calendar.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_canvas.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_canvas_parse.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_symbols.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_plugin_button.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_record.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_screen_builder.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_screen_draw.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_screen_record.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_slot_cache.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_slots.cpp"
    "${FIRMWARE_DIR}/src/display/ui/ui_timeline.cpp"
    ${ATTRACTAP_LATIN1_FONTS})
# ArduinoJson before `shims`, which has a stand-in of the same name.
target_include_directories(plugin-screens-host BEFORE PRIVATE "${arduinojson_SOURCE_DIR}/src" shims "${FIRMWARE_DIR}/src")
target_compile_definitions(plugin-screens-host PRIVATE
    UI_SCREEN_FIXTURE_DIR="${CMAKE_CURRENT_SOURCE_DIR}/../ui-fixtures/screens")
target_compile_options(plugin-screens-host PRIVATE "$<$<COMPILE_LANGUAGE:CXX>:-Wall;-Wextra>")
target_link_libraries(plugin-screens-host PRIVATE lvgl::lvgl)
# Both renderers compile the generated fonts: generate them once, not in each target at the same time.
add_custom_target(latin1-fonts DEPENDS ${ATTRACTAP_LATIN1_FONTS})
add_dependencies(display-theme-host latin1-fonts)
add_dependencies(plugin-screens-host latin1-fonts)
add_test(NAME plugin-screens-host COMMAND plugin-screens-host)
