import { create } from 'zustand';

interface IssuedRecoveryCodes {
  codes: string[];
  /** The setup ended an admin recovery: the server ended every session, this one too. */
  completed: boolean;
}

interface IssuedRecoveryCodesStore {
  issued: IssuedRecoveryCodes | null;
  /** The codes of a completed recovery were confirmed: the user has to sign in again. */
  signInAgain: boolean;
  show: (issued: IssuedRecoveryCodes) => void;
  /** The user saved the codes; after a completed recovery, the sign-in-again notice follows. */
  confirm: () => void;
}

/**
 * Recovery codes of a new authenticator app, shown once. Kept outside the account card (written by `TwoFactorCard`,
 * shown by `IssuedRecoveryCodesHost`), so the codes survive the sign-out a completed recovery causes.
 */
export const useIssuedRecoveryCodesStore = create<IssuedRecoveryCodesStore>((set) => ({
  issued: null,
  signInAgain: false,
  show: (issued) => set({ issued, signInAgain: false }),
  confirm: () => set((state) => ({ issued: null, signInAgain: !!state.issued?.completed })),
}));
