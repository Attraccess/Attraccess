#include "jpegPicture.hpp"

#include <algorithm>
#include <cstring>

#include "../../platform.hpp"
#include "src/libs/tjpgd/tjpgd.h"

#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#endif

namespace
{
    bool memoryFor(size_t bytes)
    {
#ifdef ESP_PLATFORM
        constexpr size_t Reserve = 512 * 1024;
        return heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT) >= bytes &&
               heap_caps_get_free_size(MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT) >= bytes + Reserve;
#else
        (void)bytes;
        return true;
#endif
    }
}

struct JpegPicture::Decoder
{
    // The tables of a baseline JPEG with 2x2 chroma blocks take about 5 KB.
    static constexpr size_t PoolBytes = 10 * 1024;

    JDEC jpeg{};
    const ble::Bytes &file;
    size_t position = 0;
    ble::PsVector<uint32_t> pool;
    uint16_t *pixels = nullptr;
    unsigned x = 0, y = 0;
    uint16_t sinceRestart = 0, restarts = 0;

    explicit Decoder(const ble::Bytes &file) : file(file), pool(PoolBytes / sizeof(uint32_t)) {}

    // Without a buffer the decoder skips bytes.
    static size_t read(JDEC *jpeg, uint8_t *buffer, size_t count)
    {
        auto *self = static_cast<Decoder *>(jpeg->device);
        count = std::min(count, self->file.size() - self->position);
        if (buffer) memcpy(buffer, self->file.data() + self->position, count);
        self->position += count;
        return count;
    }

    // The decoder writes blue, green, red.
    static int write(JDEC *jpeg, void *bitmap, JRECT *area)
    {
        auto *self = static_cast<Decoder *>(jpeg->device);
        const auto *in = static_cast<const uint8_t *>(bitmap);
        for (unsigned row = area->top; row <= area->bottom; ++row)
        {
            uint16_t *out = self->pixels + row * jpeg->width + area->left;
            for (unsigned column = area->left; column <= area->right; ++column, in += 3)
                *out++ = static_cast<uint16_t>((in[2] >> 3) << 11 | (in[1] >> 2) << 5 | in[0] >> 3);
        }
        return 1;
    }
};

JpegPicture::JpegPicture(ble::Bytes bytes, Limits limits) : file(std::move(bytes)), limits(limits), decoder(new Decoder(file)) {}

JpegPicture::~JpegPicture()
{
    // LVGL may have cached what it read of the image's header.
    lv_image_cache_drop(&descriptor);
}

JpegPicture::State JpegPicture::fail()
{
    decoder.reset();
    ble::Bytes().swap(file);
    ble::PsVector<uint16_t>().swap(pixels);
    return state = State::Failed;
}

JpegPicture::State JpegPicture::decode(uint32_t budgetMs)
{
    if (state != State::Decoding) return state;
    Decoder &work = *decoder;
    JDEC &jpeg = work.jpeg;
    if (!work.pixels)
    {
        if (jd_prepare(&jpeg, Decoder::read, work.pool.data(), Decoder::PoolBytes, &work) != JDR_OK) return fail();
        if (!jpeg.width || !jpeg.height || jpeg.width > limits.width || jpeg.height > limits.height) return fail();
        // A picture is only worth memory the reader can spare: without it, the description stays.
        if (!memoryFor(static_cast<size_t>(jpeg.width) * jpeg.height * sizeof(uint16_t))) return fail();
        pixels.resize(static_cast<size_t>(jpeg.width) * jpeg.height);
        work.pixels = pixels.data();
    }

    // The loop of jd_decomp(), left between two blocks when the time is up.
    const uint32_t startedAt = millis();
    const unsigned blockWidth = jpeg.msx * 8u, blockHeight = jpeg.msy * 8u;
    while (work.y < jpeg.height)
    {
        if (jpeg.nrst && work.sinceRestart++ == jpeg.nrst)
        {
            if (jd_restart(&jpeg, work.restarts++) != JDR_OK) return fail();
            work.sinceRestart = 1;
        }
        if (jd_mcu_load(&jpeg) != JDR_OK || jd_mcu_output(&jpeg, Decoder::write, work.x, work.y) != JDR_OK) return fail();
        work.x += blockWidth;
        if (work.x < jpeg.width) continue;
        work.x = 0;
        work.y += blockHeight;
        if (work.y < jpeg.height && millis() - startedAt >= budgetMs) return state;
    }

    descriptor.header.magic = LV_IMAGE_HEADER_MAGIC;
    descriptor.header.cf = LV_COLOR_FORMAT_RGB565;
    descriptor.header.w = jpeg.width;
    descriptor.header.h = jpeg.height;
    descriptor.header.stride = jpeg.width * sizeof(uint16_t);
    descriptor.data = reinterpret_cast<const uint8_t *>(pixels.data());
    descriptor.data_size = pixels.size() * sizeof(uint16_t);
    decoder.reset();
    ble::Bytes().swap(file);
    return state = State::Ready;
}
