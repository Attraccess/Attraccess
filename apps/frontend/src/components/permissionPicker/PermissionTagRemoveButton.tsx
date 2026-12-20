import { Tag } from '@heroui/react';
import { useId } from 'react';

/**
 * Remove button for one permission tag. React Aria labels a tag's remove button by itself plus the
 * tag ("Remove" + "<name>"); our label already names the permission, so it labels itself only.
 */
export function PermissionTagRemoveButton({ label }: Readonly<{ label: string }>) {
  const id = useId();
  return <Tag.RemoveButton id={id} aria-labelledby={id} aria-label={label} />;
}
