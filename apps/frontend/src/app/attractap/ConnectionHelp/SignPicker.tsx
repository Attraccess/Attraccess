import { SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import type { ReaderFinding } from './findings';
import { SIGNS, type ReaderKind } from './helpCauses';
import { useConnectionHelpTranslations } from './useConnectionHelpTranslations';

const KINDS = Object.keys(SIGNS) as ReaderKind[];

interface SignPickerProps {
  selectedSign: string | null;
  onFinding: (finding: ReaderFinding | null) => void;
}

/** Without a cable: the person says what the device is and what it shows. */
export function SignPicker({ selectedSign, onFinding }: Readonly<SignPickerProps>) {
  const { t } = useConnectionHelpTranslations();
  const [kind, setKind] = useState<ReaderKind | null>(
    () => KINDS.find((candidate) => SIGNS[candidate].some(({ id }) => id === selectedSign)) ?? null,
  );
  return (
    <div className="flex flex-col gap-4">
      <h3 className="font-medium">{t('signs.kind')}</h3>
      <SelectableCardList
        aria-label={t('signs.kind')}
        selectionMode="single"
        items={KINDS}
        selectedId={kind}
        getItemId={(item) => item}
        getItemTextValue={(item) => t(`signs.kinds.${item}.title`)}
        getItemDataCy={(item) => `connection-help-kind-${item}`}
        onSelectionChange={(id) => {
          setKind(id as ReaderKind | null);
          onFinding(null);
        }}
        renderItem={(item) => (
          <>
            <span className="font-medium">{t(`signs.kinds.${item}.title`)}</span>
            <span className="text-sm text-muted">{t(`signs.kinds.${item}.text`)}</span>
          </>
        )}
      />
      {kind && (
        <>
          <h3 className="font-medium">{t('signs.what')}</h3>
          <SelectableCardList
            aria-label={t('signs.what')}
            selectionMode="single"
            items={[...SIGNS[kind]]}
            selectedId={selectedSign}
            getItemId={({ id }) => id}
            getItemTextValue={({ id }) => t(`signs.items.${id}`)}
            getItemDataCy={({ id }) => `connection-help-sign-${id}`}
            onSelectionChange={(id) => {
              const sign = SIGNS[kind].find((candidate) => candidate.id === id);
              onFinding(sign ? { source: 'manual', sign: sign.id, causes: sign.causes } : null);
            }}
            renderItem={({ id }) => <span>{t(`signs.items.${id}`)}</span>}
          />
        </>
      )}
    </div>
  );
}
