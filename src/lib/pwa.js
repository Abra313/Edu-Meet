import { registerSW } from 'virtual:pwa-register';

export function setupPwa() {
  if (!('serviceWorker' in navigator)) return;

  let updateSW;
  updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      const event = new CustomEvent('pwa:needs-refresh', { detail: { message: 'A new Edu-Meet version is ready. Save your work and reload to update.' } });
      window.dispatchEvent(event);
      if (typeof updateSW === 'function') updateSW(true);
    },
    onOfflineReady() {
      const event = new CustomEvent('pwa:offline-ready', { detail: { message: 'Edu-Meet is ready to work offline.' } });
      window.dispatchEvent(event);
    },
  });

  window.addEventListener('beforeinstallprompt', (event) => {
    const installPromptEvent = event;
    const existing = window.__eduMeetInstallPrompt;
    if (existing) {
      existing.prompt = installPromptEvent.prompt.bind(installPromptEvent);
      existing.userChoice = installPromptEvent.userChoice;
      return;
    }
    window.__eduMeetInstallPrompt = {
      prompt: installPromptEvent.prompt.bind(installPromptEvent),
      userChoice: installPromptEvent.userChoice,
    };
  });

  window.addEventListener('load', () => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then(() => {
        const readyEvent = new CustomEvent('pwa:service-worker-ready', { detail: { message: 'Service worker active.' } });
        window.dispatchEvent(readyEvent);
      }).catch(() => undefined);
    }
  });

  return updateSW;
}

export function getBrowserInstallPrompt() {
  return window.__eduMeetInstallPrompt || null;
}

export function notifyPwaUpdate() {
  window.dispatchEvent(new CustomEvent('pwa:needs-refresh'));
}
