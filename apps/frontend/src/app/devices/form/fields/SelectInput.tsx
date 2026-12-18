import { Select } from '../../../../components/select';
import { useDeviceForm } from '../DeviceFormContext';

interface SelectInputProps<Key extends string> {
  path: string;
  label: string;
  value: Key | undefined;
  items: { key: Key; label: string }[];
  onChange: (value: Key) => void;
  description?: string;
}

export function SelectInput<Key extends string>(props: Readonly<SelectInputProps<Key>>) {
  const { path, onChange, ...select } = props;
  const { issueAt, clearIssue } = useDeviceForm();
  const issue = issueAt(path);
  return (
    <Select
      variant="secondary"
      {...select}
      className="w-full min-w-0"
      isInvalid={issue !== undefined}
      errorMessage={issue}
      onChange={(key) => {
        clearIssue(path);
        onChange(key as Key);
      }}
      data-cy={`device-field-${path}`}
    />
  );
}
