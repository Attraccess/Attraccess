import type { ReactNode } from 'react';
import { ToggleButton, Tooltip } from '@heroui/react';
import { Button } from '@attraccess/plugins-frontend-ui';

/** A tool over the plate: its picture, with its name as a tooltip and for screen readers. */
export function ToolButton({
  label,
  icon,
  shortcut,
  isActive,
  isDisabled,
  isPending,
  onPress,
  dataCy,
}: {
  label: string;
  icon: ReactNode;
  shortcut?: string;
  /** For a tool that stays on until it is pressed again. */
  isActive?: boolean;
  isDisabled?: boolean;
  isPending?: boolean;
  onPress: () => void;
  dataCy?: string;
}) {
  return (
    <Tooltip delay={300}>
      {isActive === undefined ? (
        <Button
          isIconOnly
          variant="ghost"
          aria-label={label}
          isDisabled={isDisabled}
          isPending={isPending}
          onPress={onPress}
          data-cy={dataCy}
        >
          {icon}
        </Button>
      ) : (
        <ToggleButton
          isIconOnly
          variant="ghost"
          aria-label={label}
          isSelected={isActive}
          isDisabled={isDisabled}
          onChange={onPress}
          data-cy={dataCy}
        >
          {icon}
        </ToggleButton>
      )}
      <Tooltip.Content placement="right">
        {label}
        {shortcut && <kbd className="pr:ml-2 pr:text-xs pr:text-muted">{shortcut}</kbd>}
      </Tooltip.Content>
    </Tooltip>
  );
}
