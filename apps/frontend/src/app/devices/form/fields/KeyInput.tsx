import type { DraftKeyed } from '../model/draft';
import { useFormTranslations } from '../useFormTranslations';
import { TextInput } from './TextInput';

interface KeyInputProps {
  path: string;
  item: DraftKeyed;
  onChange: (change: Pick<DraftKeyed, 'key' | 'hasOwnKey'>) => void;
  onBlur?: () => void;
}

/** The key comes from the name. Once flows may use it, it can only be looked at. */
export function KeyInput({ path, item, onChange, onBlur }: Readonly<KeyInputProps>) {
  const { t } = useFormTranslations();
  return (
    <TextInput
      path={path}
      label={t('key.label')}
      description={t(item.isSaved ? 'key.fixed' : 'key.hint')}
      value={item.key}
      isReadOnly={item.isSaved}
      onChange={(key) => onChange({ key, hasOwnKey: true })}
      onBlur={onBlur}
    />
  );
}
