// What the editor has to say about the file on this printer, above the main action and so always in sight.
import type { ReactNode } from 'react';
import { Button } from '@attraccess/plugins-frontend-ui';
import type { OutdatedReason, SlicerContext } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { ChangedElsewhere } from './ChangedElsewhere';
import { ModelButton } from './ModelButton';
import { Note } from './Note';

export function EditorNotes({
  context,
  isStale,
  isUnsavable,
  onReload,
  saveError,
  onSaveAgain,
  problems,
  onRetry,
  onAdd,
  isNewHere,
  outdated,
  ignored,
  withheld,
  letGo,
  isColorLost,
  areColorsMerged,
  areColorsDropped,
  other,
  owner,
  before,
  children,
}: {
  context: SlicerContext;
  /** The file was changed elsewhere, or what is shown cannot be saved. */
  isStale: boolean;
  isUnsavable: boolean;
  onReload: () => Promise<unknown>;
  /** Why the last change is not saved. */
  saveError: string | null;
  onSaveAgain: () => void;
  /** What keeps the plate from being sliced. */
  problems: string[];
  /** Loads again what could not be loaded; null when everything could. */
  onRetry: (() => void) | null;
  /** Adds a model to the plate; null unless it is empty. */
  onAdd: ((file: File) => Promise<unknown>) | null;
  /** The file never stood on this printer. */
  isNewHere: boolean;
  /** Why the last slice for this printer no longer fits; null while it does. */
  outdated: OutdatedReason | null;
  /** Settings of the file this printer cannot use. */
  ignored: string[];
  /** Settings of the file the person may not use on this printer. */
  withheld: string[];
  /** Profiles that did not go with the nozzle chosen last. */
  letGo: string[];
  /** A coloured model prints in one colour. */
  isColorLost: boolean;
  /** Different colours of the file print in the same one. */
  areColorsMerged: boolean;
  /** Colours of a file could not be taken over. */
  areColorsDropped: boolean;
  /** The material of the finished slice and the one that is loaded instead. */
  other: { sliced: string; loaded: string } | null;
  /** Whose file it is, for a manager who looks at another person's. */
  owner: string | null;
  /** More notes, above and below these. */
  before?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = usePrinterTranslations();
  const { printerName: name } = context;
  const names = (keys: string[]) =>
    keys.map((key) => t(key === 'process' ? 'slicer.choices.process' : `slicer.option.${key}`)).join(', ');
  return (
    <div className="pr:flex pr:flex-col pr:gap-2 pr:empty:hidden">
      {before}
      {isStale && <ChangedElsewhere isUnsavable={isUnsavable} onReload={onReload} />}
      {!context.available && <Note status="warning">{t('slicer.unavailable')}</Note>}
      {context.profileMissing && <Note status="warning">{t('slicer.profileMissing')}</Note>}
      {problems.map((problem) => (
        <Note key={problem} role="alert" status="danger">
          {problem}
        </Note>
      ))}
      {onRetry && (
        <Button size="sm" variant="secondary" onPress={onRetry} className="pr:self-start">
          {t('slicer.setup.retry')}
        </Button>
      )}
      {onAdd && (
        <Note status="info">
          {t('slicer.prepare.empty')}
          <ModelButton label={t('slicer.prepare.add')} onFile={onAdd} />
        </Note>
      )}
      {saveError && !isUnsavable && (
        <Note role="alert" status="danger">
          <strong className="pr:font-medium">{t('slicer.prepare.notSaved')}</strong>
          {saveError}
          <Button size="sm" variant="secondary" onPress={onSaveAgain}>
            {t('slicer.prepare.saveAgain')}
          </Button>
        </Note>
      )}
      {outdated && (
        <Note status="warning">
          {t(outdated === 'printer' ? 'slicer.printer.settingsChanged' : 'slicer.printer.sliceAgain', { name })}
        </Note>
      )}
      {letGo.length > 0 && (
        <Note status="warning" role="status">
          {t('slicer.printer.letGo', { names: letGo.join(', ') })}
        </Note>
      )}
      {ignored.length > 0 && <Note status="warning">{t('slicer.printer.ignored', { names: names(ignored) })}</Note>}
      {withheld.length > 0 && <Note status="warning">{t('slicer.printer.withheld', { names: names(withheld) })}</Note>}
      {isColorLost && (
        <Note status="warning">
          {t(context.noMaterials ? 'slicer.colors.noMaterials' : 'slicer.colors.oneMaterial')}
        </Note>
      )}
      {areColorsMerged && <Note status="warning">{t('slicer.colors.merged')}</Note>}
      {areColorsDropped && <Note status="warning">{t('slicer.colors.dropped')}</Note>}
      {other && <Note status="warning">{t('slicer.check.otherMaterial', other)}</Note>}
      {owner && <Note status="info">{t('slicer.fileOf', { name: owner })}</Note>}
      {isNewHere && <Note status="info">{t('slicer.printer.newHere')}</Note>}
      {children}
    </div>
  );
}
