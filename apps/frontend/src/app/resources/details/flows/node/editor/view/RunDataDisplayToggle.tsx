import { ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import de from './de.json';
import en from './en.json';

export type RunDataDisplay = 'tree' | 'json';

interface Props {
  value: RunDataDisplay;
  onChange: (display: RunDataDisplay) => void;
}

/** Tree or JSON: how a step's input or output is shown. */
export function RunDataDisplayToggle({ value, onChange }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  return (
    <ToggleButtonGroup
      aria-label={t('nodeEditorView.display.label')}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const next = [...keys][0] as RunDataDisplay | undefined;
        if (next) onChange(next);
      }}
      size="sm"
    >
      <ToggleButton id="tree">{t('nodeEditorView.display.tree')}</ToggleButton>
      <ToggleButton id="json">{t('nodeEditorView.display.json')}</ToggleButton>
    </ToggleButtonGroup>
  );
}
