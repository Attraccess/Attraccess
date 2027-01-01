import { Button } from '@attraccess/plugins-frontend-ui';
import { CircleAlertIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SetupFailure, SetupFailureCode } from '../../../shared/setup';
import { useWagoTranslations } from '../i18n';
import { ScreenTitle } from './ScreenTitle';
import { SupportDetails } from './SupportDetails';

const MQTT_SERVER_PAGE = '/devices/mqtt/servers';
const WAGO_SETTINGS_PAGE = '/settings#plugins';

/** Retrying cannot change these: the way forward is another controller or address. */
const BACK_TO_SEARCH: SetupFailureCode[] = [
  'not-a-wago-controller',
  'already-set-up',
  'controller-changed',
  'unsupported-model',
];
const NEEDS_PASSWORD: SetupFailureCode[] = ['password-refused', 'login-rights'];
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
  /** Shown above the buttons, such as a retry that did not get through. */
  notice?: ReactNode;
  /** The stop action of a stored setup. */
  stop?: ReactNode;
}

/** Every failure: what happened, what to do, one main button and folded-away details for support. */
export function FailureScreen(props: FailureScreenProps) {
  const { failure, retrying, onRetry, onBack, onPassword } = props;
  const { t } = useWagoTranslations();
  const navigate = useNavigate();
  // The controller that answers now is not the one that was erased.
  const erased = props.erased && failure.code !== 'controller-changed';
  const text = (part: 'title' | 'what' | 'fix') => t(`setup.failure.codes.${failure.code}.${part}`);
  const settings = MQTT_SERVER.includes(failure.code)
    ? { label: t('setup.failure.mqttSettings'), press: () => navigate(MQTT_SERVER_PAGE) }
    : failure.code === 'mqtt-not-chosen'
      ? { label: t('setup.failure.wagoSettings'), press: () => navigate(WAGO_SETTINGS_PAGE) }
      : null;
  const password =
    NEEDS_PASSWORD.includes(failure.code) && onPassword
      ? { label: t('setup.failure.password'), press: onPassword }
      : null;
  const toSearch = BACK_TO_SEARCH.includes(failure.code);
  const retry = { label: t('setup.failure.retry'), press: onRetry };
  const fix = settings ?? password;
  // Once the controller has been changed, trying again is the way forward and takes the leftovers with it.
  const main = erased
    ? retry
    : (fix ?? (toSearch && onBack ? { label: t('setup.failure.back'), press: onBack } : retry));
  const retryIsMain = main === retry;

  return (
    <div className="wg:flex wg:max-w-xl wg:flex-col wg:gap-4">
      <div role="alert" className="wg:flex wg:flex-col wg:gap-2">
        <div className="wg:flex wg:items-center wg:gap-3">
          <span className="wg:flex wg:size-10 wg:shrink-0 wg:items-center wg:justify-center wg:rounded-full wg:bg-danger-soft">
            <CircleAlertIcon aria-hidden className="wg:size-5 wg:text-danger" />
          </span>
          <ScreenTitle>{erased ? t('setup.failure.halted') : text('title')}</ScreenTitle>
        </div>
        {erased && <p className="wg:font-semibold">{text('title')}</p>}
        <p>{text('what')}</p>
        <p>{text('fix')}</p>
        <p className="wg:text-muted">{t(erased ? 'setup.failure.leftovers' : 'setup.failure.unchanged')}</p>
      </div>
      <SupportDetails
        failure={failure}
        address={props.address}
        model={failure.controller?.model ?? props.model ?? null}
        firmware={failure.controller?.firmware ?? props.firmware ?? null}
      />
      {props.notice}
      <div className="wg:flex wg:flex-wrap wg:justify-end wg:gap-2">
        {props.stop}
        {/* A stored setup offers to stop it; going back to the search would only leave it there. */}
        {!props.stop && onBack && !(toSearch && !erased) && (
          <Button variant="secondary" onPress={onBack}>
            {t('setup.failure.back')}
          </Button>
        )}
        {erased && fix && (
          <Button variant="secondary" onPress={fix.press}>
            {fix.label}
          </Button>
        )}
        {!retryIsMain && !toSearch && (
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
