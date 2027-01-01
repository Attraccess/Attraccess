// The reader's screens for the filament: what is in which slot, one slot, its material and colour, drying.
import type { ReaderUiButtonNode, ReaderUiNode, ReaderUiScreen } from '@attraccess/plugins-backend-sdk';
import { COMMON_COLORS, FILAMENTS, nearestColor } from '../../shared/filament/filaments';
import { DRY_CELSIUS, DRY_HOURS } from '../../shared/filament/limits';
import { isPossible, refusalOf, type Operation } from '../control/operations';
import {
  EXTERNAL_SPOOL_SLOT,
  type FilamentState,
  type MaterialChanger,
  type MaterialSlot,
  type PrinterSnapshot,
} from '../drivers/contract';
import type { HandlingView } from './handling';
import { button, column, grid, line, paged } from './nodes';
import { duration, problemText, text, type Lang } from './texts';

export const SLOTS_PER_PAGE = 4;
const MATERIALS_PER_PAGE = 8;

/** Whether there is anything to do with filament at this printer, apart from pushing it through by hand. */
export const offersFilament = ({ capabilities }: PrinterSnapshot): boolean =>
  (['load', 'slot-settings', 'rfid', 'drying', 'filament-retry'] as const).some((name) => capabilities.has(name));

export const slotName = (lang: Lang, slot: MaterialSlot): string =>
  slot.slot === EXTERNAL_SPOOL_SLOT ? text(lang, 'externalSpool') : slot.name;

/** For example `PLA, Black`. */
export function materialText(lang: Lang, slot: Pick<MaterialSlot, 'type' | 'color' | 'loaded'>): string {
  const color = nearestColor(slot.color);
  const known = [slot.type, color && text(lang, color)].filter(Boolean).join(', ');
  return known || text(lang, slot.loaded ? 'slotUnknown' : 'slotEmpty');
}

export const slotLabel = (lang: Lang, slot: MaterialSlot): string =>
  `${slotName(lang, slot)}: ${materialText(lang, slot)}`;

/** What the printer does with the filament at the moment, or what it waits for. */
function progressNodes(lang: Lang, { operation, problem }: FilamentState, materials: MaterialSlot[]): ReaderUiNode[] {
  if (problem) return [line(problemText(lang, problem))];
  if (!operation) return [];
  const slot = materials.find((item) => item.slot === operation.slot);
  return [line([text(lang, operation.step), slot && slotName(lang, slot)].filter(Boolean).join(' · '))];
}

/** Readers draw a screen once: while something moves, the person asks for the next look. */
const refreshWhile = (lang: Lang, running: boolean): ReaderUiButtonNode[] =>
  running ? [button('refresh', text(lang, 'refresh'))] : [];

const possible = (snapshot: PrinterSnapshot, operation: Operation, node: ReaderUiButtonNode): ReaderUiButtonNode[] =>
  isPossible(snapshot, operation) ? [node] : [];

/** Load and unload of a printer without a changer. */
const singleSpool = (lang: Lang, snapshot: PrinterSnapshot): ReaderUiButtonNode[] =>
  snapshot.materials.length
    ? []
    : [
        ...possible(snapshot, { type: 'load', slot: null }, button('load', text(lang, 'load'))),
        ...possible(snapshot, { type: 'unload' }, button('unload', text(lang, 'unload'))),
      ];

export function filamentScreen({ lang, snapshot, state, notice }: HandlingView): ReaderUiScreen {
  const { filament, materials } = snapshot;
  const { shown, current, paging } = paged(lang, 'slots', materials, state.page ?? 0, SLOTS_PER_PAGE);
  const problem = [
    ...possible(snapshot, { type: 'retry' }, button('retry', text(lang, 'retry'), 'primary')),
    ...possible(snapshot, { type: 'done' }, button('done', text(lang, 'problemDone'))),
  ];
  const slots = shown.map((slot) =>
    button('slot', slotLabel(lang, slot), 'secondary', {
      value: slot.slot,
      chevron: true,
      selected: !!slot.active,
      ...(slot.active ? { caption: text(lang, 'slotLoaded') } : {}),
    }),
  );
  const dryers = filament.changers
    .filter((changer) => changer.drying)
    .map((changer) =>
      button('dryer', `${changer.name}: ${text(lang, changer.drying?.active ? 'drying' : 'dryer')}`, 'secondary', {
        value: changer.id,
        chevron: true,
      }),
    );
  return {
    key: 'filament',
    title: text(lang, 'filament'),
    body: column([
      ...notice,
      ...progressNodes(lang, filament, materials),
      ...possible(snapshot, { type: 'abort' }, button('abort', text(lang, 'problemAbort'))),
      ...grid(singleSpool(lang, snapshot), 2),
      ...slots,
      ...paging,
      ...dryers,
    ]),
    actions: problem.length ? problem : refreshWhile(lang, !!filament.operation),
    back: 'action',
    state: { page: current },
  };
}

function slotDetails(lang: Lang, slot: MaterialSlot): ReaderUiNode[] {
  const { remainingGrams: grams, remainingPercent: percent } = slot;
  const amount = grams ? `${Math.round(grams)} g` : percent ? `${Math.round(percent)} %` : null;
  const facts = [amount && text(lang, 'remaining', { v: amount }), slot.active && text(lang, 'slotLoaded')];
  return [
    line(materialText(lang, slot), 'large'),
    ...(facts.some(Boolean) ? [line(facts.filter(Boolean).join(' · '), 'small')] : []),
    ...(slot.identified ? [line(text(lang, 'identified'), 'small')] : []),
  ];
}

