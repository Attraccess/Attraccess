// Which material and colour is on a spool, for spools the printer cannot recognise. One with a tag says why not.
import { COMMON_COLORS, filamentOf, FILAMENTS } from '../../../shared/filament/filaments';
import { isExternalSlot } from '../../../shared/filament/layout';
import type { MaterialSlot } from '../../drivers/contract';
import type { Operation } from '../../control/operations';
import { text } from '../texts';
import { area, button, columns, HEIGHT, label, WIDTH, type Shapes } from './draw';
import type { TileState, TileView } from './state';
import { materialName, spoolName } from './words';

const MATERIALS_PER_PAGE = 4;
export const MATERIAL_PAGES = Math.ceil(FILAMENTS.length / MATERIALS_PER_PAGE);
const COLORS_PER_ROW = 7;
const FOOTER_TOP = HEIGHT - 56;

/** What is chosen now: what somebody tapped here, else what the slot has. */
export function chosen(slot: MaterialSlot, state: TileState): { material: string | null; color: string } {
  const known = slot.type === null ? null : filamentOf(slot.type);
  return {
    material: state.material ?? known?.name ?? null,
    color: state.color ?? slot.color?.toLowerCase() ?? '#ffffff',
  };
}

/** The command for what was changed; null when nothing was, or the material is not known yet. */
export function changeOfSlot(slot: MaterialSlot, state: TileState): Operation | null {
  const { material, color } = chosen(slot, state);
  if (state.material === undefined && state.color === undefined) return null;
  if (!material || (material === slot.type && color === slot.color?.toLowerCase())) return null;
  return { type: 'slot', slot: slot.slot, material, color };
}

/** The page of the materials that has the chosen one. */
const pageOfMaterials = (material: string | null, state: TileState): number =>
  state.list ?? Math.max(0, Math.floor(FILAMENTS.findIndex(({ name }) => name === material) / MATERIALS_PER_PAGE));

function choices({ lang, state }: TileView, slot: MaterialSlot): Shapes {
  const { material, color } = chosen(slot, state);
  const page = pageOfMaterials(material, state);
  const shown = FILAMENTS.slice(page * MATERIALS_PER_PAGE, (page + 1) * MATERIALS_PER_PAGE);
  const places = columns(MATERIALS_PER_PAGE, [0, 50, WIDTH - 58, 56], 6);
  const common: string[] = COMMON_COLORS.map((item) => item.color);
  // A colour the printer reports itself stays to choose.
  const own = slot.color?.toLowerCase() ?? '';
  const colors = common.includes(own) || !own ? common : [...common, own];
  const swatches = [0, 1].flatMap((at) => columns(COLORS_PER_ROW, [4, 126 + at * 72, WIDTH - 8, 58], 10));
  return [
    ...shown.map(({ name }, at) =>
      button(places[at], name, {
        id: 'material',
        value: page * MATERIALS_PER_PAGE + at,
        primary: name === material,
      }),
    ),
    button([WIDTH - 52, 50, 52, 56], text(lang, 'moreMaterials'), {
      id: 'materials',
      value: (page + 1) % MATERIAL_PAGES,
    }),
    ...colors.flatMap((value, at): Shapes => {
      const [x, y, width, height] = swatches[at];
      return [
        ...(value === color
          ? [area([x - 4, y - 4, width + 8, height + 8], { border: 'primary', borderWidth: 3, radius: 10 })]
          : []),
        {
          box: [x, y, width, height],
          fill: value as `#${string}`,
          border: 'border',
          id: 'color',
          value: Number.parseInt(value.slice(1), 16),
        },
      ];
    }),
  ];
}

export function editPage(tile: TileView, slot: MaterialSlot): Shapes {
  const { lang, view, state } = tile;
  const mayChange = view.capabilities.includes('slot-settings') && !slot.identified;
  const mayRead = view.capabilities.includes('rfid') && !isExternalSlot(slot);
  const isIncomplete = state.color !== undefined && !chosen(slot, state).material;
  return [
    label([0, 4, WIDTH, 32], text(lang, 'editSlot', { v: spoolName(lang, slot) }), { style: 'title', align: 'left' }),
    ...(mayChange
      ? choices(tile, slot)
      : [
          label([0, 60, WIDTH, 32], materialName(lang, slot), { style: 'large', align: 'left' }),
          ...(slot.identified
            ? [label([0, 100, WIDTH, 80], text(lang, 'identified'), { align: 'left', wrap: true, color: 'muted' })]
            : []),
        ]),
    ...(mayRead ? [button([0, FOOTER_TOP, 190, 56], text(lang, 'readSpool'), { id: 'rfid', value: slot.slot })] : []),
    ...(isIncomplete
      ? [label([0, FOOTER_TOP - 28, WIDTH, 24], text(lang, 'chooseMaterial'), { style: 'small', align: 'left' })]
      : []),
    button([WIDTH - 130, FOOTER_TOP, 130, 56], text(lang, mayChange ? 'save' : 'ok'), {
      id: 'save',
      primary: true,
      disabled: isIncomplete,
    }),
  ];
}
