#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <lvgl.h>

#include "../../../ble_proxy/ble_types.hpp"

// A baseline JPEG turned into pixels a few blocks at a time, so drawing and touch go on meanwhile. File, work memory
// and pixels are in PSRAM; nothing is taken from LVGL's object pool.
class JpegPicture
{
public:
    enum class State : uint8_t { Decoding, Ready, Failed };

    static constexpr uint32_t MaxWidth = 448;
    static constexpr uint32_t MaxHeight = 700;

    explicit JpegPicture(ble::Bytes file);
    ~JpegPicture();
    JpegPicture(const JpegPicture &) = delete;
    JpegPicture &operator=(const JpegPicture &) = delete;

    // Works for about `budgetMs`.
    State decode(uint32_t budgetMs);
    const lv_image_dsc_t *image() const { return &descriptor; }
    uint32_t width() const { return descriptor.header.w; }
    uint32_t height() const { return descriptor.header.h; }

private:
    struct Decoder;
    ble::Bytes file;
    ble::PsVector<uint16_t> pixels;
    std::unique_ptr<Decoder> decoder;
    lv_image_dsc_t descriptor{};
    State state = State::Decoding;

    State fail();
};
