#pragma once
#include "../dependencies.hpp"
#include <atomic>

#if defined(HAS_LVGL_DISPLAY)
// Balance, prices, running cost and top-up of the signed-in person (application_billing.cpp). The pages own the reader
// in APPLICATION_STATE_TOP_UP, like the keypad of older servers always did.
struct BillingFlow
{
    enum class Page : uint8_t { None, Balance, Prices, Cost, Amounts, Keypad, Waiting, Result };
    Page page = Page::None;
    // The page "My balance" was opened from; None: the list or the details.
    Page balanceReturn = Page::None;
    // Counts sign-ins and sign-outs. An answer received during one of them is dropped in every other.
    std::atomic<uint32_t> login{0};
    // millis() of the outstanding request, 0 for none.
    uint32_t balanceRequestedAt = 0;
    uint32_t pricesRequestedAt = 0;
    // The balance the server last told this person, as shown beside the amounts.
    std::string balance;
    // The server refused a start for want of balance: the amounts opened by themselves.
    bool afterRefusedStart = false;

    // The amount on its way to the terminal, 0 for none. An answer may come after the reader gave up on it: every
    // request since the page opened still counts, as its payment is running.
    uint32_t sendingAmount = 0;
    uint32_t sentAt = 0;
    uint32_t firstRequestId = 0;
    uint32_t lastRequestId = 0;

    // The payment the reader waits for, or showed as still open.
    uint32_t topUpId = 0;
    uint32_t waitingSince = 0;
    bool countdownPaused = false;

    // What the cost page shows.
    uint32_t costStamp = 0;
    bool costFresh = false;
    bool costPending = false;
};
#endif
