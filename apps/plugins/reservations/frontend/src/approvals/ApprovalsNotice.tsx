import { AlertStatusIcon, Button } from '@attraccess/plugins-frontend-ui';
import { Alert } from '@heroui/react';
import { useNavigate } from 'react-router-dom';
import { useReservationsTranslations } from '../i18n';

/** "3 requests wait for your approval" above the calendar, with the way to the approvals tab. */
export function ApprovalsNotice({ count }: Readonly<{ count: number }>) {
  const { t } = useReservationsTranslations();
  const navigate = useNavigate();
  return (
    <Alert status="warning" data-cy="reservations-approvals-notice">
      <AlertStatusIcon status="warning" />
      <Alert.Content>
        <Alert.Title>{t('approvals.notice', { count })}</Alert.Title>
        <div className="rv:mt-2">
          <Button
            size="sm"
            variant="secondary"
            onPress={() => navigate('/reservations/approvals')}
            data-cy="reservations-approvals-notice-open"
          >
            {t('approvals.open')}
          </Button>
        </div>
      </Alert.Content>
    </Alert>
  );
}
