const configuredApiUrl = import.meta.env.VITE_API_URL?.trim()

if (import.meta.env.PROD && !configuredApiUrl) {
  throw new Error(
    'VITE_API_URL is not set. Set it to the backend API base URL ' +
    '(including the /api suffix) before building for production. ' +
    'See frontend/.env.example.'
  )
}

export const APP_CONFIG = {
  // Localhost default is for development only. Production builds
  // fail above (and in vite.config.js) when VITE_API_URL is unset,
  // so a misconfigured deploy cannot silently call the visitor's
  // own machine.
  apiBaseUrl: (configuredApiUrl || 'http://localhost:5000/api').replace(/\/+$/, ''),
  appName: 'Preparation Mate',
  maxFileSizeNotes: 20 * 1024 * 1024,    // 20MB
  maxFileSizeResume: 5 * 1024 * 1024,    // 5MB
  acceptedFileTypes: ['application/pdf'],
  quizQuestionCounts: [5, 10, 15],
  difficultyLevels: ['Easy', 'Medium', 'Hard'],
  experienceLevels: ['entry', 'mid', 'senior'],
  streakDays: 7,
  // Per-operation client timeouts. The default suits ordinary reads
  // and writes. AI generation and large uploads legitimately run far
  // longer (the backend allows up to 8 provider attempts at 30s each,
  // and a 20 MB upload on a slow connection takes minutes), so they
  // get their own ceilings and the UI copy promises no less. A client
  // timeout must never fire while the server is still creating work,
  // or the user retries and pays for a duplicate.
  apiTimeouts: {
    default: 30000,
    aiGenerate: 300000,
    upload: 300000,
    resumeAnalyze: 360000,
  },
}
