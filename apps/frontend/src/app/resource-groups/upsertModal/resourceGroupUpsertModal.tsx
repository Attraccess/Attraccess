import {
  Form,
  TextField,
  Label,
  Input,
  FieldError,
  DrawerBody,
  DrawerFooter,
  DrawerHeader,
  DrawerHeading,
  useOverlayState,
} from '@heroui/react';
import { useCallback, useEffect, useState, useRef } from 'react';
import { Button, LabeledSwitch, StandardDrawer, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from './resourceGroupUpsertModal.en.json';
import de from './resourceGroupUpsertModal.de.json';
import {
  ResourceGroup,
  useResourceGroupsCreateOne,
  CreateResourceGroupDto,
  useResourceGroupsGetManyKey,
} from '@attraccess/react-query-client';
import { useQueryClient } from '@tanstack/react-query';
import { AxiosError } from 'axios';
import { useToastMessage } from '../../../components/toastProvider';
import { NO_RETRAINING_RULE, RetrainingRule, RetrainingRuleFields } from '../RetrainingRuleFields';

type FormData = CreateResourceGroupDto & RetrainingRule;

const EMPTY_FORM: FormData = { name: '', description: '', ...NO_RETRAINING_RULE, isHidden: false };

// Define a more specific type for the expected error structure from the API
export interface ApiValidationError {
  errors?: {
    [key: string]: string[];
  };
  message?: string; // General error message field
}

export interface Props {
  children: (onOpen: () => void) => React.ReactNode;
  onUpserted?: (resourceGroup: ResourceGroup) => void;
}

export function ResourceGroupUpsertModal(props: Readonly<Props>) {
  const { isOpen, open, setOpen, close: closeDisclosure } = useOverlayState();
  const { t } = useTranslations({
    en,
    de,
  });

  const nameInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState<FormData>(EMPTY_FORM);
  const [apiErrors, setApiErrors] = useState<{ [key: string]: string[] | undefined }>({});

  const { success, error: showErrorToast } = useToastMessage();
  const queryClient = useQueryClient();

  const handleSuccess = (createdGroup: ResourceGroup) => {
    success({
      title: t('successTitleCreate'),
      description: t('successDescriptionCreate', { name: createdGroup.name }),
    });

    queryClient.invalidateQueries({
      queryKey: [useResourceGroupsGetManyKey],
    });

    setApiErrors({});
    closeDisclosure();

    if (typeof props.onUpserted === 'function') {
      props.onUpserted(createdGroup);
    }
  };

  const handleError = (error: AxiosError<ApiValidationError>) => {
    console.error('Failed to create resource group:', error);
    const responseData = error.response?.data;
    const fieldErrors = responseData?.errors;

    if (fieldErrors && Object.keys(fieldErrors).length > 0) {
      setApiErrors(fieldErrors);
      showErrorToast({
        title: t('errorTitleCreate'),
        // Consider adding a specific translation for validation errors
        description: t('fieldValidationError') ?? 'Please check the form for errors.',
      });
    } else {
      setApiErrors({});
      showErrorToast({
        title: t('errorTitleCreate'),
        description: responseData?.message || t('errorDescriptionCreate'),
      });
    }
  };

  const createMutation = useResourceGroupsCreateOne(undefined, { onSuccess: handleSuccess, onError: handleError });

  useEffect(() => {
    if (isOpen) {
      setFormData(EMPTY_FORM);
      setApiErrors({}); // Clear errors when modal opens
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      nameInputRef.current?.focus();
    }
  }, [isOpen]);

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setApiErrors({});

      createMutation.mutate({ body: formData });
    },
    [formData, createMutation],
  );

  const getFieldError = (fieldName: keyof FormData) => {
    return apiErrors[fieldName]?.[0];
  };

  return (
    <>
      {props.children(open)}
      <StandardDrawer isOpen={isOpen} onOpenChange={setOpen}>
        <Form onSubmit={handleSubmit} data-cy="resource-group-upsert-modal" className="contents">
          <DrawerHeader>
            <DrawerHeading className="text-lg font-semibold">{t('modalTitleCreate')}</DrawerHeading>
          </DrawerHeader>

          <DrawerBody className="w-full space-y-4">
            <TextField
              isRequired
              isInvalid={!!getFieldError('name')}
              value={formData.name}
              onChange={(v) => {
                setFormData({ ...formData, name: v });
                setApiErrors((prev) => ({ ...prev, name: undefined }));
              }}
              data-cy="resource-group-name-input"
            >
              <Label>{t('nameLabel')}</Label>
              <Input ref={nameInputRef} />
              {getFieldError('name') && <FieldError>{getFieldError('name')}</FieldError>}
            </TextField>
            <TextField
              isInvalid={!!getFieldError('description')}
              value={formData.description}
              onChange={(v) => {
                setFormData({ ...formData, description: v });
                setApiErrors((prev) => ({ ...prev, description: undefined }));
              }}
              data-cy="resource-group-description-input"
            >
              <Label>{t('descriptionLabel')}</Label>
              <Input />
              {getFieldError('description') && <FieldError>{getFieldError('description')}</FieldError>}
            </TextField>

            <div className="flex flex-col gap-3">
              <h3 className="text-small font-semibold">{t('retraining.sectionTitle')}</h3>
              <RetrainingRuleFields value={formData} onChange={(rule) => setFormData({ ...formData, ...rule })} />
            </div>

            <div className="flex flex-col gap-3">
              <h3 className="text-small font-semibold">{t('visibility.sectionTitle')}</h3>
              <span className="text-tiny text-default-400">{t('visibility.description')}</span>

              <LabeledSwitch
                isSelected={formData.isHidden ?? false}
                onChange={(value) => setFormData({ ...formData, isHidden: value })}
                data-cy="resource-group-is-hidden-switch"
              >
                <span className="text-small">{t('visibility.hidden.label')}</span>
              </LabeledSwitch>
            </div>
          </DrawerBody>

          <DrawerFooter>
            <Button variant="secondary" onPress={closeDisclosure} data-cy="resource-group-upsert-modal-cancel-button">
              {t('cancelButton')}
            </Button>
            <Button
              variant="primary"
              type="submit"
              isPending={createMutation.isPending}
              data-cy="resource-group-upsert-modal-submit-button"
            >
              {t('createButton')}
            </Button>
          </DrawerFooter>
        </Form>
      </StandardDrawer>
    </>
  );
}
