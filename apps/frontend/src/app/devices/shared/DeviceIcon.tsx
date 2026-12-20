import { BoxIcon } from 'lucide-react';

/** Every device has the same icon: there is no type of a device. */
export function DeviceIcon({ className = 'size-4' }: Readonly<{ className?: string }>) {
  return <BoxIcon aria-hidden="true" className={`shrink-0 ${className}`} />;
}
