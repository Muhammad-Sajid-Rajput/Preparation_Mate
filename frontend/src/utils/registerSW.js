// Registers the offline shell in production only. When a new version
// is waiting, the user gets an explicit update prompt; the page never
// reloads under them mid-quiz.
//
// Update safety rules:
// - The prompt is hidden while a quiz is being taken (AppShell), so
//   applying an update cannot interrupt an attempt.
// - controllerchange only reloads this tab when THIS tab asked for
//   the update. Accepting the prompt in another tab must not reload
//   a quiz running here; this tab picks up the new shell on its next
//   natural navigation/reload.
// - Even after applying, a quiz-taking route defers the reload until
//   the user leaves it, in case the prompt was accepted just before
//   starting a quiz.
const QUIZ_TAKING_PATH = /^\/app\/quizzes\/[0-9a-fA-F]{24}$/;

export const registerServiceWorker = () => {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    let updateRequested = false;
    let reloading = false;

    const reloadWhenSafe = () => {
      if (reloading) return;
      if (QUIZ_TAKING_PATH.test(window.location.pathname)) {
        // Check again shortly; the quiz route is left by navigation
        // or submission, and only then is a reload harmless.
        window.setTimeout(reloadWhenSafe, 5000);
        return;
      }
      reloading = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!updateRequested) return;
      reloadWhenSafe();
    });

    const promptUpdate = (worker) => {
      window.dispatchEvent(new CustomEvent('pm:sw-update', {
        detail: {
          apply: () => {
            updateRequested = true;
            worker.postMessage('SKIP_WAITING');
          },
        },
      }));
    };

    navigator.serviceWorker.register('/sw.js').then((registration) => {
      // A worker may already be waiting from a previous visit, before
      // any updatefound listener existed.
      if (registration.waiting && navigator.serviceWorker.controller) {
        promptUpdate(registration.waiting);
      }
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            promptUpdate(worker);
          }
        });
      });
    }).catch(() => { /* offline shell is best effort */ });
  });
};
