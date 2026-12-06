#pragma once

#include <cstdint>

// Whether the list row of a resource still shows the session a project switch was started for (ATT-1421, ATT-1459).
// The picker, the choice and the usage forms of a switch only make sense for that session, under the project it had.
namespace ProjectSwitchRow {
enum class State {
    Current, // same session, still offered for a switch, still under the project the switch started from
    Changed, // the session was moved to another project, split elsewhere, or is no longer offered for a switch
    Gone,    // the card holder has no session of their own on the resource any more
};

struct Row {
    uint32_t ownUsageId;
    bool canSwitchProject;
    uint32_t ownProjectId;
};

inline State of(const Row &row, uint32_t usageId, uint32_t fromProjectId) {
    if (row.ownUsageId == 0) return State::Gone;
    // Moving the whole session elsewhere keeps its record, so the project is compared as well as the session.
    if (row.canSwitchProject && row.ownUsageId == usageId && row.ownProjectId == fromProjectId) return State::Current;
    return State::Changed;
}
} // namespace ProjectSwitchRow
