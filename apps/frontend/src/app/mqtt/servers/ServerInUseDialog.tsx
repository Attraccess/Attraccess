import { StatusDialog, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Link } from 'react-router-dom';
import { editDevicePath } from '../../devices/shared/devicePaths';
import en from './translations/list/en.json';
import de from './translations/list/de.json';
import type { ServerInUse } from './serverInUse';

interface ServerInUseDialogProps {
  /** Null: closed. */
  refusal: ServerInUse | null;
  onClose: () => void;
}

/** Why a server was not deleted: the self-defined devices that go over it, each with the page to change it. */
export function ServerInUseDialog({ refusal, onClose }: Readonly<ServerInUseDialogProps>) {
  const { t } = useTranslations({ en, de });
  return (
    <StatusDialog
      isOpen={refusal !== null}
      onClose={onClose}
      status="warning"
      title={t('inUse.title', { name: refusal?.serverName })}
      closeLabel={t('inUse.close')}
      data-cy="mqtt-server-in-use-dialog"
    >
      <p>{t('inUse.text')}</p>
      <ul className="list-disc pl-5 wrap-anywhere">
        {refusal?.devices.map(({ id, name }) => (
          <li key={id}>
            <Link to={editDevicePath('custom', id)} className="text-accent hover:underline">
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </StatusDialog>
  );
}
