#pragma once

#include <string>

#include "../../api/api.hpp"
#include "sessionOccupancy.hpp"

// Names of people for display. Never compare them: the server's user name identifies a session, not these.
namespace PersonName
{
    // Who uses the resource now; an older server sends no display name, and a server that hides names sends none at all.
    inline std::string activeUser(const API::ResourceBrief &resource)
    {
        return SessionOccupancy::detail::oneLine(resource.activeUserDisplayName[0] ? resource.activeUserDisplayName : resource.activeUser);
    }

    // "Kim" of "Kim Sommer", for narrow places. An initial or a title ("K.", "Dr.") keeps the word after it.
    inline std::string shortForm(const std::string &name)
    {
        size_t end = name.find(' ');
        while (end != std::string::npos && end > 0 && name[end - 1] == '.') end = name.find(' ', end + 1);
        return name.substr(0, end);
    }
}
