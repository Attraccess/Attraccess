cmake_minimum_required(VERSION 3.22)

# Firmware of the Touch P4 reader's radio chip (ESP32-C5): the esp-hosted co-processor, Wi-Fi and the Bluetooth
# controller. The reader firmware carries this image and updates the C5 with it (src/board/touch_p4/radio).
#
# The version the C5 reports is what the reader compares, and only the version and the target cross the wire. It
# therefore names the content: the esp-hosted release plus a hash of everything this image is built from.
set(_identity "")
foreach(_input CMakeLists.txt sdkconfig.defaults main/CMakeLists.txt main/main.c main/idf_component.yml
        ../esp-idf-version.txt)
    file(SHA256 "${CMAKE_CURRENT_LIST_DIR}/${_input}" _hash)
    string(APPEND _identity "${_hash}")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CMAKE_CURRENT_LIST_DIR}/${_input}")
endforeach()
string(SHA256 _identity "${_identity}")
string(SUBSTRING "${_identity}" 0 16 _identity)
set(PROJECT_VER "3.1.0-${_identity}")

set(IDF_TARGET esp32c5)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(attractap_c5)
