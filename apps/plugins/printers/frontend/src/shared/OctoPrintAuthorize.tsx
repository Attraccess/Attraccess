// OctoPrint hands out a key when somebody confirms the request on its own page; typing a key works as well.
import { useEffect, useRef, useState } from 'react';
import { Spinner } from '@heroui/react';
import { Button, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { pollAuthorization, startAuthorization, type DriverId } from '../api';
import { usePrinterTranslations } from '../i18n';
import { errorText } from './errorText';

const POLL_MS = 2000;
/** Nobody confirmed it: stop asking instead of polling for ever. */
const GIVE_UP_MS = 5 * 60_000;

export function OctoPrintAuthorize({
  driver,
  host,
  port,
  onKey,
}: {
  driver: DriverId;
  host: string;
  port: number | null;
  onKey: (apiKey: string) => void;
}) {
  const { t, language } = usePrinterTranslations();
  const [waiting, setWaiting] = useState<{ token: string; url: string | null } | null>(null);
  const [message, setMessage] = useState<{ status: 'success' | 'warning' | 'danger'; text: string } | null>(null);
  const done = useRef(onKey);
  done.current = onKey;

  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const giveUpAt = Date.now() + GIVE_UP_MS;
    const poll = async () => {
      try {
        const answer = await pollAuthorization(driver, { host, port }, waiting.token);
        if (stopped) return;
        if (answer.status === 'pending' && Date.now() < giveUpAt) {
          timer = setTimeout(poll, POLL_MS);
          return;
        }
        setWaiting(null);
        if (answer.status === 'granted' && answer.apiKey) {
          done.current(answer.apiKey);
          setMessage({ status: 'success', text: t('authorize.granted') });
        } else setMessage({ status: 'warning', text: t('authorize.denied') });
      } catch (error) {
        if (stopped) return;
        setWaiting(null);
        setMessage({ status: 'danger', text: errorText(error, language) });
      }
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waiting, driver, host, port]);

  const start = async () => {
    setMessage(null);
    try {
      const request = await startAuthorization(driver, { host, port });
      if (request.token) setWaiting({ token: request.token, url: request.confirmUrl });
      else setMessage({ status: 'warning', text: t('authorize.unavailable') });
    } catch (error) {
      setMessage({ status: 'danger', text: errorText(error, language) });
    }
  };

  return (
    <div className="pr:flex pr:flex-col pr:gap-2">
      <div>
        <Button variant="secondary" onPress={start} isDisabled={!host || !!waiting} data-cy="printers-authorize">
          {t('authorize.button')}
        </Button>
      </div>
      {waiting && (
        <div className="pr:flex pr:flex-wrap pr:items-center pr:gap-2 pr:text-sm pr:text-muted">
          <Spinner size="sm" />
          <span>{t('authorize.waiting')}</span>
          {waiting.url && (
            <a className="pr:underline" href={waiting.url} target="_blank" rel="noreferrer noopener">
              {t('authorize.open')}
            </a>
          )}
        </div>
      )}
      {message && <StatusAlert status={message.status} title={message.text} />}
    </div>
  );
}
