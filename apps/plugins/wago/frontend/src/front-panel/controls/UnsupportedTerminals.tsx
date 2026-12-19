import { Chip } from '@heroui/react';
import { cc100VariantOf, isConfigurableCc100Terminal } from '../../../../shared/cc100-variants';
import { useWagoTranslations } from '../../i18n';

/**
 * The onboard terminals of the controller's CC100 variant that Attraccess cannot configure yet (analog, RTD, CAN,
 * DALI, the 751-9402's DIO5-DIO8 and second RS-485 port on X8): shown so the panel matches the device, never editable.
 * The RS-485 port on X11 has its own bus settings.
 */
export function UnsupportedTerminals({ model }: { model: string | null | undefined }) {
  const { t } = useWagoTranslations();
  const terminals = cc100VariantOf(model).terminals.filter(
    (terminal) =>
      !isConfigurableCc100Terminal(terminal) && !(terminal.kind === 'rs485' && terminal.connector === 'X11'),
  );
  if (!terminals.length) return null;
  return (
    <section aria-label={t('panel.unsupported')} className="wg:lg:col-span-2">
      <h2 className="wg:mb-1 wg:text-sm wg:font-medium wg:text-muted">{t('panel.unsupported')}</h2>
      <p className="wg:mb-3 wg:text-xs wg:text-muted">{t('panel.unsupportedHint')}</p>
      <ul className="wg:flex wg:flex-wrap wg:gap-2">
        {terminals.map((terminal) => (
          <li key={terminal.name}>
            <Chip size="sm" variant="soft">
              {t('panel.unsupportedTerminal', {
                name: terminal.name,
                connector: terminal.connector,
                kind: t(`panel.terminalKinds.${terminal.kind}`),
              })}
            </Chip>
          </li>
        ))}
      </ul>
    </section>
  );
}
