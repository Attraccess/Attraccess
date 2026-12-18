import { Button, QrScanner, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useMatterTranslations } from '../i18n';
import { ImageUpload } from './ImageUpload';
import { setupCodeFromScan } from './qrDecode';
import { parseSetupCode } from './setupCode';
import { StepHeading } from './StepHeading';

const SOURCES = ['camera', 'image', 'type'] as const;
type Source = (typeof SOURCES)[number];

/** The scanner comes from the host, and Attraccess 2.0.0 to 2.0.2 do not have it: there a photo or typing must do. */
const isOffered = (source: Source) => source !== 'camera' || typeof QrScanner === 'function';

/**
 * Step 1: the setup code from the camera, a picture or the keyboard. Every source ends in the same field, so every form
 * leads to the same request. A scanned or uploaded code that checks out starts at once, without another click. The code is checked locally first (check digit, `MT:` format) and an invalid code never
 * leaves the browser. It lives in this component's state only: no storage, no URL, no cache. `error` is the translated
 * text of a refused start; `initialValue` is the code the person entered before going back from the next step.
 * `bluetoothNext` says the code goes straight to the Bluetooth step (the person chose to try over Bluetooth).
 * `onCancel` leaves the add page without a device.
 */
export function CodeEntryStep({
  starting,
  error,
  initialValue = '',
  bluetoothNext = false,
  onStart,
  onCancel,
}: Readonly<{
  starting: boolean;
  error: string | null;
  initialValue?: string;
  bluetoothNext?: boolean;
  onStart: (code: string) => void;
  onCancel: () => void;
}>) {
  const { t } = useMatterTranslations();
  const [source, setSource] = useState<Source>('type');
  const [value, setValue] = useState(initialValue);
  const [touched, setTouched] = useState(false);
  const parsed = parseSetupCode(value);
  const invalid = touched && !parsed.ok;

  const received = (text: string) => {
    const code = setupCodeFromScan(text);
    setValue(code);
    setTouched(true);
    setSource('type');
    const scanned = parseSetupCode(code);
    if (scanned.ok && !starting) onStart(scanned.code);
  };

  const submit = () => {
    setTouched(true);
    if (parsed.ok) onStart(parsed.code);
  };

  return (
    <form
      className="mt:flex mt:flex-col mt:gap-4"
      noValidate
      onSubmit={(event) => {
        // Enter in the field submits like the button; the page itself never reloads.
        event.preventDefault();
        submit();
      }}
      data-cy="matter-code-step"
    >
      <StepHeading>{t('commissioning.code.title')}</StepHeading>
      {bluetoothNext && (
        <StatusAlert status="accent" data-cy="matter-code-bluetooth-next">
          {t('commissioning.code.bluetoothNext')}
        </StatusAlert>
      )}
      <div className="mt:flex mt:flex-wrap mt:gap-2" role="group" aria-label={t('commissioning.code.sources')}>
        {SOURCES.filter(isOffered).map((entry) => (
          <Button
            key={entry}
            size="sm"
            variant={source === entry ? 'primary' : 'tertiary'}
            aria-pressed={source === entry}
            onPress={() => setSource(entry)}
            data-cy={`matter-code-source-${entry}`}
          >
            {t(`commissioning.code.source.${entry}`)}
          </Button>
        ))}
      </div>
      {source === 'camera' && (
        <QrScanner
          onScan={received}
          findProblem={(text) => (parseSetupCode(setupCodeFromScan(text)).ok ? null : t('commissioning.camera.wrong'))}
          fallbackHint={t('commissioning.camera.fallback')}
        />
      )}
      {source === 'image' && <ImageUpload onScan={received} />}
      <TextField
        value={value}
        onChange={(next) => {
          setValue(next);
          setTouched(false);
        }}
        isInvalid={invalid}
        data-cy="matter-code-field"
      >
        <Label>{t('commissioning.code.label')}</Label>
        <Input
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          data-1p-ignore
          placeholder="MT:… / 3497 011 2332"
          data-cy="matter-code-input"
        />
        <Description>{t('commissioning.code.hint')}</Description>
        <FieldError data-cy="matter-code-error">
          {t(`commissioning.code.problem.${parsed.problem ?? 'empty'}`)}
        </FieldError>
      </TextField>
      {error && (
        <StatusAlert status="danger" title={t('commissioning.code.failed')} data-cy="matter-code-request-error">
          {error}
        </StatusAlert>
      )}
      <div className="mt:flex mt:justify-end mt:gap-2">
        <Button variant="secondary" onPress={onCancel} data-cy="matter-code-cancel">
          {t('commissioning.code.cancel')}
        </Button>
        <Button variant="primary" type="submit" isPending={starting} data-cy="matter-code-start">
          {t('commissioning.code.start')}
        </Button>
      </div>
    </form>
  );
}
