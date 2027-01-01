import { useState } from 'react';
import { useResourceGroupsGetMany } from '@attraccess/react-query-client';
import {
  Button,
  DataTableLoadError,
  SelectableCardList,
  TableDataLoadingIndicator,
  useDataTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { Label, TextArea, TextField } from '@heroui/react';
import type { IntroductionTargetRef } from './accessModel';
import { type PickedResource, ResourcePicker } from './ResourcePicker';
import { UserSheet } from '../UserSheet';
import en from './en.json';
import de from './de.json';

interface GrantIntroductionsDrawerProps {
  /** Groups the user is introduced to, with no retraining due; they cannot be chosen again. */
  introducedGroupIds: ReadonlySet<number>;
  /** Likewise for single resources. */
  introducedResourceIds: ReadonlySet<number>;
  /** Rejects at the first failure, after `onGranted` ran for each target that worked. */
  onGrant: (
    targets: IntroductionTargetRef[],
    comment: string,
    onGranted: (target: IntroductionTargetRef) => void,
  ) => Promise<void>;
  onClose: () => void;
}

/** Introduces the user to any number of groups and single resources at once. Mount only while it is open. */
export function GrantIntroductionsDrawer(props: Readonly<GrantIntroductionsDrawerProps>) {
  const { introducedGroupIds, introducedResourceIds, onGrant, onClose } = props;
  const { t } = useTranslations({ en, de });
  const groupsQuery = useResourceGroupsGetMany();
  const { error, isLoading } = useDataTableQuery(groupsQuery);
  const groups = groupsQuery.data ?? [];
  const [groupIds, setGroupIds] = useState<ReadonlySet<string>>(new Set());
  // Without groups that were deleted since they were chosen.
  const chosenGroups = groups.filter(({ id }) => groupIds.has(String(id)));
  const [resources, setResources] = useState<PickedResource[]>([]);
  const [comment, setComment] = useState('');
  const [isGranting, setIsGranting] = useState(false);

  const submit = async () => {
    setIsGranting(true);
    try {
      const targets: IntroductionTargetRef[] = [
        ...chosenGroups.map(({ id, name }) => ({ type: 'group' as const, id, name })),
        ...resources.map(({ id, name }) => ({ type: 'resource' as const, id, name })),
      ];
      // Each leaves the selection when it is granted: after a failure only the rest is still chosen.
      await onGrant(targets, comment, ({ type, id }) => {
        if (type === 'group') setGroupIds((current) => new Set([...current].filter((other) => other !== String(id))));
        else setResources((current) => current.filter((other) => other.id !== id));
      });
      onClose();
    } catch {
      // A toast says what failed. The drawer stays open to try again.
    } finally {
      setIsGranting(false);
    }
  };

  return (
    <UserSheet
      isOpen
      onClose={() => !isGranting && onClose()}
      title={t('drawer.title')}
      footer={
        <>
          <Button variant="ghost" onPress={onClose} isDisabled={isGranting}>
            {t('drawer.cancel')}
          </Button>
          <Button
            variant="primary"
            onPress={submit}
            isDisabled={chosenGroups.length + resources.length === 0}
            isPending={isGranting}
            data-cy="grant-introductions-submit"
          >
            {t('drawer.submit')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-2">
          <h3 className="font-medium">{t('drawer.groups')}</h3>
          {error ? <DataTableLoadError error={error} /> : null}
          {isLoading ? <TableDataLoadingIndicator /> : null}
          {groupsQuery.data?.length === 0 ? <p className="text-sm text-muted">{t('drawer.noGroups')}</p> : null}
          <SelectableCardList
            aria-label={t('drawer.groups')}
            selectionMode="multiple"
            selectedIds={groupIds}
            onSelectionChange={setGroupIds}
            items={groups}
            getItemId={({ id }) => String(id)}
            getItemTextValue={({ name }) => name}
            getItemDataCy={({ id }) => `grant-introductions-group-${id}`}
            isItemDisabled={({ id }) => introducedGroupIds.has(id)}
            maxHeight={280}
            renderItem={({ id, name }) => (
              <>
                <span className="font-medium wrap-anywhere">{name}</span>
                {introducedGroupIds.has(id) ? (
                  <span className="text-sm text-muted">{t('drawer.alreadyIntroduced')}</span>
                ) : null}
              </>
            )}
          />
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="font-medium">{t('drawer.resources')}</h3>
          <p className="text-sm text-muted">{t('drawer.exceptionHint')}</p>
          <ResourcePicker introducedIds={introducedResourceIds} selected={resources} onSelectionChange={setResources} />
        </section>
        <TextField value={comment} onChange={setComment}>
          <Label>{t('drawer.comment')}</Label>
          <TextArea />
        </TextField>
      </div>
    </UserSheet>
  );
}
