import type { RememberedDeviceStateDto } from '@attraccess/react-query-client';
import { deviceValueName } from '../../shared/deviceValueName';
import { useDeviceValueText } from '../../shared/useDeviceValueText';
import { useDetailsTranslations } from '../useDetailsTranslations';

interface RememberedStatesProps {
  states: readonly RememberedDeviceStateDto[];
}

/** What flows set last, which is what a device gets back. */
export function RememberedStates({ states }: Readonly<RememberedStatesProps>) {
  const { t, language } = useDetailsTranslations();
  const valueText = useDeviceValueText();
  return (
    <div className="text-sm" data-cy="device-interruption-remembered">
      <h3 className="mb-1 font-medium">{t('interruption.remembered')}</h3>
      {states.length === 0 ? (
        <p className="text-muted">{t('interruption.nothingRemembered')}</p>
      ) : (
        <ul className="divide-y divide-separator">
          {states.map((entry) => (
            <li key={`${entry.part}/${entry.state}`} className="flex flex-wrap justify-between gap-x-4 py-1.5">
              <span className="wrap-anywhere">{deviceValueName(entry, language)}</span>
              {/* Without a state of the device the action names it, and "Switch on" says it all. */}
              {(entry.type !== null || typeof entry.value !== 'boolean') && (
                <span className="wrap-anywhere">
                  {valueText({ ...entry, type: entry.type ?? 'text' }, entry.value)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
