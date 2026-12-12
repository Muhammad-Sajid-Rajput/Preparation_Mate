// Registers the offline shell in production only. When a new version
// is waiting, the user gets an explicit update prompt; the page never
// reloads under them mid-quiz.
export const registerServiceWorker = () => {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((registration) => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            window.dispatchEvent(new CustomEvent('pm:sw-update', {
              detail: { apply: () => worker.postMessage('SKIP_WAITING') },
            }));
          }
        });
      });
    }).catch(() => { /* offline shell is best effort */ });

    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  });
};
