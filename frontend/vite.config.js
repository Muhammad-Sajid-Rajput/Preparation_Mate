import process from 'node:process'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (command === 'build' && mode === 'production' && !env.VITE_API_URL?.trim()) {
    throw new Error(
      'VITE_API_URL is not set. Set it to the backend API base URL ' +
      '(including the /api suffix) before building for production. ' +
      'See frontend/.env.example.'
    )
  }
  return {
    plugins: [react()],
  }
})
