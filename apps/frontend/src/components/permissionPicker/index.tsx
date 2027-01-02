import type { Key } from '@heroui/react';
import { PermissionPickerAutocomplete } from './PermissionPickerAutocomplete';
import { PermissionPickerDrawerField } from './PermissionPickerDrawerField';
import type { PermissionPickerProps } from './permissionPickerTypes';
import { useShownPermissions } from './useShownPermissions';

export type { PermissionPickerProps } from './permissionPickerTypes';

export function PermissionPicker(props: Readonly<PermissionPickerProps>) {
  const isShown = useShownPermissions();
  // A hidden permission is neither offered nor listed, and a selected one stays selected through every change.
  const hidden = [...props.selectedKeys].filter((key) => !isShown(key));
  const visible: PermissionPickerProps = {
    ...props,
    permissions: props.permissions.filter((permission) => isShown(permission.key)),
    selectedKeys: new Set([...props.selectedKeys].filter(isShown)),
    onChange: (keys: Iterable<Key>) => props.onChange([...keys, ...hidden]),
  };

  return props.presentation === 'drawer' ? (
    <PermissionPickerDrawerField {...visible} />
  ) : (
    <PermissionPickerAutocomplete {...visible} />
  );
}
