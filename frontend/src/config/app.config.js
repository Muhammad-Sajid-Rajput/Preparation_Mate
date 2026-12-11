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
  experienceLevels: ['Entry', 'Mid', 'Senior'],
  streakDays: 7,
  apiTimeout: 30000,
}
