#pragma once
#include "../../../api/api.hpp"
#include <string>
class ResourceDetailsScreen;

struct ResourceDetailsTypes
{
enum resource_type_t
    {
        RESOURCE_TYPE_MACHINE,
        RESOURCE_TYPE_DOOR,
    };

enum button_click_type_t
    {
        BUTTON_CLICK_TYPE_START_SESSION,
        BUTTON_CLICK_TYPE_STOP_SESSION,
        BUTTON_CLICK_TYPE_LOCK_DOOR,
        BUTTON_CLICK_TYPE_UNLOCK_DOOR,
        BUTTON_CLICK_TYPE_UNLATCH_DOOR,
        BUTTON_CLICK_TYPE_FLOW_BUTTON,
        BUTTON_CLICK_TYPE_LOGOUT,
        BUTTON_CLICK_TYPE_BACK,
        BUTTON_CLICK_TYPE_REPORT_PROBLEM,
        // "Change project" of the card holder's own running session (ATT-1421).
        BUTTON_CLICK_TYPE_SWITCH_PROJECT,
        // The gear beside the resource name: "Manage" (ATT-1567).
        BUTTON_CLICK_TYPE_MANAGE,
        // Introductions and documentation (ATT-1568).
        BUTTON_CLICK_TYPE_REQUEST_INTRODUCTION,
        BUTTON_CLICK_TYPE_DOCUMENTATION,
        // The card of a maintenance or a fault: the page with all of it (ATT-1567).
        BUTTON_CLICK_TYPE_SHOW_REASON,
        // The resource name: its description (ATT-1581).
        BUTTON_CLICK_TYPE_DESCRIPTION,
        // Every meter and the operating time of the own session (ATT-1581).
        BUTTON_CLICK_TYPE_CONSUMPTION,
        // These have callbacks of their own and never reach the button callback.
        BUTTON_CLICK_TYPE_EXTEND,
        BUTTON_CLICK_TYPE_CHOOSE_PROJECT,
        BUTTON_CLICK_TYPE_PRICE,
        BUTTON_CLICK_TYPE_COST,
        BUTTON_CLICK_TYPE_PLUGIN,
    };

struct UserDetails
    {
        std::string username;
        bool canManageResource;
        bool hasIntroduction;
        bool isIntroducer;
        bool requiresSupervisor;
        bool canEndOtherSessions = false;
        // The resource list was personalised for this card, so its own-session info is authoritative.
        bool listPersonalized = false;
        // Shown in the header; empty means show the username. Last, so positional initialisers keep working.
        std::string displayName;
        // The currency of a server that bills this person (ATT-1570); empty shows no balance, price or cost.
        std::string billingCurrency{};
    };

struct ButtonClickEventData
    {
        ResourceDetailsScreen *self;
        button_click_type_t buttonClickType;
        char flowButtonId[API::MAX_FLOW_BUTTON_ID_LEN]; // valid when buttonClickType == BUTTON_CLICK_TYPE_FLOW_BUTTON
        // BUTTON_CLICK_TYPE_STOP_SESSION: 0 ends the card holder's own session, else force-stops this one.
        uint32_t usageId = 0;
    };
};
