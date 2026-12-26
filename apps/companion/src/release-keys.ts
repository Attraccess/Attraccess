/**
 * The public halves of the release signing keys: JWK `x`, 32 raw bytes in base64url (43 characters). Updates are
 * accepted when either key signed them; `active` is the one the release job signs with (CONTRIBUTING.md, "Companion
 * release signature"). `null` means not set yet: the app then installs no update.
 *
 * Also read by scripts with Node's type stripping: keep this file free of imports and non-erasable syntax.
 */
export const RELEASE_PUBLIC_KEYS: { readonly active: string | null; readonly spare: string | null } = {
  active: '9X_kNgt9q4fkiFzgrEMhxg7SKZhB2ZXN4tGqyqnPhds',
  spare: 'Th8CNfngDpRm1BgA20K-O5mJ6Qve2SybpfGTpAMrBRg',
};
