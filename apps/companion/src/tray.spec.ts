import { Menu, Tray } from 'electron';
import { state } from './state';
import { setTrayState } from './tray';
import { t } from './translate';
import en from './translations/en.json';
import de from './translations/de.json';

let locale = 'en-US';
jest.mock('electron', () => ({
  app: { getLocale: () => locale, getVersion: () => '1.0.0', quit: jest.fn() },
  dialog: { showMessageBox: jest.fn() },
  Menu: { buildFromTemplate: jest.fn((template) => template) },
  nativeImage: { createFromBuffer: jest.fn() },
  Tray: jest.fn(),
}));
jest.mock('./kiosk', () => ({ reopenKiosk: jest.fn() }));
jest.mock('./wizard-window', () => ({ openWizardWindow: jest.fn() }));

const menuLabels = () => (jest.mocked(Menu.buildFromTemplate).mock.calls.at(-1)?.[0] ?? []).map((item) => item.label);

it.each([
  ['en-US', en],
  ['de-DE', de],
])('keeps the note about a refused update through every state change (%s)', (language, texts) => {
  locale = language;
  const setToolTip = jest.fn();
  state.tray = { setToolTip, setImage: jest.fn(), setContextMenu: jest.fn() } as unknown as Tray;
  state.updateRefused = true;
  for (const trayState of ['unlocked', 'locked', 'disconnected', 'unlocked'] as const) {
    setTrayState(trayState);
    expect(menuLabels()).toEqual(expect.arrayContaining([texts['update.refused'], texts['update.refusedHelp']]));
    expect(setToolTip).toHaveBeenLastCalledWith(expect.stringMatching(new RegExp(`^${t('update.refused')}\n`)));
  }
  state.updateRefused = false;
  setTrayState('unlocked');
  expect(menuLabels()).not.toContain(texts['update.refused']);
  expect(setToolTip).toHaveBeenLastCalledWith(expect.not.stringContaining(texts['update.refused']));
});
