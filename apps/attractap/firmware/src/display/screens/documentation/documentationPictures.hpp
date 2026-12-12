#pragma once

#include <functional>
#include <memory>
#include <optional>
#include <string>
#include <vector>
#include <lvgl.h>

#include "../../shared/jpegPicture.hpp"

// The pictures of the chapter on screen. The text is there at once with a box per picture; the pictures near the
// visible part are loaded and decoded one after the other, the ones far away are given back.
class DocumentationPictures
{
public:
    // The next piece of a picture the screen needs.
    struct Wanted
    {
        uint32_t image = 0;
        uint32_t offset = 0;
    };

    // `view` scrolls; `onTap` is empty when the documentation cannot be opened on the phone.
    void begin(lv_obj_t *view, std::function<void()> onTap);
    // Before the objects of the chapter are deleted.
    void clear();

    // A picture of the document. `height` is 0 while the server does not know its size.
    void add(lv_obj_t *parent, uint32_t image, const char *description, int32_t height);
    // A picture that cannot be shown: its description.
    void addUnavailable(lv_obj_t *parent, const char *description);

    std::optional<Wanted> wanted();
    void onPiece(uint32_t image, uint32_t offset, uint32_t size, const ble::Bytes &data);
    void onFailed(uint32_t image);
    // Decodes a little and gives distant pictures back. Every pass of the display loop.
    void tick();

    size_t shownCount() const;

private:
    enum class State : uint8_t { Waiting, Loading, Decoding, Shown, Failed };
    struct Slot
    {
        uint32_t image = 0;
        lv_obj_t *box = nullptr;
        lv_obj_t *caption = nullptr;
        const char *description = "";
        State state = State::Waiting;
        ble::Bytes file;
        std::unique_ptr<JpegPicture> picture;
    };

    static constexpr uint32_t MaxFileBytes = 200 * 1024;
    static constexpr int32_t PlaceholderHeight = 200;
    static constexpr uint32_t DecodeBudgetMs = 12;

    lv_obj_t *view = nullptr;
    std::function<void()> onTap;
    std::vector<Slot> slots;

    lv_obj_t *createBox(lv_obj_t *parent, int32_t height);
    void fillUnavailable(lv_obj_t *box, const char *description);
    void showPlaceholder(Slot &slot);
    void show(Slot &slot);
    void fail(Slot &slot);
    // Pixels between the box and the visible part; 0 when it is visible.
    int32_t distance(const Slot &slot) const;
    // Keeps what is being read in place when something above it changes its height.
    void resizeAnchored(lv_obj_t *box, const std::function<void()> &change);
};
