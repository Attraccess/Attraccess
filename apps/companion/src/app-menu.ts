import { Menu, type MenuItemConstructorOptions } from 'electron';
import { t } from './translate';
import type { TranslationKey } from './translations/translate';

type Role =
  Extract<TranslationKey, `menu.${string}`> extends `menu.${infer Name}`
    ? Extract<Name, MenuItemConstructorOptions['role']>
    : never;

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' };

function item(role: Role): MenuItemConstructorOptions {
  return { role, label: t(`menu.${role}`) };
}

/** Electron's own menu bar is English in every language, so the app brings its own with the same entries. */
export function setupAppMenu(): void {
  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac
        ? [
            {
              label: 'Attraccess Companion',
              submenu: [
                item('about'),
                SEPARATOR,
                item('hide'),
                item('hideOthers'),
                item('unhide'),
                SEPARATOR,
                item('quit'),
              ],
            },
          ]
        : []),
      { label: t('menu.file'), submenu: [item(isMac ? 'close' : 'quit')] },
      {
        label: t('menu.edit'),
        submenu: [
          item('undo'),
          item('redo'),
          SEPARATOR,
          item('cut'),
          item('copy'),
          item('paste'),
          item('delete'),
          item('selectAll'),
        ],
      },
      {
        label: t('menu.view'),
        submenu: [
          item('reload'),
          item('forceReload'),
          item('toggleDevTools'),
          SEPARATOR,
          item('resetZoom'),
          item('zoomIn'),
          item('zoomOut'),
          SEPARATOR,
          item('togglefullscreen'),
        ],
      },
      { label: t('menu.window'), submenu: [item('minimize'), item('close')] },
    ]),
  );
}
