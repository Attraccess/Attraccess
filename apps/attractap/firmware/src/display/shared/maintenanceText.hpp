#pragma once

#include "../../api/maintenance_types.hpp"
#include "../../clock/wall_clock.hpp"
#include "../../platform.hpp"
#include "../i18n.hpp"
#include "../messages.hpp"
#include "wallClockText.hpp"

#include <algorithm>
#include <ctime>
#include <string>

// Times and one-line facts of maintenances, problem reports and faults (ATT-1567). Every time is in the server's time
// zone. While the reader does not know the date, nothing is "today".
namespace MaintenanceText
{
    using FirmwareI18n::Message;
    using FirmwareI18n::Text;
    using ReaderTime = ApiMaintenance::ReaderTime;

    inline WallClock::LocalTime localTime(const ReaderTime &time)
    {
        const time_t local = static_cast<time_t>(time.epoch) + static_cast<time_t>(time.utcOffsetMinutes) * 60;
        tm parts{};
        gmtime_r(&local, &parts);
        WallClock::LocalTime result;
        result.valid = time.known();
        result.year = parts.tm_year + 1900;
        result.month = parts.tm_mon + 1;
        result.day = parts.tm_mday;
        result.weekday = parts.tm_wday;
        result.hour = parts.tm_hour;
        result.minute = parts.tm_min;
        return result;
    }

    // Whole days from `time` to today: 0 today, 1 yesterday; false while the date is unknown.
    inline bool daysAgo(const ReaderTime &time, int64_t &days)
    {
        const WallClock::LocalTime now = WallClock::now();
        if (!now.valid || !time.known()) return false;
        tm today{};
        today.tm_year = now.year - 1900;
        today.tm_mon = now.month - 1;
        today.tm_mday = now.day;
        const int64_t localDay = (static_cast<int64_t>(time.epoch) + time.utcOffsetMinutes * 60) / 86400;
        days = static_cast<int64_t>(timegm(&today)) / 86400 - localDay;
        return true;
    }

    inline bool isToday(const ReaderTime &time)
    {
        int64_t days = 0;
        return daysAgo(time, days) && days == 0;
    }

    inline Text clock(const ReaderTime &time)
    {
        return Text::literal(WallClockText::clock(localTime(time))) /* i18n-data: Language-neutral clock value. */;
    }

    // "Fr 11.12."
    inline Text date(const ReaderTime &time, Message form = Message::ShortDate)
    {
        static constexpr Message weekdays[] = {Message::ShortSunday, Message::ShortMonday, Message::ShortTuesday,
            Message::ShortWednesday, Message::ShortThursday, Message::ShortFriday, Message::ShortSaturday};
        static constexpr Message months[] = {Message::ShortJanuary, Message::ShortFebruary, Message::ShortMarch,
            Message::ShortApril, Message::ShortMay, Message::ShortJune, Message::ShortJuly, Message::ShortAugust,
            Message::ShortSeptember, Message::ShortOctober, Message::ShortNovember, Message::ShortDecember};
        const auto local = localTime(time);
        return Text::format(form,
            {weekdays[local.weekday % 7], Text::literal(std::to_string(local.day)) /* i18n-data: Calendar day number within a localized date caption. */, months[(local.month + 11) % 12]});
    }

    // "16:00" today, else "Fr 11.12., 18:00"
    inline Text timeOrDate(const ReaderTime &time)
    {
        return isToday(time) ? clock(time) : Text::format(Message::DayAndTime, {date(time), clock(time)});
    }

    // "16:00 Uhr" today, else "Fr 11.12., 18:00"
    inline Text expectedEnd(const ReaderTime &time)
    {
        return isToday(time) ? Text::format(Message::TimeOfDay, {clock(time)}) : timeOrDate(time);
    }

    // For a narrow place: "16:00" today, else "Fr 11.12."
    inline Text timeOrDay(const ReaderTime &time) { return isToday(time) ? clock(time) : date(time); }

    // "Heute, 12:40", "Gestern, 18:05", "Do 10.12., 09:12"; `inText` writes today and yesterday in lower case.
    inline Text dayAndTime(const ReaderTime &time, bool inText = false)
    {
        int64_t days = 0;
        if (!daysAgo(time, days) || days < 0 || days > 1) return Text::format(Message::DayAndTime, {date(time), clock(time)});
        const Message day = days == 0 ? (inText ? Message::TodayInText : Message::Today)
                                      : (inText ? Message::YesterdayInText : Message::Yesterday);
        return Text::format(Message::DayAndTime, {day, clock(time)});
    }

    // A maintenance never ends on its own: past its expected end it is overdue. The server's flag is as old as the last
    // list, so the reader's clock, when it is set, also decides.
    inline bool isOverdue(bool overdue, const ReaderTime &end)
    {
        if (!end.known()) return false;
        return overdue || (WallClock::now().valid && static_cast<int64_t>(::time(nullptr)) >= static_cast<int64_t>(end.epoch));
    }

    // "In Wartung bis 16:00", "In Wartung · überfällig", "In Wartung · Ende offen"; `compact` leaves out the time of an
    // end on another day, so the line fits the half-width row of the signed-in list.
    inline Text statusLine(const ApiMaintenance::ListedMaintenance &maintenance, bool compact = false)
    {
        if (!maintenance.end.known()) return Message::InMaintenanceEndOpen;
        if (isOverdue(maintenance.overdue, maintenance.end)) return Message::InMaintenanceOverdue;
        return Text::format(Message::InMaintenanceUntil, {isToday(maintenance.end) ? clock(maintenance.end)
            : compact ? date(maintenance.end, Message::NarrowDate) : timeOrDate(maintenance.end)});
    }

    // The compact line when it fits `label` in the language on screen, else only that the machine is in maintenance.
    inline Text statusLineFor(const ApiMaintenance::ListedMaintenance &maintenance, lv_obj_t *label)
    {
        const Text line = statusLine(maintenance, true);
        lv_point_t size{};
        lv_text_get_size(&size, line.render(State::getActiveLanguage()).c_str(), lv_obj_get_style_text_font(label, LV_PART_MAIN),
                         lv_obj_get_style_text_letter_space(label, LV_PART_MAIN), 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
        return size.x <= lv_obj_get_content_width(label) ? line : Text(Message::UnderMaintenance);
    }

    inline Text number(uint32_t value)
    {
        return Text::literal(std::to_string(value)) /* i18n-data: Supplied number, address, timestamp, duration or numeric progress; the enclosing UI message owns its caption. */;
    }

    inline Text reportCount(uint32_t count)
    {
        return count == 1 ? Text(Message::ReportCountOne) : Text::format(Message::ReportCount, {number(count)});
    }

    // "vor 2 Std."
    inline Text age(uint32_t seconds)
    {
        if (seconds < 60) return Message::AgeNow;
        if (seconds < 3600) return Text::format(Message::AgeMinutes, {number(seconds / 60)});
        if (seconds < 86400) return Text::format(Message::AgeHours, {number(seconds / 3600)});
        if (seconds < 2 * 86400) return Message::AgeOneDay;
        return Text::format(Message::AgeDays, {number(seconds / 86400)});
    }

    inline uint32_t newestReportAge(const ApiMaintenance::MaintenanceManagement &management)
    {
        return management.newestReportAgeSeconds + (millis() - management.receivedMs) / 1000;
    }
}
