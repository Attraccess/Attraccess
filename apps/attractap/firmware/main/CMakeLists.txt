# NOTE: ESP-IDF includes this file twice. The first time is the early
# requirements-expansion pass, which runs in an isolated scope where the
# top-level project variables (ATTRACTAP_*) do not exist and where
# idf_component_register() returns immediately after recording REQUIRES.
if(NOT CMAKE_BUILD_EARLY_EXPANSION)
    if(NOT DEFINED ATTRACTAP_DEFINES)
        message(FATAL_ERROR "ATTRACTAP_DEFINES not set — build via the top-level project so a variant file is loaded")
    endif()

    if("${ATTRACTAP_APP}" STREQUAL "park")
        # Lab parking image (variants/*-park.cmake): its own app_main, none of
        # the reader app. Headers under ../src stay available for pin maps.
        file(GLOB ATTRACTAP_SRCS "${CMAKE_CURRENT_LIST_DIR}/../park/*.cpp")
        set(ATTRACTAP_UI OFF)
    else()
        file(GLOB_RECURSE ATTRACTAP_SRCS
             "${CMAKE_CURRENT_LIST_DIR}/../src/*.cpp"
             "${CMAKE_CURRENT_LIST_DIR}/../src/*.c")

        if("HAS_LVGL_DISPLAY=1" IN_LIST ATTRACTAP_DEFINES)
            set(ATTRACTAP_UI ON)
            include("${CMAKE_CURRENT_LIST_DIR}/../tools/latin1_fonts.cmake")
            attractap_latin1_fonts(ATTRACTAP_LATIN1_FONTS)
            list(APPEND ATTRACTAP_SRCS ${ATTRACTAP_LATIN1_FONTS})
        endif()

        if(ATTRACTAP_TEST_HOOKS)
            if(NOT ATTRACTAP_UI)
                message(FATAL_ERROR "ATTRACTAP_TEST_HOOKS needs a display variant (HAS_LVGL_DISPLAY=1)")
            endif()
            list(APPEND ATTRACTAP_DEFINES ATTRACTAP_TEST_HOOKS=1)
        else()
            list(FILTER ATTRACTAP_SRCS EXCLUDE REGEX "/src/testhooks/")
        endif()

        if(ATTRACTAP_CRASH_TRIGGER)
            list(APPEND ATTRACTAP_DEFINES ATTRACTAP_CRASH_TRIGGER=1)
        endif()

        if(NOT "${ATTRACTAP_LAB_CA}" STREQUAL "")
            list(APPEND ATTRACTAP_DEFINES ATTRACTAP_LAB_CA=1)
        endif()

        if(ATTRACTAP_UI_SELFTEST)
            if(NOT ATTRACTAP_UI OR "DEMO_MODE=1" IN_LIST ATTRACTAP_DEFINES)
                message(FATAL_ERROR "ATTRACTAP_UI_SELFTEST needs a real display variant (not a demo variant)")
            endif()
            list(APPEND ATTRACTAP_DEFINES ATTRACTAP_UI_SELFTEST=1 LOG_MEMORY_DEBUG=1)
        else()
            list(FILTER ATTRACTAP_SRCS EXCLUDE REGEX "/src/selftest/")
        endif()

        if(DEFINED ATTRACTAP_EXCLUDE_REGEX AND NOT "${ATTRACTAP_EXCLUDE_REGEX}" STREQUAL "")
            list(FILTER ATTRACTAP_SRCS EXCLUDE REGEX "${ATTRACTAP_EXCLUDE_REGEX}")
        endif()
    endif()
endif()

# The Touch P4's chip sensor; only the P4 target has its board code. IDF_TARGET is known in both passes.
set(ATTRACTAP_TARGET_REQUIRES)
if(IDF_TARGET STREQUAL "esp32p4")
    set(ATTRACTAP_TARGET_REQUIRES esp_driver_ledc esp_driver_tsens)
endif()

idf_component_register(
    SRCS ${ATTRACTAP_SRCS}
    INCLUDE_DIRS ../src ../include
    REQUIRES
        driver
        esp_driver_gpio
        esp_driver_i2c
        esp_driver_spi
        esp_driver_usb_serial_jtag
        esp_driver_uart
        esp_event
        esp_netif
        esp_wifi
        esp_eth
        esp_timer
        esp_hw_support
        esp_system
        esp_partition
        app_update
        esp_app_format
        espcoredump
        nvs_flash
        mbedtls
        efuse
        bootloader_support
        spi_flash
        esp_rom
        lwip
        vfs
        bt
        ${ATTRACTAP_TARGET_REQUIRES}
)

target_compile_definitions(${COMPONENT_LIB} PUBLIC
    ${ATTRACTAP_DEFINES}
    LOG_LEVEL=${ATTRACTAP_LOG_LEVEL}
    ATTRACTAP_BEEPER_DEFAULT=$<BOOL:${ATTRACTAP_BEEPER_DEFAULT}>
)

