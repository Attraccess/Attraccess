// What a printer offers of one kind, as cards, and which of it is the usual one.
import { SelectableCardList } from '@attraccess/plugins-frontend-ui';
import { ChoiceSelect } from '../../shared/ChoiceSelect';
import { withUsual } from './setupDraft';

export function OfferPicker<T extends string>({
  label,
  usualLabel,
  items,
  offered,
  usual,
  onChange,
  dataCy,
}: {
  label: string;
  usualLabel: string;
  items: { value: T; label: string }[];
  offered: T[];
  usual: T | null;
  onChange: (offered: T[], usual: T | null) => void;
  dataCy: string;
}) {
  return (
    <>
      <div className="pr:flex pr:flex-col pr:gap-1" data-cy={dataCy}>
        <span className="pr:text-sm pr:font-medium">{label}</span>
        <SelectableCardList
          aria-label={label}
          selectionMode="multiple"
          items={items}
          getItemId={({ value }) => value}
          getItemTextValue={(item) => item.label}
          renderItem={(item) => <span className="pr:break-words pr:text-sm">{item.label}</span>}
          selectedIds={new Set(offered)}
          // Escape would drop the whole choice.
          escapeKeyBehavior="none"
          onSelectionChange={(next) => {
            const kept = items.flatMap(({ value }) => (next.has(value) ? [value] : []));
            const { usual: nextUsual } = withUsual<T | null>(kept, usual);
            onChange(kept, nextUsual);
          }}
        />
      </div>
      {offered.length > 1 && (
        <ChoiceSelect
          label={usualLabel}
          value={usual ?? ''}
          options={items.filter(({ value }) => offered.includes(value))}
          onChange={(value) => onChange(offered, value as T)}
          dataCy={`${dataCy}-usual`}
        />
      )}
    </>
  );
}
