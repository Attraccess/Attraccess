import {
  createContext,
  PropsWithChildren,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { useKonamiCode } from './useKonamiCode';
import { readWin98Unlocked, win98UnlockedKey, writeWin98Unlocked } from './win98Unlock';

/** `win98` is the hidden Windows 98 design: a light look the Konami code unlocks (see win98/index.css). */
export type Theme = 'dark' | 'light' | 'system' | 'win98';
const storageKey = 'heroui-theme';

function parseTheme(value: string | null, fallback: Theme): Theme {
  return value === 'light' || value === 'dark' || value === 'system' || value === 'win98' ? value : fallback;
}

function readTheme(fallback: Theme): Theme {
  try {
    return parseTheme(localStorage.getItem(storageKey), fallback);
  } catch {
    return fallback;
  }
}

const ThemeContext = createContext<{
  theme: Theme;
  resolvedTheme: 'light' | 'dark';
  setTheme: (theme: Theme) => void;
  /** Whether the design picker offers `win98`. */
  win98Unlocked: boolean;
} | null>(null);

function subscribeToSystemTheme(onChange: () => void) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

const isSystemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

interface ProvidersProps extends PropsWithChildren {
  /** The hidden `win98` design is never a default: it is only offered after the Konami code. */
  defaultTheme?: Exclude<Theme, 'win98'>;
}

export function Providers({ children, defaultTheme = 'system' }: ProvidersProps) {
  const [theme, setThemeState] = useState(() => readTheme(defaultTheme));
  const [unlocked, setUnlocked] = useState(readWin98Unlocked);
  const win98Unlocked = unlocked || theme === 'win98';
  const systemDark = useSyncExternalStore(subscribeToSystemTheme, isSystemDark, () => false);
  // The Windows 98 design has no dark variant.
  const resolvedTheme = theme === 'win98' ? 'light' : theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(resolvedTheme);
    root.dataset.theme = resolvedTheme;
    root.style.colorScheme = resolvedTheme;
  }, [resolvedTheme]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (theme === 'win98') root.dataset.skin = 'win98';
    else delete root.dataset.skin;
  }, [theme]);

  useKonamiCode(() => {
    setUnlocked(true);
    writeWin98Unlocked();
  });

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === win98UnlockedKey || event.key === null) {
        setUnlocked(readWin98Unlocked());
      }
      if (event.key === storageKey || event.key === null) {
        setThemeState(parseTheme(event.newValue, defaultTheme));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [defaultTheme]);

  const setTheme = (next: Theme) => {
    // Leaving a saved `win98` choice keeps the design in the picker, even if the unlock itself was never stored.
    if (theme === 'win98' && !unlocked) {
      setUnlocked(true);
      writeWin98Unlocked();
    }
    setThemeState(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Keep the selected appearance usable even when browser storage is blocked.
    }
  };

  return <ThemeContext value={{ theme, resolvedTheme, setTheme, win98Unlocked }}>{children}</ThemeContext>;
}

export function useAppTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useAppTheme must be used within Providers');
  return value;
}
