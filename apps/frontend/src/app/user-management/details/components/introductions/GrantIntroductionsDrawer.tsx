import { useState } from 'react';
import { useResourceGroupsGetMany } from '@attraccess/react-query-client';
import {
  Button,
  DataTableLoadError,
  SelectableCardList,
  StandardDrawer,
  TableDataLoadingIndicator,
  useDataTableQuery,
  useTranslations,
} from '@attraccess/plugins-frontend-ui';
import { DrawerBody, DrawerFooter, DrawerHeader, DrawerHeading, Label, TextArea, TextField } from '@heroui/react';
import type { PeopleTarget } from '../../../../resources/PeopleManagement/types';
import { type PickedResource, ResourcePicker } from './ResourcePicker';
import en from './en.json';
import de from './de.json';

interface GrantIntroductionsDrawerProps {
  /** Groups the user is introduced to, with no retraining due; they cannot be chosen again. */
  introducedGroupIds: ReadonlySet<number>;
  /** Likewise for single resources. */
  introducedResourceIds: ReadonlySet<number>;
  onGrant: (target: PeopleTarget, comment: string) => Promise<void>;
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
  const [resources, setResources] = useState<PickedResource[]>([]);
  const [comment, setComment] = useState('');
  const [isGranting, setIsGranting] = useState(false);

  const submit = async () => {
    setIsGranting(true);
    try {
      // One after the other, and each leaves the selection when done: after a failure only the rest is still chosen.
      for (const id of groupIds) {
        await onGrant({ type: 'group', id: Number(id) }, comment);
        setGroupIds((current) => new Set([...current].filter((other) => other !== id)));
      }
      for (const { id } of resources) {
        await onGrant({ type: 'resource', id }, comment);
        setResources((current) => current.filter((other) => other.id !== id));
      }
      onClose();
    } catch {
      // The mutation showed a toast. The drawer stays open to try again.
    } finally {
      setIsGranting(false);
    }
  };

  return (
    <StandardDrawer isOpen onOpenChange={(isOpen) => !isOpen && !isGranting && onClose()}>
      <DrawerHeader>
        <DrawerHeading className="text-lg font-semibold">{t('drawer.title')}</DrawerHeading>
      </DrawerHeader>
      <DrawerBody className="flex flex-col gap-6">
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
      </DrawerBody>
      <DrawerFooter>
        <Button variant="ghost" onPress={onClose} isDisabled={isGranting}>
          {t('drawer.cancel')}
        </Button>
        <Button
          variant="primary"
          onPress={submit}
          isDisabled={groupIds.size + resources.length === 0}
          isPending={isGranting}
          data-cy="grant-introductions-submit"
        >
          {t('drawer.submit')}
        </Button>
      </DrawerFooter>
    </StandardDrawer>
  );
}
