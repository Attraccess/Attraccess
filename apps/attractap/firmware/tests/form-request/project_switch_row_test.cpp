#include "project_switch_row.hpp"

#include <cstdio>

static int failures = 0;

#define CHECK(cond)                                                              \
    do                                                                           \
    {                                                                            \
        if (!(cond))                                                             \
        {                                                                        \
            std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); \
            failures++;                                                          \
        }                                                                        \
    } while (0)

int main()
{
    using ProjectSwitchRow::of;
    using ProjectSwitchRow::Row;
    using ProjectSwitchRow::State;

    // The switch of session 7 from project 3.
    const Row current{7, true, 3};
    CHECK(of(current, 7, 3) == State::Current);

    // The whole session was moved to another project elsewhere: its id stays, its project does not.
    CHECK(of(Row{7, true, 4}, 7, 3) == State::Changed);
    // Split elsewhere: the card holder's session is a new one now.
    CHECK(of(Row{8, true, 3}, 7, 3) == State::Changed);
    // No longer offered for a switch (for example a switch already pending elsewhere).
    CHECK(of(Row{7, false, 3}, 7, 3) == State::Changed);
    // Ended: no own session on the row.
    CHECK(of(Row{0, false, 0}, 7, 3) == State::Gone);
    CHECK(of(Row{0, true, 3}, 7, 3) == State::Gone);
    // Switching away from no project.
    CHECK(of(Row{7, true, 0}, 7, 0) == State::Current);
    CHECK(of(Row{7, true, 5}, 7, 0) == State::Changed);

    if (failures == 0) std::printf("project_switch_row_test passed\n");
    return failures == 0 ? 0 : 1;
}
