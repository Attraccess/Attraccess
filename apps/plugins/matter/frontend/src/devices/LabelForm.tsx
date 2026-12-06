import { Button } from '@attraccess/plugins-frontend-ui';
import { Form } from '@heroui/react';
import { useState, type FormEvent } from 'react';
import { useMatterTranslations } from '../i18n';
import { useMatterErrorText } from '../useMatterErrorText';
import { writeLabel } from './api';
import { LabelField } from './LabelField';
import { labelTooLong } from './labelLimits';

/**
 * Renames a device (endpoint 0) or a part on the device itself (NodeLabel), where it can be written. An empty name
 * clears it. `current` is the NodeLabel itself; `placeholder` is a name the part shows from elsewhere (a Fixed or User
 * Label), which is not written back. Render it only with `matter.devices.manage`.
 */
export function LabelForm({
  nodeId,
  endpointId,
  current,
  placeholder,
  title,
  help,
  idPrefix,
  onSaved,
}: Readonly<{
  nodeId: string;
  endpointId: number;
  current: string | null;
  placeholder?: string;
  title: string;
  help: string;
  idPrefix: string;
  onSaved: () => Promise<unknown>;
}>) {
  const { t } = useMatterTranslations();
  const errorText = useMatterErrorText();
  const stored = current ?? '';
  const [draft, setDraft] = useState(stored);
  const [seen, setSeen] = useState(stored);
  // The name changed on the device (another controller, or this form's own save). An untouched form follows it; one
  // with edits keeps them, so nothing the user typed is lost.
  if (seen !== stored) {
    setSeen(stored);
    if (draft.trim() === seen) setDraft(stored);
  }
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const next = draft.trim();
  const canSave = next !== stored && !labelTooLong(next) && !busy;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) return;
    setBusy(true);
    setFailure(null);
    try {
      await writeLabel(nodeId, endpointId, next);
      // The field shows what was written (without the surrounding spaces that were typed).
      setDraft(next);
      await onSaved();
    } catch (error) {
      setFailure(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Form onSubmit={submit} className="mt:flex mt:flex-col mt:gap-3" data-cy={`${idPrefix}-label-form`}>
      <LabelField
        label={title}
        value={draft}
        onChange={setDraft}
        help={help}
        placeholder={placeholder}
        dataCy={`${idPrefix}-label`}
      />
      {failure !== null && (
        <p className="mt:text-sm mt:text-danger" role="alert" data-cy={`${idPrefix}-label-error-message`}>
          {errorText(failure, (code) => `devices.label.error.${code}`)}
        </p>
      )}
      <div>
        <Button type="submit" size="sm" isDisabled={!canSave} isPending={busy} data-cy={`${idPrefix}-label-save`}>
          {t('devices.label.save')}
        </Button>
      </div>
    </Form>
  );
}
