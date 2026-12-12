#include "documentationPictures.hpp"

#include <algorithm>

#include "../../shared/flowPanel.hpp"

using FirmwareI18n::Message;

void DocumentationPictures::begin(lv_obj_t *scrollingView, std::function<void()> tap)
{
    clear();
    view = scrollingView;
    onTap = std::move(tap);
}

void DocumentationPictures::clear()
{
    // The image widgets point into the pictures.
    for (Slot &slot : slots)
        if (slot.state == State::Shown) lv_obj_clean(slot.box);
    slots.clear();
    view = nullptr;
}

lv_obj_t *DocumentationPictures::createBox(lv_obj_t *parent, int32_t height)
{
    lv_obj_t *box = FlowPanel::createPanel(parent);
    lv_obj_set_height(box, height);
    lv_obj_set_flex_align(box, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_border_color(box, DisplayTheme::fieldBorder(), 0);
    if (onTap)
    {
        lv_obj_add_flag(box, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(box, [](lv_event_t *e) {
            // A copy: the callback may leave the chapter.
            const auto tap = static_cast<DocumentationPictures *>(lv_event_get_user_data(e))->onTap;
            if (tap) tap();
        }, LV_EVENT_CLICKED, this);
    }
    return box;
}

void DocumentationPictures::fillUnavailable(lv_obj_t *box, const char *description)
{
    lv_obj_set_height(box, LV_SIZE_CONTENT);
    const auto text = *description
        ? FirmwareI18n::Text::format(Message::PictureOf, {FirmwareI18n::Text::literal(description) /* i18n-data: Description of a picture in the documentation; preserve exact contents. */})
        : FirmwareI18n::Text(Message::PictureWithoutDescription);
    FlowPanel::createWrapped(box, text, &attractap_font_montserrat_latin1_16, DisplayTheme::muted());
    if (onTap)
        FlowPanel::createWrapped(box, Message::TapToSeeOnThePhone, &attractap_font_montserrat_latin1_16, DisplayTheme::primary());
}

void DocumentationPictures::showPlaceholder(Slot &slot)
{
    lv_obj_t *label = lv_label_create(slot.box);
    lv_obj_set_style_text_font(label, &attractap_font_montserrat_latin1_16, 0);
    lv_obj_set_style_text_color(label, DisplayTheme::muted(), 0);
    FirmwareI18n::setLabel(label, Message::PictureLoading);
}

void DocumentationPictures::add(lv_obj_t *parent, uint32_t image, const char *description, int32_t height)
{
    Slot slot;
    slot.image = image;
    slot.description = description;
    slot.box = createBox(parent, height > 0 ? std::min<int32_t>(height, JpegPicture::Documentation.height) : PlaceholderHeight);
    showPlaceholder(slot);
    if (*description)
    {
        slot.caption = lv_label_create(parent);
        lv_obj_set_width(slot.caption, lv_pct(100));
        lv_obj_set_style_margin_top(slot.caption, -6, 0);
        lv_obj_set_style_text_font(slot.caption, &attractap_font_montserrat_latin1_16, 0);
        lv_obj_set_style_text_color(slot.caption, DisplayTheme::muted(), 0);
        FirmwareI18n::setStaticLabel(slot.caption, description) /* i18n-data: Description of a picture in the documentation; preserve exact contents. */;
    }
    slots.push_back(std::move(slot));
}

void DocumentationPictures::addUnavailable(lv_obj_t *parent, const char *description)
{
    fillUnavailable(createBox(parent, LV_SIZE_CONTENT), description);
}

int32_t DocumentationPictures::distance(const Slot &slot) const
{
    lv_area_t visible, box;
    lv_obj_get_coords(view, &visible);
    lv_obj_get_coords(slot.box, &box);
    if (box.y2 < visible.y1) return visible.y1 - box.y2;
    return box.y1 > visible.y2 ? box.y1 - visible.y2 : 0;
}

std::optional<DocumentationPictures::Wanted> DocumentationPictures::wanted()
{
    if (!view) return std::nullopt;
    Slot *next = nullptr;
    int32_t nearest = lv_obj_get_height(view); // at most one screen ahead
    for (Slot &slot : slots)
    {
        if (slot.state == State::Decoding) return std::nullopt; // one at a time
        if (slot.state == State::Loading)
        {
            next = &slot;
            break;
        }
        if (slot.state != State::Waiting) continue;
        const int32_t away = distance(slot);
        if (away >= nearest) continue;
        nearest = away;
        next = &slot;
    }
    if (!next) return std::nullopt;
    next->state = State::Loading;
    return Wanted{next->image, static_cast<uint32_t>(next->file.size())};
}

void DocumentationPictures::onPiece(uint32_t image, uint32_t offset, uint32_t size, const ble::Bytes &data)
{
    for (Slot &slot : slots)
    {
        if (slot.image != image || slot.state != State::Loading) continue;
        if (data.empty() || size > MaxFileBytes || offset != slot.file.size() || offset + data.size() > size) return fail(slot);
        if (!offset) slot.file.reserve(size);
        slot.file.insert(slot.file.end(), data.begin(), data.end());
        if (slot.file.size() < size) return;
        slot.picture = std::make_unique<JpegPicture>(std::move(slot.file));
        slot.file = ble::Bytes();
        slot.state = State::Decoding;
        return;
    }
}

void DocumentationPictures::onFailed(uint32_t image)
{
    for (Slot &slot : slots)
        if (slot.image == image && slot.state == State::Loading) return fail(slot);
}

void DocumentationPictures::tick()
{
    if (!view) return;
    const int32_t keep = 2 * lv_obj_get_height(view);
    for (Slot &slot : slots)
    {
        if (slot.state == State::Decoding)
        {
            const auto state = slot.picture->decode(DecodeBudgetMs);
            if (state == JpegPicture::State::Ready) show(slot);
            else if (state == JpegPicture::State::Failed) fail(slot);
        }
        else if (slot.state == State::Shown && distance(slot) > keep)
        {
            // The box keeps its size, so nothing moves when the picture comes back.
            lv_obj_clean(slot.box);
            slot.picture.reset();
            slot.state = State::Waiting;
            showPlaceholder(slot);
        }
    }
}

void DocumentationPictures::resizeAnchored(lv_obj_t *box, const std::function<void()> &change)
{
    lv_area_t visible, before;
    lv_obj_get_coords(view, &visible);
    lv_obj_get_coords(box, &before);
    // Of everything in the view: a caption that goes away counts too.
    const auto contentHeight = [this] { return lv_obj_get_scroll_top(view) + lv_obj_get_scroll_bottom(view); };
    const int32_t oldHeight = contentHeight();
    change();
    lv_obj_update_layout(view);
    const int32_t grown = contentHeight() - oldHeight;
    // What is below a box that begins above the visible part stays where it is.
    if (grown && before.y1 < visible.y1 && before.y2 <= visible.y2) lv_obj_scroll_by_bounded(view, 0, -grown, LV_ANIM_OFF);
}

void DocumentationPictures::show(Slot &slot)
{
    slot.state = State::Shown;
    resizeAnchored(slot.box, [&slot] {
        lv_obj_clean(slot.box);
        lv_obj_set_style_pad_all(slot.box, 0, 0);
        lv_obj_set_style_border_width(slot.box, 0, 0);
        lv_obj_set_style_bg_opa(slot.box, LV_OPA_TRANSP, 0);
        lv_obj_set_height(slot.box, static_cast<int32_t>(slot.picture->height()));
        lv_image_set_src(lv_image_create(slot.box), slot.picture->image());
    });
}

void DocumentationPictures::fail(Slot &slot)
{
    slot.state = State::Failed;
    slot.picture.reset();
    ble::Bytes().swap(slot.file);
    resizeAnchored(slot.box, [this, &slot] {
        lv_obj_clean(slot.box);
        // The description is in the box now.
        if (slot.caption) lv_obj_add_flag(slot.caption, LV_OBJ_FLAG_HIDDEN);
        fillUnavailable(slot.box, slot.description);
    });
}

size_t DocumentationPictures::shownCount() const
{
    return std::count_if(slots.begin(), slots.end(), [](const Slot &slot) { return slot.state == State::Shown; });
}
