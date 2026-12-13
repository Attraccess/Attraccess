#pragma once

#include <ArduinoJson.h>
#include <cstdint>
#include <functional>
#include <vector>
#include <lvgl.h>

#include "documentationPictures.hpp"

// Draws the server's blocks of one documentation chapter (GET_DOCUMENTATION) into a scrolling column. Texts are shown
// straight out of the reply, so the reply must outlive the objects.
class DocumentationBlocks
{
public:
    // `onLink` gets the index into the page's links.
    void build(lv_obj_t *column, JsonArrayConst blocks, DocumentationPictures &pictures, std::function<void(uint32_t)> onLink);
    // Before the objects are deleted.
    void clear() { linkedTexts.clear(); }

private:
    // A text with links: which piece was tapped is looked up in its runs.
    struct LinkedText
    {
        lv_obj_t *object;
        JsonArrayConst runs;
    };
    std::vector<LinkedText> linkedTexts;
    std::function<void(uint32_t)> onLink;

    lv_obj_t *createText(lv_obj_t *parent, JsonArrayConst runs);
    void createListItem(lv_obj_t *parent, JsonObjectConst block);
    void onTextTapped(lv_obj_t *object);
};
