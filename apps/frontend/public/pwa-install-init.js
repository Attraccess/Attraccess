// Chrome can fire beforeinstallprompt while main.tsx still waits for its shared modules, and the event is not
// fired again on that page. Catch it here; registerInstallPrompt() (src/pwa-install) takes it over.
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  window.__attraccessInstallPrompt = event;
});
window.addEventListener('appinstalled', () => {
  window.__attraccessInstallPrompt = null;
});
