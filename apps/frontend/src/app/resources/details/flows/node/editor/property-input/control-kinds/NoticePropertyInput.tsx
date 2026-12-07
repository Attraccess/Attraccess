import { Alert } from '@heroui/react';
import type { PropertyViewProps } from '../ScalarPropertyInputs';

/** `controlKind: 'notice'`: the property's title and description as a notice; it never holds a value. */
export function NoticePropertyInput<TValue>(props: PropertyViewProps<TValue>) {
  const { schema, label, description } = props;
  return (
    <Alert status={schema.noticeStatus === 'warning' ? 'warning' : 'accent'}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{label}</Alert.Title>
        {description && <Alert.Description className="whitespace-pre-wrap">{description}</Alert.Description>}
      </Alert.Content>
    </Alert>
  );
}
