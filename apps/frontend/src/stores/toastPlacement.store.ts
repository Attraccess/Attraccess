import { create } from 'zustand';

interface ToastPlacementStore {
  /** The page has its main buttons at the bottom right, where toasts would cover them. */
  isBottomTaken: boolean;
  setIsBottomTaken: (isTaken: boolean) => void;
}

/** Set by Layout for the page that is open, read by ToastProvider. */
export const useToastPlacementStore = create<ToastPlacementStore>((set) => ({
  isBottomTaken: false,
  setIsBottomTaken: (isBottomTaken) => set({ isBottomTaken }),
}));
