import type { ReactNode } from 'react';
import type { TFunction } from '@attraccess/plugins-frontend-ui';
import { FormFieldType } from '@attraccess/react-query-client';
import { FormImageAnswer } from '../images/FormImageAnswer';

export type Answer = { value?: unknown; fieldDefinition?: { name?: string; position?: number; type?: FormFieldType } };

/** One stored answer as text, or as thumbnails for photos; a yes/no answer reads as in the usage history. */
export function answerText(answer: Answer | undefined, t: TFunction): ReactNode {
  if (answer?.value === undefined || answer?.value === null) return '';
  if (answer.fieldDefinition?.type === FormFieldType.IMAGE)
    return <FormImageAnswer value={answer.value} fieldName={answer.fieldDefinition.name} />;
  if (answer.fieldDefinition?.type === FormFieldType.BOOLEAN) {
    return String(answer.value) === 'true' ? t('submissions.yes') : t('submissions.no');
  }
  return String(answer.value);
}
