#pragma once

// What is open and what is waited for: plugin screens and taps on plugin buttons (ATT-1572). Decides which server
// messages count and when a tap may be sent; it neither draws nor sends. Hardware-free (tests/ui-schema). Used under
// lv_lock only.

#include <stdint.h>
#include <string.h>

#include "ui_screen_record.hpp"

namespace ui
{
    // Mirrors READER_UI_SCREEN_DISMISS_REASONS.
    enum class ScreenDismiss : uint8_t { Back, Replaced, Timeout, SignedOut, Unrenderable, NoAnswer };

    inline const char *dismissName(ScreenDismiss reason)
    {
        switch (reason)
        {
        case ScreenDismiss::Back: return "back";
        case ScreenDismiss::Replaced: return "replaced";
        case ScreenDismiss::Timeout: return "timeout";
        case ScreenDismiss::SignedOut: return "signed-out";
        case ScreenDismiss::Unrenderable: return "unrenderable";
        case ScreenDismiss::NoAnswer: return "no-answer";
        }
        return "back";
    }

    class ScreenFlow
    {
    public:
        enum class Open : uint8_t
        {
            Ignore,   // an old revision of the open screen
            Unwanted, // nobody is waiting for it: the server must be told it does not show
            Show,     // a new screen
            Replace,  // new content for the open one
        };
        enum class Close : uint8_t
        {
            Ignore,
            Unlock,      // the answer to a button on the resource page
            CloseScreen, // the open screen ends
        };

        bool isOpen() const { return screenId_[0] != '\0'; }
        bool isPending() const { return pending_; }
        const char *screenId() const { return screenId_; }
        uint32_t revision() const { return revision_; }
        uint32_t lastSeq() const { return seq_; }

        // A tap that is about to be sent. Returns its sequence number, or 0 while another one waits for its answer.
        uint32_t beginTap(uint32_t nowMs)
        {
            if (pending_) return 0;
            pending_ = true;
            pendingSinceMs_ = nowMs;
            return ++seq_;
        }

        // The message could not be sent: nothing will answer it. The number stays used.
        void cancelTap() { pending_ = false; }

        // UI_SCREEN_OPEN. A new screen is only ever the answer to a tap; a late one must not cover what the user does
        // now. On Show and Replace the flow has the new state already.
        Open onOpen(const char *id, uint32_t revision)
        {
            if (isOpen() && !strcmp(id, screenId_))
            {
                if (revision <= revision_) return Open::Ignore;
                revision_ = revision;
                pending_ = false;
                return Open::Replace;
            }
            if (!pending_) return Open::Unwanted;
            strncpy(screenId_, id, SCREEN_ID_CHARS);
            screenId_[SCREEN_ID_CHARS] = '\0';
            revision_ = revision;
            pending_ = false;
            return Open::Show;
        }

        // UI_SCREEN_CLOSE; `id` is null for the answer to a button on the resource page.
        Close onClose(const char *id)
        {
            if (!id)
            {
                if (isOpen() || !pending_) return Close::Ignore;
                pending_ = false;
                return Close::Unlock;
            }
            if (!isOpen() || strcmp(id, screenId_)) return Close::Ignore;
            closeLocally();
            return Close::CloseScreen;
        }

        // True when the open tap got no answer in time. The caller unlocks, closes the screen and says so.
        bool answerOverdue(uint32_t nowMs) const
        {
            return pending_ && nowMs - pendingSinceMs_ >= static_cast<uint32_t>(READER_ANSWER_TIMEOUT_MS);
        }

        void closeLocally()
        {
            screenId_[0] = '\0';
            revision_ = 0;
            pending_ = false;
        }

        // A new connection: the server has forgotten the screen and counts taps from 1 again.
        void resetConnection()
        {
            closeLocally();
            seq_ = 0;
        }

    private:
        char screenId_[SCREEN_ID_CHARS + 1] = {};
        uint32_t revision_ = 0;
        uint32_t seq_ = 0;
        uint32_t pendingSinceMs_ = 0;
        bool pending_ = false;
    };
}
