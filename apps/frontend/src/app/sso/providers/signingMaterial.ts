export interface SigningMaterialContext {
  isSigningEnabled: boolean;
  storedCertificate?: string | null;
  storedKey?: string | null;
  inputCertificate?: string | null;
  inputPrivateKey?: string | null;
}

const trimValue = (value?: string | null): string => value?.trim() ?? '';

export const hasRequiredSamlSigningMaterial = ({
  isSigningEnabled,
  storedCertificate,
  storedKey,
  inputCertificate,
  inputPrivateKey,
}: SigningMaterialContext): boolean => {
  if (!isSigningEnabled) {
    return true;
  }

  // The form starts with the stored certificate in the input, so an empty input means the certificate is being removed.
  const inputCert = trimValue(inputCertificate);
  if (!inputCert) return false;

  // The stored key only belongs to the stored certificate; any other certificate needs its key entered with it.
  const keepsStoredPair = Boolean(storedKey) && inputCert === trimValue(storedCertificate);
  return keepsStoredPair || Boolean(trimValue(inputPrivateKey));
};
