import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { osAdapter } from './platform-adapter';
import { RELEASE_PUBLIC_KEYS } from './release-keys';
import { state } from './state';
import { t } from './translate';
import { setTrayState } from './tray';
import { downloadFile, RefusedUpdate, verifyDownload } from './update-download';
import { checkUpdateOffer, type UpdateOffer } from './update-offer';

const UNLOCK_POLL_MS = 1000;

/** The lasting note in the tray that an update was not installed. Also replaces a progress tooltip. */
function setRefusedNote(refused: boolean): void {
  state.updateRefused = refused;
  setTrayState(state.currentTrayState);
}

async function untilUnlocked(): Promise<void> {
  while (state.kioskLocked) await new Promise((resolve) => setTimeout(resolve, UNLOCK_POLL_MS));
}

async function update(serverUrl: string, offer: UpdateOffer): Promise<void> {
  const checked = checkUpdateOffer(offer, {
    serverUrl,
    currentVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    publicKeys: [RELEASE_PUBLIC_KEYS.active, RELEASE_PUBLIC_KEYS.spare],
  });
  if ('reason' in checked) throw new RefusedUpdate(checked.reason);
  const { version, file, url } = checked;
  setRefusedNote(false);
  if (url.protocol === 'http:') console.warn('[companion] update download uses plain HTTP');

  // A fresh private folder, and a file name of our own.
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'attraccess-companion-update-'));
  const dest = path.join(dir, `companion-update-${version}${osAdapter.updateExtension}`);
  try {
    state.tray?.setToolTip(`Attraccess Companion — ${t('update.downloading', { version })}`);
    console.info(`[companion] downloading update v${version} from ${url.href}`);
    await downloadFile(url, dest, file.size);
    await verifyDownload(dest, file);
    // Installing quits the app, so a locked PC waits. Nothing may be awaited between the last check and the install.
    while (state.kioskLocked) {
      console.info(`[companion] update v${version} is installed after the PC is unlocked`);
      await untilUnlocked();
      await verifyDownload(dest, file);
    }
    await osAdapter.applyUpdate(dest, version, () => {
      state.allowQuit = true;
    });
  } catch (err) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  try {
    // Only when the adapter consumed the download: it may still run from it or show it for a manual install.
    fs.rmdirSync(dir);
  } catch {
    /* not empty */
  }
}

/** One update at a time: the server offers it again on every reconnect. */
export async function handleUpdateOffer(serverUrl: string, offer: UpdateOffer): Promise<void> {
  if (state.updateInProgress) {
    console.info(`[companion] update already in progress, ignoring the offer of v${offer.version}`);
    return;
  }
  state.updateInProgress = true;
  try {
    await update(serverUrl, offer);
  } catch (err) {
    if (err instanceof RefusedUpdate) {
      console.error(`[companion] update refused: ${err.message}`);
      setRefusedNote(true);
    } else {
      console.error('[companion] update failed:', err);
      state.tray?.setToolTip(`Attraccess Companion — ${t('update.downloadFailed', { version: offer.version })}`);
    }
  } finally {
    state.updateInProgress = false;
  }
}
