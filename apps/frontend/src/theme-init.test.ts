// public/theme-init.js runs from index.html before the stylesheets load, so the first paint already uses the saved theme.

const root = document.documentElement;

function preferDark(dark: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: dark && query === '(prefers-color-scheme: dark)' })),
  );
}

async function runThemeInit() {
  vi.resetModules();
  await import('../public/theme-init.js');
}

beforeEach(() => {
  root.className = '';
  delete root.dataset.theme;
  delete root.dataset.skin;
  root.style.colorScheme = '';
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

it.each([
  { saved: null, dark: false, expected: 'light' },
  { saved: null, dark: true, expected: 'dark' },
  { saved: 'light', dark: true, expected: 'light' },
  { saved: 'dark', dark: false, expected: 'dark' },
  { saved: 'system', dark: true, expected: 'dark' },
  { saved: 'system', dark: false, expected: 'light' },
  { saved: 'unknown', dark: true, expected: 'dark' },
])('applies $expected for saved theme $saved (system dark: $dark)', async ({ saved, dark, expected }) => {
  preferDark(dark);
  if (saved !== null) localStorage.setItem('heroui-theme', saved);
  root.classList.add(expected === 'dark' ? 'light' : 'dark');

  await runThemeInit();

  expect([...root.classList]).toEqual([expected]);
  expect(root.dataset.theme).toBe(expected);
  expect(root.style.colorScheme).toBe(expected);
  expect(root.dataset.skin).toBeUndefined();
});

it('shows the Windows 98 design in light mode', async () => {
  preferDark(true);
  localStorage.setItem('heroui-theme', 'win98');

  await runThemeInit();

  expect(root.dataset.skin).toBe('win98');
  expect(root.dataset.theme).toBe('light');
  expect([...root.classList]).toEqual(['light']);
});

it('keeps the system theme when storage cannot be read', async () => {
  preferDark(true);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('storage blocked');
  });

  await runThemeInit();

  expect(root.dataset.theme).toBe('dark');
  expect([...root.classList]).toEqual(['dark']);
});
