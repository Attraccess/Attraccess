import type { LeftoverLogin } from '../../../shared/management';
import { useWagoTranslations } from '../i18n';

/** The MQTT logins Attraccess could not delete, and that they still work until deleted. */
export function LeftoverLoginList({ logins }: { logins: LeftoverLogin[] }) {
  const { t } = useWagoTranslations();
  return (
    <>
      <ul className="wg:list-disc wg:pl-5">
        {logins.map((login) => (
          <li key={`${login.server}/${login.username}`} className="wg:wrap-anywhere">
            {t('management.leftover.item', { username: login.username, server: login.server })}
          </li>
        ))}
      </ul>
      <p>{t('management.leftover.hint')}</p>
    </>
  );
}
