import { Tray, Menu, dialog, nativeImage, app } from 'electron';
import { state } from './state';
import { dotIconPng } from './tray-icon';
import { reopenKiosk } from './kiosk';
import { t } from './translate';
import { openWizardWindow } from './wizard-window';

export type TrayState = 'locked' | 'unlocked' | 'disconnected';

const TRAY_COLORS: Record<TrayState, [number, number, number]> = {
  unlocked: [34, 197, 94], // green
  locked: [239, 68, 68], // red
  disconnected: [148, 163, 184], // gray
};

function dotIcon(color: [number, number, number]): Electron.NativeImage {
  return nativeImage.createFromBuffer(dotIconPng(color));
}

function buildTrayMenu(trayState: TrayState): Menu {
  return Menu.buildFromTemplate([
    ...(state.updateRefused
      ? [
          { label: t('update.refused'), enabled: false },
          { label: t('update.refusedHelp'), enabled: false },
          { type: 'separator' as const },
        ]
      : []),
    ...(state.adminOverride
      ? [
          { label: t('tray.adminOverrideActive'), enabled: false },
          { label: t('adminOverride.disable'), click: () => state.onAdminOverrideDisable?.() },
          { type: 'separator' as const },
        ]
      : []),
    ...(trayState !== 'unlocked'
      ? [
          { label: trayState === 'disconnected' ? t('tray.connecting') : t('tray.noActiveSession'), enabled: false },
          { type: 'separator' as const },
        ]
      : state.adminOverride
        ? []
        : [{ type: 'separator' as const }]),
    { label: t('tray.openPanel'), enabled: !!state.authenticatedPayload, click: () => reopenKiosk() },
    {
      label: t('tray.settings'),
      click: () => {
        if (state.pinHash) openWizardWindow({ requirePin: 'settings' });
        else openWizardWindow();
      },
    },
    {
      label: t('tray.about'),
      click: () => {
        void dialog.showMessageBox({
          title: 'Attraccess Companion',
          message: t('about.message', { version: app.getVersion() }),
        });
      },
    },
    { label: t('tray.quit'), click: () => app.quit() },
  ]);
}

export function setupTray(): void {
  state.tray = new Tray(dotIcon(TRAY_COLORS.disconnected));
  setTrayState('disconnected');
}

export function setTrayState(trayState: TrayState): void {
  state.currentTrayState = trayState;
  state.tray?.setImage(dotIcon(TRAY_COLORS[trayState]));
  state.tray?.setContextMenu(buildTrayMenu(trayState));
  const resourceName = state.authenticatedPayload?.resources[0]?.name;
  const overrideSuffix = state.adminOverride ? ` — ${t('tray.overrideSuffix')}` : '';
  const stateName = t(`tray.state.${trayState}`);
  const tooltip = resourceName
    ? `Attraccess Companion — ${resourceName} (${stateName})${overrideSuffix}`
    : `Attraccess Companion — ${stateName}${overrideSuffix}`;
  // First, so that a long resource name cannot push it out of the tooltip.
  state.tray?.setToolTip(state.updateRefused ? `${t('update.refused')}\n${tooltip}` : tooltip);
}
