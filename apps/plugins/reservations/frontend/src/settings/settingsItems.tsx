import type { ResourceSettingsItem } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { CalendarCheckIcon, CalendarClockIcon, GaugeIcon, ShieldCheckIcon, TimerIcon } from 'lucide-react';
import de from '../de.json';
import en from '../en.json';
import { BookingSettingsItem } from './BookingSettingsItem';
import { CheckInSettingsItem } from './CheckInSettingsItem';
import { HoursSettingsItem } from './HoursSettingsItem';
import { LimitsSettingsItem } from './LimitsSettingsItem';
import { RulesSettingsItem } from './RulesSettingsItem';

/** The entries of the "Reservations" group in the resource settings directory, in the app's current language. */
export function settingsItems(): ResourceSettingsItem[] {
  const text = useTranslationState.getState().language === 'de' ? de : en;
  const fields = text.settings.fields;
  const entry = (key: keyof typeof text.settingsItems & ('booking' | 'rules' | 'limits' | 'checkIn' | 'hours')) =>
    text.settingsItems[key];
  return [
    {
      key: 'booking',
      ...entry('booking'),
      icon: <CalendarCheckIcon size={19} />,
      searchTerms: [text.settings.enabled, text.settings.approvalRequired, text.settings.whoCanBook.label],
      render: ({ resourceId }) => <BookingSettingsItem resourceId={resourceId} />,
    },
    {
      key: 'rules',
      ...entry('rules'),
      icon: <TimerIcon size={19} />,
      searchTerms: [
        fields.timeStepMinutes,
        fields.minDurationMinutes,
        fields.maxDurationMinutes,
        fields.maxAdvanceDays,
        fields.minLeadMinutes,
      ],
      render: ({ resourceId }) => <RulesSettingsItem resourceId={resourceId} />,
    },
    {
      key: 'limits',
      ...entry('limits'),
      icon: <GaugeIcon size={19} />,
      searchTerms: [fields.bufferBeforeMinutes, fields.bufferAfterMinutes, fields.maxActiveBookingsPerUser],
      render: ({ resourceId }) => <LimitsSettingsItem resourceId={resourceId} />,
    },
    {
      key: 'check-in',
      ...entry('checkIn'),
      icon: <ShieldCheckIcon size={19} />,
      searchTerms: [
        text.settings.checkInEnabled,
        fields.confirmWindowMinutes,
        fields.checkInGraceMinutes,
        fields.earlyCheckInMinutes,
        fields.handoverReminderMinutes,
      ],
      render: ({ resourceId }) => <CheckInSettingsItem resourceId={resourceId} />,
    },
    {
      key: 'hours',
      ...entry('hours'),
      icon: <CalendarClockIcon size={19} />,
      searchTerms: [text.settings.groups.hours],
      render: ({ resourceId }) => <HoursSettingsItem resourceId={resourceId} />,
    },
  ];
}
