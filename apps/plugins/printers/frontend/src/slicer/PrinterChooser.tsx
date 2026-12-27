// The printers a file can be sliced for, with where it stands on each. Used by the slicer page's file view and editor.
import { useQuery } from '@tanstack/react-query';
import { ModalBody, ModalCloseTrigger, ModalHeader, ModalHeading, Spinner } from '@heroui/react';
import { SelectableCardList, StandardModal, StatusAlert } from '@attraccess/plugins-frontend-ui';
import { rectOf } from '../../../shared/slicer/geometry';
import type { BuildVolume, PlateObject } from '../../../shared/slicer/types';
import { usePrinterTranslations } from '../i18n';
import { errorText } from '../shared/errorText';
import { standingsKey } from './projectCache';
import { placedSize, type DisplayMesh } from './scene/meshData';
import { fetchStandings } from './slicerApi';
import { Standing } from './StandingChips';
import { useMeshes } from './useMeshes';

type Shaped = Pick<PlateObject, 'meshId' | 'rotation' | 'scale'>;

/** Bed and height in cm, e.g. "18 × 18 × 18 cm". */
function sizeOf(volume: BuildVolume, language: string): string {
  const bed = rectOf(volume.bed);
  const sides = [bed.maxX - bed.minX, bed.maxY - bed.minY, volume.height];
  return `${sides.map((side) => Math.round(side / 10).toLocaleString(language)).join(' × ')} cm`;
}

/** One object alone does not fit the printer. */
function isTooLarge(volume: BuildVolume, objects: Shaped[], meshes: ReadonlyMap<string, DisplayMesh>): boolean {
  const bed = rectOf(volume.bed);
  return objects.some((object) => {
    const mesh = meshes.get(object.meshId);
    if (!mesh) return false;
    const [width, depth, height] = placedSize(mesh, object);
    return width > bed.maxX - bed.minX || depth > bed.maxY - bed.minY || height > volume.height;
  });
}

export function PrinterChooser({
  fileId,
  objects,
  selected,
  onSelect,
  onClose,
}: {
  fileId: number;
  objects: Shaped[];
  selected: number | null;
  onSelect: (printerId: number) => void;
  onClose: () => void;
}) {
  const { t, language } = usePrinterTranslations();
  const standings = useQuery({ queryKey: standingsKey(fileId), queryFn: () => fetchStandings(fileId) });
  const { meshes } = useMeshes({ id: fileId }, objects);
  const isTooSmall = ({ volume }: { volume: BuildVolume | null }) => !!volume && isTooLarge(volume, objects, meshes);
  // The file must be open to be made smaller: when it fits no printer and none is shown, each can be chosen.
  const isOpenable = selected === null && !!standings.data?.every(isTooSmall);
  return (
    <StandardModal isOpen onOpenChange={(open) => !open && onClose()} size="lg" data-cy="printers-slicer-chooser">
      <ModalCloseTrigger aria-label={t('common.close')} />
      <ModalHeader>
        <ModalHeading>{t('slicer.chooser.title')}</ModalHeading>
      </ModalHeader>
      <ModalBody>
        {standings.isLoading && <Spinner />}
        {standings.isError && !standings.data && (
          <StatusAlert status="danger" title={errorText(standings.error, language)} />
        )}
        {standings.data?.length === 0 && <StatusAlert status="warning" title={t('slicer.noPrinter')} />}
        {!!standings.data?.length && (
          <SelectableCardList
            aria-label={t('slicer.chooser.title')}
            selectionMode="single"
            // Choosing the printer that is shown closes the dialog.
            allowEmptySelection
            selectedId={selected === null ? null : String(selected)}
            items={standings.data}
            getItemId={(printer) => String(printer.id)}
            getItemTextValue={(printer) => printer.name}
            isItemDisabled={(printer) => !isOpenable && isTooSmall(printer)}
            renderItem={(printer) => (
              <>
                <span className="pr:font-medium pr:wrap-anywhere">{printer.name}</span>
                <span className="pr:text-xs pr:text-muted">
                  {[printer.volume && sizeOf(printer.volume, language), !printer.online && t('slicer.chooser.off')]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className="pr:text-sm">
                  <Standing state={isTooSmall(printer) ? 'failed' : printer.state}>
                    {isTooSmall(printer) ? t('slicer.chooser.tooLarge') : t(`slicer.standing.${printer.state}`)}
                  </Standing>
                </span>
              </>
            )}
            onSelectionChange={(next) => (next === null ? onClose() : onSelect(Number(next)))}
          />
        )}
      </ModalBody>
    </StandardModal>
  );
}
