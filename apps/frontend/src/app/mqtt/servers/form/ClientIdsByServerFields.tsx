import { Button } from '@attraccess/plugins-frontend-ui';
import type { MqttServerClientId } from '@attraccess/react-query-client';
import { FieldError, Input, Label, TextField } from '@heroui/react';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useRef, useState } from 'react';
import { clientIdEntryProblems } from './clientIdForm';
import { useEditorTranslations } from './useEditorTranslations';

const FIELDS = ['serverName', 'clientId'] as const;

interface ClientIdsByServerFieldsProps {
  entries: MqttServerClientId[];
  onChange: (entries: MqttServerClientId[]) => void;
  runningServers: string[];
  showErrors: boolean;
  dataCyPrefix: string;
}

/** The list of server names and their client IDs; offers the running servers that have no entry yet. */
export function ClientIdsByServerFields({
  entries,
  onChange,
  runningServers,
  showErrors,
  dataCyPrefix,
}: Readonly<ClientIdsByServerFieldsProps>) {
  const { t } = useEditorTranslations();
  const problems = clientIdEntryProblems(entries);
  const missing = runningServers.filter((name) => !entries.some((entry) => entry.serverName.trim() === name));
  // The button that added or removed a row may be gone with it, and the focus with it.
  const addButton = useRef<HTMLButtonElement>(null);
  const [addedField, setAddedField] = useState<(typeof FIELDS)[number]>();
  const add = (serverName: string) => {
    setAddedField(serverName ? 'clientId' : 'serverName');
    onChange([...entries, { serverName, clientId: '' }]);
  };
  const remove = (index: number) => {
    onChange(entries.filter((_, at) => at !== index));
    addButton.current?.focus();
  };

  return (
    <div className="flex flex-col gap-3 w-full" data-cy={`${dataCyPrefix}-client-ids-by-server`}>
      {entries.map((entry, index) => (
        // The rows have no ID of their own and only change here, so the position identifies them.
        <div
          key={index}
          className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 items-start"
        >
          {FIELDS.map((field) => {
            const problem = problems[index][field];
            return (
              <TextField
                key={field}
                value={entry[field]}
                onChange={(value) =>
                  onChange(entries.map((other, at) => (at === index ? { ...other, [field]: value } : other)))
                }
                isInvalid={problem === 'duplicate' || (showErrors && problem === 'required')}
                isRequired
                autoFocus={field === addedField}
                maxLength={255}
                className="col-start-1 md:col-start-auto"
              >
                <Label>{t(`clientId.entry.${field}`)}</Label>
                <Input data-cy={`${dataCyPrefix}-client-ids-${index}-${field}`} />
                <FieldError>{problem && t(`clientId.entry.${problem}.${field}`)}</FieldError>
              </TextField>
            );
          })}
          <Button
            isIconOnly
            variant="ghost"
            aria-label={t('clientId.entry.remove', { name: entry.serverName.trim() || t('clientId.entry.unnamed') })}
            onPress={() => remove(index)}
            className="row-start-1 col-start-2 md:col-start-3 mt-7"
            data-cy={`${dataCyPrefix}-client-ids-${index}-remove`}
          >
            <Trash2Icon size={16} />
          </Button>
        </div>
      ))}

      {missing.length > 0 && <p className="text-sm text-muted">{t('clientId.entry.missing')}</p>}
      <div className="flex flex-wrap gap-2">
        {missing.map((name) => (
          <Button
            key={name}
            size="sm"
            variant="secondary"
            onPress={() => add(name)}
            data-cy={`${dataCyPrefix}-client-ids-add-${name}`}
          >
            <PlusIcon size={16} />
            {name}
          </Button>
        ))}
        <Button
          ref={addButton}
          size="sm"
          variant="secondary"
          onPress={() => add('')}
          data-cy={`${dataCyPrefix}-client-ids-add`}
        >
          <PlusIcon size={16} />
          {t('clientId.entry.add')}
        </Button>
      </div>
    </div>
  );
}
