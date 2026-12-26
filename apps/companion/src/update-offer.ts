import { verifyRelease, type ReleaseFile } from './update-signature';

/** The server's update message. Nothing in it is trusted before the signed release is verified. */
export interface UpdateOffer {
  version: string;
  downloadUrl: string;
  signedRelease?: string;
}

export interface UpdateTarget {
  serverUrl: string;
  currentVersion: string;
  platform: string;
  arch: string;
  publicKeys: readonly (string | null)[];
}

export type CheckedOffer = { ok: true; version: string; file: ReleaseFile; url: URL } | { ok: false; reason: string };

function isNewer(version: string, than: string): boolean {
  const current = /^(\d+)\.(\d+)\.(\d+)/.exec(than);
  if (!current) return false;
  const next = version.split('.').map(Number);
  const difference = next.map((part, index) => part - Number(current[index + 1])).find((part) => part !== 0);
  return difference !== undefined && difference > 0;
}

function serverDownloadUrl(downloadUrl: string, serverUrl: string): URL | null {
  try {
    const url = new URL(downloadUrl, serverUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url.origin === new URL(serverUrl).origin ? url : null;
  } catch {
    return null;
  }
}

/** Everything that is decided without a network request. */
export function checkUpdateOffer(offer: UpdateOffer, target: UpdateTarget): CheckedOffer {
  const refused = (reason: string): CheckedOffer => ({ ok: false, reason });
  if (typeof offer !== 'object' || offer === null) return refused('no offer data');
  const verified = verifyRelease(offer.signedRelease, target.publicKeys);
  if ('reason' in verified) {
    return refused(offer.signedRelease === undefined ? 'no signed release' : `signed release: ${verified.reason}`);
  }
  const { version, files } = verified.release;
  if (version !== offer.version) return refused(`signed version ${version} differs from the offered one`);
  if (!isNewer(version, target.currentVersion)) {
    return refused(`version ${version} is not newer than ${target.currentVersion}`);
  }
  const matching = files.filter((file) => file.platform === target.platform && file.arch === target.arch);
  if (matching.length !== 1) {
    return refused(`${matching.length} signed files for ${target.platform}/${target.arch}, expected one`);
  }
  const url = typeof offer.downloadUrl === 'string' ? serverDownloadUrl(offer.downloadUrl, target.serverUrl) : null;
  if (!url) return refused('the download address is not on the configured server');
  return { ok: true, version, file: matching[0], url };
}