# Only the sources that name FIRMWARE_VERSION get it. The HIL OTA test builds a second image in the same build
# directory that differs only in the version string: with the define on the whole component, that rebuilt every
# source of the app; now it rebuilds these few and links. Generated sources (the Latin-1 fonts) do not exist yet here,
# and do not name it.
set(ATTRACTAP_VERSION_SRCS)
foreach(source IN LISTS ATTRACTAP_SRCS)
    if(NOT EXISTS "${source}")
        continue()
    endif()
    file(STRINGS "${source}" uses_version REGEX "(^|[^_A-Za-z0-9])FIRMWARE_VERSION([^_A-Za-z0-9]|$)" LIMIT_COUNT 1)
    if(uses_version)
        list(APPEND ATTRACTAP_VERSION_SRCS "${source}")
    endif()
endforeach()
if(ATTRACTAP_VERSION_SRCS)
    set_property(SOURCE ${ATTRACTAP_VERSION_SRCS} APPEND PROPERTY
        COMPILE_DEFINITIONS "FIRMWARE_VERSION=\"${ATTRACTAP_VERSION}\"")
endif()

# LVGL's canonical selector idiom `LV_PART_MAIN | LV_STATE_DEFAULT` ORs two
# distinct enum types. GCC 14 (IDF v6) promotes this to
# -Wdeprecated-enum-enum-conversion in C++ only (LVGL core is C, so it is
# unaffected). Suppress for the app like IDF does for the sibling warning
# (-Wno-enum-conversion in tools/cmake/build.cmake:193).
target_compile_options(${COMPONENT_LIB} PRIVATE "$<$<COMPILE_LANGUAGE:CXX>:-Wno-deprecated-enum-enum-conversion>")

if("ATTRACTAP_LAB_CA=1" IN_LIST ATTRACTAP_DEFINES)
    # Fixed name for the embedded symbol (_binary_attractap_lab_ca_pem_start, NUL-terminated);
    # configure_file also reconfigures when the CA file changes.
    configure_file("${ATTRACTAP_LAB_CA}" "${CMAKE_CURRENT_BINARY_DIR}/attractap_lab_ca.pem" COPYONLY)
    target_add_binary_data(${COMPONENT_LIB} "${CMAKE_CURRENT_BINARY_DIR}/attractap_lab_ca.pem" TEXT)
endif()

if(CONFIG_MBEDTLS_CUSTOM_MEM_ALLOC AND NOT "${ATTRACTAP_APP}" STREQUAL "park")
    # Nothing calls the secure profile's mbedTLS allocator (src/api/security/tls_memory.c) by name; it installs
    # itself from a constructor. This pulls its object into the link and fails the link if it is missing,
    # where a missing allocator would leave mbedTLS on plain calloc(). Parking images do no TLS.
    target_link_libraries(${COMPONENT_LIB} INTERFACE "-Wl,--require-defined=attractap_tls_memory_install")
endif()

if("ATTRACTAP_BOARD_TOUCH_P4=1" IN_LIST ATTRACTAP_DEFINES)
    # The reader carries the ESP32-C5's firmware (radio-c5/) and updates the C5 with it (board/touch_p4/radio.cpp).
    if(NOT ATTRACTAP_C5_IMAGE)
        set(ATTRACTAP_C5_IMAGE "${CMAKE_CURRENT_LIST_DIR}/../build/radio-c5/attractap_c5.bin")
    endif()
    if(NOT EXISTS "${ATTRACTAP_C5_IMAGE}")
        message(FATAL_ERROR "No ESP32-C5 image at ${ATTRACTAP_C5_IMAGE}. Build it first:\n"
                            "  idf.py -C radio-c5 -B build/radio-c5 -DSDKCONFIG=$PWD/build/radio-c5/sdkconfig build")
    endif()
    # Fixed name for the embedded symbol (_binary_attractap_c5_bin_start); configure_file also reconfigures when
    # the image changes.
    configure_file("${ATTRACTAP_C5_IMAGE}" "${CMAKE_CURRENT_BINARY_DIR}/attractap_c5.bin" COPYONLY)
    target_add_binary_data(${COMPONENT_LIB} "${CMAKE_CURRENT_BINARY_DIR}/attractap_c5.bin" BINARY)
    # Every Wi-Fi frame passes the air-time limit (board/touch_p4/wifi_policy.cpp).
    target_link_libraries(${COMPONENT_LIB} INTERFACE "-Wl,--wrap=esp_wifi_internal_tx")
endif()

if(ATTRACTAP_UI)
    # Generic binary embedding does not align the start symbol. LVGL's RGB565
    # pixel reads require aligned data, so use the same explicit wrapper as host tests.
    get_filename_component(ATTRACTAP_IMAGE_DIR "${CMAKE_CURRENT_LIST_DIR}/../src/display/images" ABSOLUTE)
    configure_file("${ATTRACTAP_IMAGE_DIR}/logos.S.in" "${CMAKE_CURRENT_BINARY_DIR}/logos.S" @ONLY)
    set_source_files_properties("${CMAKE_CURRENT_BINARY_DIR}/logos.S" PROPERTIES
        OBJECT_DEPENDS "${ATTRACTAP_IMAGE_DIR}/logo_133x40.rgb565a8;${ATTRACTAP_IMAGE_DIR}/logo_400x120.rgb565a8;${ATTRACTAP_IMAGE_DIR}/lockscreen.rgb565;${ATTRACTAP_IMAGE_DIR}/resource_default_72.rgb565;${ATTRACTAP_IMAGE_DIR}/resource_default_136.rgb565")
    target_sources(${COMPONENT_LIB} PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/logos.S")
endif()
