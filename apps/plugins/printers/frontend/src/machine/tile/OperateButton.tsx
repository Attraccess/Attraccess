import type { ReactNode } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { PrinterOperation } from '../../api';
import type { Operate } from './useOperate';

/** A button that sends commands and waits for the answer. `name` tells the buttons apart. */
export function OperateButton({
  operate,
  name,
  operations,
  children,
  variant = 'secondary',
  isDisabled,
  fullWidth,
  className,
  isNext,
  onStart,
  onDone,
  'aria-label': ariaLabel,
  'aria-pressed': ariaPressed,
}: {
  operate: Operate;
  name: string;
  operations: PrinterOperation[];
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'tertiary';
  isDisabled?: boolean;
  fullWidth?: boolean;
  className?: string;
  /** Waits for what is being sent instead of doing nothing meanwhile. */
  isNext?: boolean;
  onStart?: () => void;
  onDone?: () => void;
  'aria-label'?: string;
  'aria-pressed'?: boolean;
}) {
  return (
    <Button
      variant={variant}
      fullWidth={fullWidth}
      className={className}
      isPending={operate.busy === name}
      isDisabled={isDisabled}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      onPress={() => {
        onStart?.();
        void (isNext ? operate.runNext : operate.run)(name, ...operations).then((done) => done && onDone?.());
      }}
      data-cy={`printers-operate-${name}`}
    >
      {children}
    </Button>
  );
}
