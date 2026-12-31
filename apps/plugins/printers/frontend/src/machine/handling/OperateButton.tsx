import type { ReactNode } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { PrinterOperation } from '../../api';
import type { Operate } from './useOperate';

/** A button that sends commands and waits for the answer. `name` tells the buttons of a dialog apart. */
export function OperateButton({
  operate,
  name,
  operations,
  children,
  variant = 'secondary',
  isDisabled,
  fullWidth,
  onDone,
  'aria-label': ariaLabel,
}: {
  operate: Operate;
  name: string;
  operations: PrinterOperation[];
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'tertiary';
  isDisabled?: boolean;
  fullWidth?: boolean;
  onDone?: () => void;
  'aria-label'?: string;
}) {
  return (
    <Button
      variant={variant}
      fullWidth={fullWidth}
      isPending={operate.busy === name}
      isDisabled={isDisabled}
      aria-label={ariaLabel}
      onPress={() => void operate.run(name, ...operations).then((done) => done && onDone?.())}
      data-cy={`printers-operate-${name}`}
    >
      {children}
    </Button>
  );
}
