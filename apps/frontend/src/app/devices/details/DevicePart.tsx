import type { DevicePartDto } from '@attraccess/react-query-client';
import type { ReactNode } from 'react';
import { DeviceReadingText } from '../shared/DeviceReadingText';
import { MAIN_PART } from '../shared/deviceValueName';
import { useDetailsTranslations } from './useDetailsTranslations';

function Group({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <div>
      <h4 className="mb-1 text-sm font-semibold">{title}</h4>
      <ul className="divide-y divide-separator text-sm">{children}</ul>
    </div>
  );
}

/** What one part of a device offers to flows, with the current value of each state. */
export function DevicePart({ part }: Readonly<{ part: DevicePartDto }>) {
  const { t, language } = useDetailsTranslations();
  const { states, events, actions } = part;
  return (
    <section className="flex flex-col gap-4" data-cy={`device-part-${part.key}`}>
      {part.key !== MAIN_PART && <h3 className="font-semibold wrap-anywhere">{part.name[language]}</h3>}
      {states.length > 0 && (
        <Group title={t('states')}>
          {states.map((state) => (
            <li key={state.key} className="flex flex-wrap justify-between gap-x-4 py-2" data-cy="device-state">
              <span className="wrap-anywhere">{state.name[language]}</span>
              <DeviceReadingText kind={state} reading={state.reading} isDetailed />
            </li>
          ))}
        </Group>
      )}
      {events.length > 0 && (
        <Group title={t('events')}>
          {events.map(({ key, name }) => (
            <li key={key} className="py-2 wrap-anywhere">
              {name[language]}
            </li>
          ))}
        </Group>
      )}
      {actions.length > 0 && (
        <Group title={t('actions')}>
          {actions.map(({ key, name, arguments: args = [] }) => (
            <li key={key} className="py-2 wrap-anywhere">
              {name[language]}
              {args.length > 0 && (
                <span className="block text-xs text-muted">
                  {t('arguments', { names: args.map((argument) => argument.name[language]).join(', ') })}
                </span>
              )}
            </li>
          ))}
        </Group>
      )}
    </section>
  );
}
