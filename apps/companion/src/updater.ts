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

interface ServerOffer {
  serverUrl: string;
  offer: UpdateOffer;
}

let nextOffer: ServerOffer | null = null;

/** The lasting note in the tray that an update was not installed. Also replaces a progress tooltip. */
function setRefusedNote(refused: boolean): void {
  state.updateRefused = refused;
  setTrayState(state.currentTrayState);
}

/** A message in the tooltip until the next state change, below the lasting note if there is one. */
function setUpdateTooltip(message: string): void {
  const note = state.updateRefused ? `${t('update.refused')}\n` : '';
  state.tray?.setToolTip(`${note}Attraccess Companion — ${message}`);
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
  if (url.protocol === 'http:') console.warn('[companion] update download uses plain HTTP');

  // A fresh private folder, and a file name of our own.
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'attraccess-companion-update-'));
  const dest = path.join(dir, `companion-update-${version}${osAdapter.updateExtension}`);
  try {
    setUpdateTooltip(t('update.downloading', { version }));
    console.info(`[companion] downloading update v${version} from ${url.href}`);
    await downloadFile(url, dest, file.size);
    await verifyDownload(dest, file);
    setRefusedNote(false);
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
    // Asynchronous, so that the download can close its file first. A failed cleanup must not hide why the update failed.
    await fs.promises
      .rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      .catch((cleanupError) => console.warn(`[companion] could not remove ${dir}:`, cleanupError));
    throw err;
  }
  try {
    // Only when the adapter consumed the download: it may still run from it or show it for a manual install.
    fs.rmdirSync(dir);
  } catch {
    /* not empty */
  }
}

/** False when the update was refused or failed. */
async function tryUpdate({ serverUrl, offer }: ServerOffer): Promise<boolean> {
  try {
    await update(serverUrl, offer);
    return true;
  } catch (err) {
    if (err instanceof RefusedUpdate) {
      console.error(`[companion] update refused: ${err.message}`);
      setRefusedNote(true);
    } else {
      console.error('[companion] update failed:', err);
      setUpdateTooltip(t('update.failed', { version: offer.version }));
    }
    return false;
  }
}

/**
 * One update at a time. The server offers it again on every reconnect: the latest offer that arrives meanwhile is
 * tried only when the running update does not succeed.
 */
export async function handleUpdateOffer(serverUrl: string, offer: UpdateOffer): Promise<void> {
  if (state.updateInProgress) {
    console.info('[companion] update already in progress, keeping the new offer in case it fails');
    nextOffer = { serverUrl, offer };
    return;
  }
  state.updateInProgress = true;
  try {
    let current: ServerOffer | null = { serverUrl, offer };
    while (current) {
      nextOffer = null;
      current = (await tryUpdate(current)) ? null : nextOffer;
    }
  } finally {
    nextOffer = null;
    state.updateInProgress = false;
  }
}
