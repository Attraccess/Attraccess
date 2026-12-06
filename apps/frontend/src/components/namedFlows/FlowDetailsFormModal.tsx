import { FormEvent, useEffect, useState } from 'react';
import {
  Form,
  Input,
  Label,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalHeading,
  TextArea,
  TextField,
} from '@heroui/react';
import { Button, StandardModal } from '@attraccess/plugins-frontend-ui';
import { FLOW_DESCRIPTION_MAX_LENGTH, FLOW_NAME_MAX_LENGTH, FlowDetails, NamedFlow } from './types';
import { useNamedFlowTranslations } from './useNamedFlowTranslations';

interface Props {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** The flow being edited; without one the modal creates a flow. */
  flow?: Pick<NamedFlow, 'id' | 'name' | 'description'>;
  createTitle: string;
  isPending: boolean;
  onSubmit: (details: FlowDetails) => void;
  /** Prefix of the `data-cy` attributes, e.g. `global-flows`. */
  dataCy: string;
}

/** Name and description of a flow, for creating it or editing an existing one. */
export function FlowDetailsFormModal(props: Readonly<Props>) {
  const { isOpen, onOpenChange, flow, createTitle, isPending, onSubmit, dataCy } = props;
  const { t } = useNamedFlowTranslations();
  const [name, setName] = useState(flow?.name ?? '');
  const [description, setDescription] = useState(flow?.description ?? '');

  // Every opening starts from the saved values (or empty), never from what a cancelled attempt left behind.
  useEffect(() => {
    if (isOpen) {
      setName(flow?.name ?? '');
      setDescription(flow?.description ?? '');
    }
  }, [isOpen, flow?.id, flow?.name, flow?.description]);

  const canSubmit = name.trim().length > 0;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || isPending) return;
    onSubmit({ name: name.trim(), description: description.trim() || null });
  };

  return (
    <StandardModal isOpen={isOpen} onOpenChange={onOpenChange} data-cy={`${dataCy}-details-modal`}>
      {({ close }) => (
        <Form onSubmit={submit} className="contents" data-cy={`${dataCy}-details-form`}>
          <ModalHeader>
            <ModalHeading>{flow ? t('editModalTitle') : createTitle}</ModalHeading>
          </ModalHeader>
          <ModalBody className="flex flex-col gap-4">
            <TextField value={name} onChange={setName} isRequired autoFocus fullWidth maxLength={FLOW_NAME_MAX_LENGTH}>
              <Label>{t('createName')}</Label>
              <Input data-cy={`${dataCy}-create-name`} />
            </TextField>
            <TextField value={description} onChange={setDescription} fullWidth maxLength={FLOW_DESCRIPTION_MAX_LENGTH}>
              <Label>{t('createDescription')}</Label>
              <TextArea rows={3} data-cy={`${dataCy}-create-description`} />
            </TextField>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onPress={close} isDisabled={isPending}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isDisabled={!canSubmit}
              isPending={isPending}
              data-cy={`${dataCy}-create-submit`}
            >
              {flow ? t('editSubmit') : t('createSubmit')}
            </Button>
          </ModalFooter>
        </Form>
      )}
    </StandardModal>
  );
}
