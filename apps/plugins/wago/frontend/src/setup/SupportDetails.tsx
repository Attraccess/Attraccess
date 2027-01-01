import { Button, useDateTimeFormatter } from '@attraccess/plugins-frontend-ui';
import { Disclosure } from '@heroui/react';
import { useState } from 'react';
import type { SetupFailure } from '../../../shared/setup';
import { useWagoTranslations } from '../i18n';

interface SupportDetailsProps {
  failure: SetupFailure;
  address: string;
  model: string | null;
  firmware: string | null;
}

/** The technical facts of a failure, folded away, as one block to copy. */
export function SupportDetails({ failure, address, model, firmware }: SupportDetailsProps) {
  const { t } = useWagoTranslations();
  const formatDateTime = useDateTimeFormatter({ showSeconds: true });
  const [copied, setCopied] = useState(false);
  const lines = [
    // The waiting screen calls the first step "Controller checked", which reads wrongly when the check is what failed.
    [
      t('setup.failure.step'),
      t(failure.step === 'check' ? 'setup.failure.checkStep' : `setup.running.steps.${failure.step}`),
    ],
    [t('setup.failure.reason'), failure.code],
    ...(failure.exitCode === null ? [] : [[t('setup.failure.exitCode'), String(failure.exitCode)]]),
    [
      t('setup.failure.controller'),
      model || firmware
        ? t('setup.failure.firmware', {
            model: model ?? t('setup.failure.unknown'),
            firmware: firmware ?? t('setup.failure.unknown'),
          })
        : t('setup.failure.unknown'),
    ],
    [t('setup.failure.address'), address],
    [t('setup.failure.time'), formatDateTime(failure.at)],
  ];
  const text = lines.map(([label, value]) => `${label}: ${value}`).join('\n');

  return (
    <Disclosure>
      <Disclosure.Heading>
        <Button slot="trigger" variant="ghost" size="sm" className="wg:-ml-3">
          <span className="wg:flex wg:items-center wg:gap-1">
            {t('setup.failure.details')}
            <Disclosure.Indicator />
          </span>
        </Button>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="wg:flex wg:flex-col wg:items-start wg:gap-2">
          <pre className="wg:max-w-full wg:whitespace-pre-wrap wg:break-all wg:text-sm">{text}</pre>
          {/* Browsers offer the clipboard only on secure pages. */}
          {navigator.clipboard && (
            <Button
              size="sm"
              variant="secondary"
              onPress={() =>
                void navigator.clipboard.writeText(text).then(
                  () => setCopied(true),
                  () => setCopied(false),
                )
              }
            >
              {t(copied ? 'setup.failure.copied' : 'setup.failure.copy')}
            </Button>
          )}
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}
