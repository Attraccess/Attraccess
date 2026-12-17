import { AlertStatusIcon, Button } from '@attraccess/plugins-frontend-ui';
import { Alert, Form, Input, Label, TextField } from '@heroui/react';
import { useState } from 'react';
import { useClaimControllerMutation } from '../api/queries';
import { useWagoTranslations } from '../i18n';

interface ClaimControllerFormProps {
  controllerId: number;
  onClaimed: (controllerId: number) => void;
  onCancel: () => void;
}

/** Verifies physical access to a controller that reported itself, and enrolls it. */
export function ClaimControllerForm({ controllerId, onClaimed, onCancel }: ClaimControllerFormProps) {
  const { t } = useWagoTranslations();
  const claimMutation = useClaimControllerMutation();
  const [name, setName] = useState('');
  const [verifier, setVerifier] = useState('');

  function cancel() {
    claimMutation.reset();
    onCancel();
  }

  function submitClaim() {
    claimMutation.mutate(
      { id: controllerId, input: { name, verifier } },
      {
        onSuccess: () => {
          claimMutation.reset();
          onClaimed(controllerId);
        },
      },
    );
  }

  return (
    <Form
      className="wg:flex wg:flex-col wg:gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submitClaim();
      }}
    >
      <h2 className="wg:text-lg wg:font-semibold">{t('claim.title')}</h2>
      <p className="wg:text-sm wg:text-muted">{t('claim.description')}</p>
      <TextField isRequired name="name">
        <Label>{t('claim.name')}</Label>
        <Input value={name} onChange={(event) => setName(event.target.value)} />
      </TextField>
      <TextField isRequired name="verifier">
        <Label>{t('claim.verifier')}</Label>
        <Input value={verifier} onChange={(event) => setVerifier(event.target.value)} />
      </TextField>
      {claimMutation.isError && (
        <Alert status="danger">
          <AlertStatusIcon status="danger" />
          <Alert.Content>
            <Alert.Description>
              {claimMutation.error instanceof Error ? claimMutation.error.message : t('common.retry')}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
      <div className="wg:flex wg:gap-2">
        <Button variant="secondary" onPress={cancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" isPending={claimMutation.isPending}>
          {t('claim.submit')}
        </Button>
      </div>
    </Form>
  );
}
