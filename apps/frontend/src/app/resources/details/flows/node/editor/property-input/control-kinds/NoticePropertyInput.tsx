import { Alert } from '@heroui/react';
import { useId } from 'react';
import type { PropertyViewProps } from '../ScalarPropertyInputs';

/**
 * `controlKind: 'notice'`: the property's title and description as a notice; it never holds a value. A static note
 * named by its title, not a live `alert`: it is part of the form, not news.
 */
export function NoticePropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema, label, description } = props;
  const titleId = useId();
  return (
    <Alert status={schema.noticeStatus === 'warning' ? 'warning' : 'accent'} role="note" aria-labelledby={titleId}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title id={titleId}>{label}</Alert.Title>
        {description && <Alert.Description className="whitespace-pre-wrap">{description}</Alert.Description>}
      </Alert.Content>
    </Alert>
  );
}
