// Some printers hand out a key when somebody confirms the request on their own page; typing a key works as well.
import { useEffect, useRef, useState } from 'react';
import { Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { pollAuthorization, startAuthorization, type DriverSetup } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from './errorText';

const POLL_MS = 2000;
/** Nobody confirmed it: stop asking instead of polling for ever. */
const GIVE_UP_MS = 5 * 60_000;

interface Props {
  driver: DriverSetup;
  host: string;
  port: number | null;
  /** The key in the form now. */
  apiKey: string;
  onKey: (apiKey: string) => void;
  isDisabled?: boolean;
}

/** A request belongs to one address: another host or port starts afresh and the old request is no longer asked for. */
export function KeyRequest(props: Readonly<Props>) {
  return <KeyRequestOfAddress key={`${props.host}:${props.port ?? ''}`} {...props} />;
}

function KeyRequestOfAddress({ driver, host, port, apiKey, onKey, isDisabled }: Readonly<Props>) {
  const { t, language } = usePrinterTranslations();
  const name = driver.name;
  const [starting, setStarting] = useState(false);
  const [waiting, setWaiting] = useState<{ token: string; url: string | null } | null>(null);
  const [granted, setGranted] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ status: 'warning' | 'danger'; text: string } | null>(null);
  // State is too late for the second of two quick clicks.
  const requested = useRef(false);
  const done = useRef(onKey);
  done.current = onKey;

  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const giveUpAt = Date.now() + GIVE_UP_MS;
    const poll = async () => {
      try {
        const answer = await pollAuthorization(driver.id, { host, port }, waiting.token);
        if (stopped) return;
        if (answer.status === 'pending' && Date.now() < giveUpAt) {
          timer = setTimeout(poll, POLL_MS);
          return;
        }
        setWaiting(null);
        if (answer.status === 'granted' && answer.apiKey) {
          setGranted(answer.apiKey);
          done.current(answer.apiKey);
        } else
          setProblem({
            status: 'warning',
            text: t(answer.status === 'pending' ? 'authorize.timedOut' : 'authorize.denied', { name }),
          });
      } catch (error) {
        if (stopped) return;
        setWaiting(null);
        setProblem({ status: 'danger', text: errorText(error, language) });
      }
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waiting]);

  const start = async () => {
    if (requested.current || waiting) return;
    requested.current = true;
    setStarting(true);
    setProblem(null);
    setGranted(null);
    try {
      const request = await startAuthorization(driver.id, { host, port });
      if (request.token) setWaiting({ token: request.token, url: request.confirmUrl });
      else setProblem({ status: 'warning', text: t('authorize.unavailable', { name }) });
    } catch (error) {
      setProblem({ status: 'danger', text: errorText(error, language) });
    } finally {
      requested.current = false;
      setStarting(false);
    }
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-2">
      <div>
        <Button
          variant="secondary"
          onPress={start}
          isPending={starting}
          isDisabled={!host || !!waiting || isDisabled}
          data-cy="printers-authorize"
        >
          {t('authorize.button', { name })}
        </Button>
      </div>
      {waiting && (
        <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-2 pr:text-sm pr:text-muted">
          <Spinner size="sm" />
          <span>{t('authorize.waiting', { name })}</span>
          {waiting.url && (
            <a className="pr:underline" href={waiting.url} target="_blank" rel="noreferrer noopener">
              {t('authorize.open', { name })}
            </a>
          )}
        </div>
      )}
      {granted !== null && granted === apiKey && <StatusAlert status="success" title={t('authorize.granted')} />}
      {problem && <StatusAlert role="alert" status={problem.status} title={problem.text} />}
    </div>
  );
}
