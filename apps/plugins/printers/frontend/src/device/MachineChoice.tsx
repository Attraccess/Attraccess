// The machine a printer belongs to, or none. Any machine can be searched for, not only the first ones.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Description, ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, ResourceSelector, StandardModal } from '@attraccess/plugins-frontend-ui';
import { fetchResource } from '../api';
import { usePrinterTranslations } from '../i18n';

export function MachineChoice({
  resourceId,
  onChange,
  isDisabled,
}: {
  resourceId: number | null;
  onChange: (resourceId: number | null) => void;
  isDisabled?: boolean;
}) {
  const { t } = usePrinterTranslations();
  const [isOpen, setIsOpen] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const machine = useQuery({
    queryKey: ['printers', 'resource', resourceId],
    queryFn: () => fetchResource(resourceId ?? 0),
    enabled: resourceId !== null,
  });
  // The name stays away while it loads and where the person may not see the machine.
  const name = resourceId === null ? t('settings.noMachine') : (machine.data?.name ?? `#${resourceId}`);

  return (
    <div className="pr:flex pr:flex-col pr:gap-2" data-cy="printers-machine">
      <div className="pr:flex pr:flex-col">
        <span className="pr:text-sm">{t('settings.machine')}</span>
        <span className="pr:break-words pr:font-medium">{name}</span>
        <Description>{t('settings.machineHelp')}</Description>
      </div>
      <div className="pr:flex pr:flex-wrap pr:gap-2">
        <Button
          variant="secondary"
          size="sm"
          isDisabled={isDisabled}
          onPress={() => {
            setPicked(resourceId);
            setIsOpen(true);
          }}
          data-cy="printers-machine-choose"
        >
          {t('settings.chooseMachine')}
        </Button>
        {resourceId !== null && (
          <Button
            variant="tertiary"
            size="sm"
            isDisabled={isDisabled}
            onPress={() => onChange(null)}
            data-cy="printers-machine-none"
          >
            {t('settings.noMachine')}
          </Button>
        )}
      </div>
      <StandardModal isOpen={isOpen} onOpenChange={setIsOpen} size="md" data-cy="printers-machine-dialog">
        <ModalHeader>
          <ModalHeading>{t('settings.chooseMachine')}</ModalHeading>
        </ModalHeader>
        <ModalBody className="pr:p-1">
          <ResourceSelector
            multiple={false}
            selection={picked === null ? [] : [picked]}
            onSelectionChange={([next]) => setPicked(next ?? null)}
          />
        </ModalBody>
        <ModalFooter className="pr:flex-wrap">
          <Button variant="tertiary" onPress={() => setIsOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isDisabled={picked === null || picked === resourceId}
            onPress={() => {
              setIsOpen(false);
              onChange(picked);
            }}
            data-cy="printers-machine-assign"
          >
            {t('settings.assign')}
          </Button>
        </ModalFooter>
      </StandardModal>
    </div>
  );
}
