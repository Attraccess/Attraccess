import { useMemo } from 'react';
import { Alert, AlertContent, AlertDescription } from '@heroui/react';
import type { ResourceFlowResponseDto } from '@attraccess/react-query-client';
import { AlertStatusIcon, useTranslationState, useTranslations } from '@attraccess/plugins-frontend-ui';
import { useFlowNodeSchemasQuery, type FlowOwner } from '../flowOwner';
import nodesDe from '../node/de.json';
import nodesEn from '../node/en.json';
import { validationMessages } from '../node/validationMessages';
import de from './de.json';
import en from './en.json';

interface Props {
  owner: FlowOwner;
  canvas: ResourceFlowResponseDto;
}

/** What the node checks found in the saved flow (a deleted device, say), once per node type, in the user's language. */
export function SimpleFlowValidationAlert({ owner, canvas }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const { t: tNode, tExists: tNodeExists } = useTranslations({ de: nodesDe, en: nodesEn });
  const language = useTranslationState((state) => state.language);
  const { data: schemas } = useFlowNodeSchemasQuery(owner);

  const lines = useMemo(() => {
    const found = new Set<string>();
    for (const node of canvas.nodes) {
      const errors = (canvas.validationErrors ?? []).filter((error) => error.nodeId === node.id);
      if (errors.length === 0) continue;
      const schema = schemas?.find((candidate) => candidate.type === node.type);
      const titleKey = `nodes.${node.type}.title`;
      const title = tNodeExists(titleKey) ? tNode(titleKey) : (schema?.label ?? node.type);
      const messages = schema
        ? validationMessages(errors, { schema, t: tNode, language, tExists: tNodeExists })
        : errors.map((error) => (language === 'de' && error.translations?.de) || error.message);
      for (const message of messages) found.add(`${title}: ${message}`);
    }
    return [...found];
  }, [canvas, schemas, tNode, tNodeExists, language]);

  if (lines.length === 0) return null;
  return (
    <Alert status="warning" data-cy="simple-flow-validation">
      <AlertStatusIcon status="warning" />
      <AlertContent>
        <AlertDescription>
          <p>{t('validation')}</p>
          <ul className="list-disc pl-5">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
}
