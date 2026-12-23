import {
  useResourceGroupIntroductionsGetHistory,
  useResourceIntroductionsGetHistory,
} from '@attraccess/react-query-client';
import { useDataTableQuery } from '@attraccess/plugins-frontend-ui';
import { IntroductionHistoryModal } from '../../../components/IntroductionsManagement/history';
import { PeopleTarget } from './types';

interface HistoryModalLoaderProps {
  target: PeopleTarget;
  userId: number;
  isOpen: boolean;
  onClose: () => void;
}

export function HistoryModalLoader(props: Readonly<HistoryModalLoaderProps>) {
  const { target, userId, isOpen, onClose } = props;
  const isResource = target.type === 'resource';

  const resourceHistory = useResourceIntroductionsGetHistory({ path: { resourceId: target.id, userId } }, undefined, {
    enabled: isOpen && !!userId && isResource,
  });

  const groupHistory = useResourceGroupIntroductionsGetHistory({ path: { groupId: target.id, userId } }, undefined, {
    enabled: isOpen && !!userId && !isResource,
  });

  const history = isResource ? resourceHistory : groupHistory;
  const { isLoading, error } = useDataTableQuery(history, { resetKey: [target.type, target.id, userId] });

  return (
    <IntroductionHistoryModal
      isOpen={isOpen}
      onClose={onClose}
      history={history.data ?? []}
      isLoading={isLoading}
      error={error}
    />
  );
}
