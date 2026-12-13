#pragma once

#include <cstdint>

#include "../api/api.hpp"
#include "../display/screens/status/statusScreen.hpp"

#ifdef HAS_LVGL_DISPLAY
// What the flows of a signed-in person (introductions, documentation) need from the application. All calls are made
// with the LVGL lock held.
class ReaderFlowHost
{
public:
    // The resource as the server described it to the signed-in person; nullptr without such a list.
    virtual const API::ResourceBrief *flowResource(uint32_t resourceId) const = 0;
    virtual const std::string &flowUsername() const = 0;
    // The sign-out countdown stands still while the server works.
    virtual void pauseSignOut() = 0;
    virtual void resumeSignOut() = 0;
    virtual void restartSignOut() = 0;
    virtual void refreshResources() = 0;
    virtual void showFlowStatus(StatusScreen::Config config) = 0;
    // Back to the screen the flow was opened from.
    virtual void leaveFlow() = 0;
    // Back to "Manage" of the selected resource, or to its details when there is nothing left to manage.
    virtual void leaveFlowToManage() = 0;
    // The server no longer talks to the card in front of the reader.
    virtual void dropCardConversation() = 0;

protected:
    ~ReaderFlowHost() = default;
};
#endif