/** The material a slot is told to have when only its colour is chosen, and the other way round. */
export const settingsOf = (slot: MaterialSlot) => ({
  material: FILAMENTS.find((item) => item.name === slot.type)?.name ?? null,
  color: slot.color ?? '#ffffff',
});

export function slotScreen({ lang, snapshot, state, notice }: HandlingView, slot: MaterialSlot): ReaderUiScreen {
  const { material, color } = settingsOf(slot);
  const settable = (name: string): Operation => ({ type: 'slot', slot: slot.slot, material: name, color });
  const nodes = grid(
    [
      ...possible(snapshot, { type: 'load', slot: slot.slot }, button('load', text(lang, 'load'), 'primary')),
      ...(slot.active ? possible(snapshot, { type: 'unload' }, button('unload', text(lang, 'unload'), 'primary')) : []),
      ...possible(snapshot, { type: 'rfid', slot: slot.slot }, button('rfid', text(lang, 'readSpool'))),
      ...possible(
        snapshot,
        settable(material ?? 'PLA'),
        button('materials', text(lang, 'material'), 'secondary', { value: 0, chevron: true }),
      ),
      // Both are set together, so the material has to be known first.
      ...(material
        ? possible(snapshot, settable(material), button('colors', text(lang, 'color'), 'secondary', { chevron: true }))
        : []),
    ],
    2,
  );
  const { operation, problem } = snapshot.filament;
  const mayAsk = snapshot.capabilities.has('load') && !slot.active && !operation && !problem;
  const refused = mayAsk ? refusalOf(snapshot, { type: 'load', slot: slot.slot }) : null;
  return {
    key: 'slot',
    title: slotName(lang, slot),
    body: column([
      ...notice,
      ...slotDetails(lang, slot),
      ...progressNodes(lang, snapshot.filament, snapshot.materials),
      ...(refused ? [line(refused[lang], 'small')] : []),
      ...nodes,
    ]),
    actions: refreshWhile(lang, !!snapshot.filament.operation),
    back: 'action',
    state: { slot: slot.slot, page: state.page },
  };
}

export function materialsScreen({ lang, state, notice }: HandlingView, slot: MaterialSlot): ReaderUiScreen {
  const items = FILAMENTS.map(({ name }, index) => ({ name, index }));
  const { shown, current, paging } = paged(lang, 'materials', items, state.list ?? 0, MATERIALS_PER_PAGE);
  const cells = shown.map(({ name, index }) =>
    button('material', name, 'secondary', { value: index, selected: name === slot.type }),
  );
  return {
    key: 'materials',
    title: text(lang, 'material'),
    body: column([...notice, ...grid(cells, 2), ...paging]),
    back: 'action',
    state: { slot: slot.slot, page: state.page, list: current },
  };
}

export function colorsScreen({ lang, state, notice }: HandlingView, slot: MaterialSlot): ReaderUiScreen {
  const now = nearestColor(slot.color);
  const cells = COMMON_COLORS.map(({ key }, index) =>
    button('color', text(lang, key), 'secondary', { value: index, selected: key === now }),
  );
  return {
    key: 'colors',
    title: text(lang, 'color'),
    body: column([...notice, ...grid(cells, 3)]),
    back: 'action',
    state: { slot: slot.slot, page: state.page },
  };
}

/** What the spools in the changer ask for, else the usual. */
export function dryingFor(snapshot: PrinterSnapshot, changer: MaterialChanger): Extract<Operation, { type: 'dry' }> {
  const wanted = snapshot.materials.find((slot) => slot.changer === changer.id && slot.drying)?.drying;
  const max = changer.drying?.maxTemperature ?? DRY_CELSIUS.max;
  const within = (value: number, min: number, limit: number) => Math.min(Math.max(Math.round(value), min), limit);
  return {
    type: 'dry',
    changer: changer.id,
    temperature: within(wanted?.temperature ?? DRY_CELSIUS.default, DRY_CELSIUS.min, max),
    hours: within(wanted?.hours ?? DRY_HOURS.default, DRY_HOURS.min, DRY_HOURS.max),
  };
}

export function dryerScreen(view: HandlingView, changer: MaterialChanger): ReaderUiScreen {
  const { lang, snapshot, state, notice } = view;
  const { humidityPercent: humidity, temperature, drying } = changer;
  const facts = [
    humidity === null ? null : text(lang, 'humidity', { v: Math.round(humidity) }),
    temperature === null ? null : `${Math.round(temperature)} °C`,
  ].filter(Boolean);
  const left = drying?.minutesLeft ? ` · ${text(lang, 'timeLeft', { t: duration(drying.minutesLeft * 60) })}` : '';
  const dry = dryingFor(snapshot, changer);
  const refused = drying?.active ? null : refusalOf(snapshot, dry);
  return {
    key: 'dryer',
    title: changer.name,
    body: column([
      ...notice,
      ...(facts.length ? [line(facts.join(' · '))] : []),
      ...(drying?.active ? [line(`${text(lang, 'drying')}${left}`, 'large')] : []),
      ...(refused ? [line(refused[lang])] : []),
    ]),
    actions: drying?.active
      ? [button('dry-stop', text(lang, 'dryStop'), 'primary')]
      : refused
        ? []
        : [button('dry', text(lang, 'dryStart', { c: dry.temperature, h: dry.hours }), 'primary')],
    back: 'action',
    state: { changer: changer.id, page: state.page },
  };
}
