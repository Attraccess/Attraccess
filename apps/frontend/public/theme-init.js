(() => {
  const root = document.documentElement;
  let theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  try {
    const savedTheme = localStorage.getItem('heroui-theme');
    if (savedTheme === 'win98') {
      // The hidden Windows 98 design (Konami code) is always light.
      root.dataset.skin = 'win98';
      theme = 'light';
    } else if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') {
      theme =
        savedTheme === 'system'
          ? window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
          : savedTheme;
    }
  } catch {
    // Keep the system default when storage is unavailable.
  }
  root.classList.remove('light', 'dark');
  root.classList.add(theme);
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
})();
