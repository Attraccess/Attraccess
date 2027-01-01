import { create } from 'zustand';

interface SignInMemory {
  identifier: string;
  setIdentifier: (next: string | ((current: string) => string)) => void;
}

/**
 * The email or username typed on the sign-in page, shared by the sign-in form and "Forgot password". In memory only:
 * never in the link, browser storage or history.
 */
export const useSignInMemory = create<SignInMemory>((set) => ({
  identifier: '',
  setIdentifier: (next) => set((state) => ({ identifier: typeof next === 'function' ? next(state.identifier) : next })),
}));
