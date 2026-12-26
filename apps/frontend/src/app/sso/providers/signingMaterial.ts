import { certificateBody } from './certificateBody';

export interface SigningMaterialContext {
  isSigningEnabled: boolean;
  storedCertificate?: string | null;
  storedKey?: string | null;
  inputCertificate?: string | null;
  inputPrivateKey?: string | null;
}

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
  const inputCert = certificateBody(inputCertificate);
  if (!inputCert) return false;

  // The stored key only belongs to the stored certificate; any other certificate needs its key entered with it.
  const keepsStoredPair = Boolean(storedKey) && inputCert === certificateBody(storedCertificate);
  return keepsStoredPair || Boolean(inputPrivateKey?.trim());
};
