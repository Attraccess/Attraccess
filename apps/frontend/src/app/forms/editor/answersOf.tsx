import type { TFunction } from '@attraccess/plugins-frontend-ui';
import type { FormSubmissionListItemDto } from '@attraccess/react-query-client';
import { type Answer, answerText } from './answerText';

/** The answers of a submission as they were given, in field order, with the field labels of that moment. */
export function answersOf(submission: FormSubmissionListItemDto, t: TFunction) {
  return Object.entries(submission.data as Record<string, Answer>)
    .map(([fieldId, answer]) => ({
      fieldId,
      label: answer?.fieldDefinition?.name ?? `#${fieldId}`,
      position: answer?.fieldDefinition?.position ?? Number.MAX_SAFE_INTEGER,
      value: answerText(answer, t),
    }))
    .sort((a, b) => a.position - b.position);
}
