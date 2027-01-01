import { useGetAllCards } from '@attraccess/react-query-client';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { CreditCardIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useModuleLicense } from '../../../../../components/licenseRefusal/useModuleLicense';
import { useAuth } from '../../../../../hooks/useAuth';
import { TopicEntry, type TopicVariant } from './TopicEntry';
import en from '../../en.json';
import de from '../../de.json';

/** How many active cards the user has, with the way to their cards. Needs the permission and the Attractap module. */
export function RfidCardsTopic({ userId, variant }: Readonly<{ userId: number; variant: TopicVariant }>) {
  const { t } = useTranslations({ en, de });
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const isLicensed = useModuleLicense('attractap').status === 'licensed';
  const maySee = isLicensed && hasPermission('users.rfid-cards.manage');
  const { data: cards, isError } = useGetAllCards({ query: { userId } }, undefined, { enabled: maySee });
  if (!maySee) return null;

  const active = (cards ?? []).filter((card) => card.isActive).length;
  let value = active > 0 ? t('rfidCards.active', { count: active }) : t('rfidCards.none');
  if (!cards) value = isError ? t('topicLoadError') : '…';

  return (
    <TopicEntry
      variant={variant}
      icon={<CreditCardIcon />}
      label={t('rfidCards.title')}
      value={value}
      action={{ label: t('open'), onPress: () => navigate(`/users/${userId}/rfid-cards`), isDirect: true }}
      data-cy="user-topic-rfid-cards"
    />
  );
}
