import { Button } from '@attraccess/plugins-frontend-ui';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SetupFailure, SetupFailureCode } from '../../../shared/setup';
import { useWagoTranslations } from '../i18n';
import { SupportDetails } from './SupportDetails';

const MQTT_SERVER_PAGE = '/devices/mqtt/servers';
const WAGO_SETTINGS_PAGE = '/settings#plugins';

/** Retrying cannot change these: the way forward is another controller or address. */
const BACK_TO_SEARCH: SetupFailureCode[] = ['not-a-wago-controller', 'already-set-up', 'unsupported-model'];
const NEEDS_PASSWORD: SetupFailureCode[] = ['password-refused'];
const MQTT_SERVER: SetupFailureCode[] = [
  'mqtt-invalid',
  'mqtt-no-provisioner',
  'mqtt-localhost',
  'mqtt-unresolvable',
  'mqtt-unreachable',
  'mqtt-certificate',
];

interface FailureScreenProps {
  failure: SetupFailure;
  address: string;
  model?: string | null;
  firmware?: string | null;
  /** The controller was already changed. */
  erased: boolean;
  retrying?: boolean;
  onRetry: () => void;
  onBack?: () => void;
  onPassword?: () => void;
  /** The stop action of a stored setup. */
  stop?: ReactNode;
}

/** Every failure: what happened, what to do, one main button and folded-away details for support. */
export function FailureScreen(props: FailureScreenProps) {
  const { failure, erased, retrying, onRetry, onBack, onPassword } = props;
  const { t } = useWagoTranslations();
  const navigate = useNavigate();
  const text = (part: 'title' | 'what' | 'fix') => t(`setup.failure.codes.${failure.code}.${part}`);
  const settings = MQTT_SERVER.includes(failure.code)
    ? { label: t('setup.failure.mqttSettings'), path: MQTT_SERVER_PAGE }
    : failure.code === 'mqtt-not-chosen'
      ? { label: t('setup.failure.wagoSettings'), path: WAGO_SETTINGS_PAGE }
      : null;
  const main = erased
    ? { label: t('setup.failure.retry'), press: onRetry }
    : settings
      ? { label: settings.label, press: () => navigate(settings.path) }
      : NEEDS_PASSWORD.includes(failure.code) && onPassword
        ? { label: t('setup.failure.password'), press: onPassword }
        : BACK_TO_SEARCH.includes(failure.code) && onBack
          ? { label: t('setup.failure.back'), press: onBack }
          : { label: t('setup.failure.retry'), press: onRetry };
  const retryIsMain = main.press === onRetry;

  return (
    <div className="wg:flex wg:max-w-xl wg:flex-col wg:gap-4">
      <div role="alert" className="wg:flex wg:flex-col wg:gap-2">
        <h2 className="wg:text-lg wg:font-semibold">{erased ? t('setup.failure.halted') : text('title')}</h2>
        {erased && <p className="wg:font-semibold">{text('title')}</p>}
        <p>{text('what')}</p>
        <p>{text('fix')}</p>
        <p className="wg:text-muted">{t(erased ? 'setup.failure.leftovers' : 'setup.failure.unchanged')}</p>
      </div>
      <SupportDetails
        failure={failure}
        address={props.address}
        model={props.model ?? null}
        firmware={props.firmware ?? null}
      />
      <div className="wg:flex wg:flex-wrap wg:justify-end wg:gap-2">
        {props.stop}
        {onBack && main.press !== onBack && (
          <Button variant="secondary" onPress={onBack}>
            {t('setup.failure.back')}
          </Button>
        )}
        {!retryIsMain && !BACK_TO_SEARCH.includes(failure.code) && (
          <Button variant="secondary" isPending={retrying} onPress={onRetry}>
            {t('setup.failure.retry')}
          </Button>
        )}
        <Button isPending={retryIsMain && retrying} onPress={main.press}>
          {main.label}
        </Button>
      </div>
    </div>
  );
}
