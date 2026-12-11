# 🎓 Preparation Mate: Full-Stack AI-Powered Study Companion

<p align="center">
  <img src="frontend/public/preparation_mate_banner.webp" alt="Preparation Mate Banner" width="100%" />
</p>

Preparation Mate is an advanced, high-fidelity AI-powered study companion and career preparation platform. It is engineered to help students, learners, and job seekers streamline their study processes, discover knowledge gaps, schedule study paths, simulate mock interviews, and optimize resumes for ATS scanner systems.

This project is organized as a monorepo containing a **Vite + React frontend** and an **Express + Node.js backend** powered by MongoDB, Google Gemini, and Groq APIs.

---

## 🚀 Key Modules & Features

*   📊 **Interactive Dashboard**: Track study pacing goals, average quiz scores, pending tasks, and recent learning activities.
*   📂 **My Notes & Study Parser**: Upload study materials (PDF) to parse details, review summary cards, and browse auto-generated highlights.
*   📝 **AI Quiz Generator**: Generate custom quizzes from study materials, complete timed tests, and review results with detailed AI explanation cards.
*   🧠 **Knowledge Gaps Dashboard**: View mastery status bars (dynamic red-to-green grading) and discover weak topics needing focus.
*   💬 **AI Study Assistant**: Streamed chat answers grounded in retrieved excerpts from your uploaded notes, with the retrieved excerpts labelled.
*   📅 **Study Planner Wizard**: Build a personalized daily calendar with step-by-step schedulers and daily target hours.
*   🎙️ **Mock Interview Simulator**: Customize target roles and experience levels (Entry, Mid, Senior) to practice interview questions with AI feedback on each answer.
*   📄 **ATS Resume Review**: Upload resumes to calculate ATS match scores, scan keywords, and view side-by-side improvements.
*   ⚙️ **Profile & Settings**: Manage your profile and account settings.
*   👑 **Admin Console**: Monitor recorded AI usage and estimated cost by provider and model, server latency, error logs, and users.

---

## 🛠️ Technology Stack

| Component | Technology | Description |
| :--- | :--- | :--- |
| **Frontend** | React (Vite) | Single Page Application with Hot Module Replacement (HMR) |
| **Styling** | Tailwind CSS v3 | Custom HSL color palettes, typography, and fluid sizing tokens |
| **Backend** | Node.js + Express | RESTful API server handling authentication, parsing, and AI prompts |
| **Database** | MongoDB + Mongoose | Document database for user data, plans, notes, quizzes, and chat logs |
| **AI Engines** | Gemini SDK & Groq SDK | Powering study assistance, quiz generation, and ATS analysis |
| **Storage** | Cloudinary | Private storage for uploaded note and resume PDFs |

---

## 📂 Project Structure

```
Preparation_Mate/
├── backend/               # Express API backend server
│   ├── config/            # DB and Cloudinary configuration
│   ├── jobs/              # Cron job scripts (Streak checks & Daily Quota resets)
│   ├── middleware/        # JWT auth, file upload, error handling
│   ├── models/            # Mongoose schemas (User, Note, Quiz, etc.)
│   ├── routes/            # API endpoint routes
│   ├── services/          # AI integrations (Gemini, Groq) and email delivery
│   ├── utils/             # Helper functions and constants
│   ├── package.json       # Backend script definitions and dependencies
│   └── server.js          # Backend server entry point
├── frontend/              # Vite + React frontend application
│   ├── public/            # Static assets
│   ├── src/
│   │   ├── api/           # Axios client configurations and API functions
│   │   ├── components/    # Layout components and reusable UI elements (Buttons, MasteryBars, Modals)
│   │   ├── config/        # Environment and app configuration overrides
│   │   ├── constants/     # Routing paths and configuration constants
│   │   ├── context/       # Authentication and toast notification state contexts
│   │   ├── hooks/         # Custom React hooks
│   │   ├── pages/         # Feature page modules (Dashboard, AI Assistant, ATS Review)
│   │   ├── routes/        # App routing maps and guards (AppRoutes, ProtectedRoute)
│   │   ├── utils/         # Helper functions, formatters, and validators
│   │   ├── App.jsx        # Routing configuration wrapper
│   │   ├── index.css      # Core global styles
│   │   └── main.jsx       # Vite entry point
│   ├── package.json       # Frontend scripts and dependencies
│   └── tailwind.config.js # Styling configurations
├── package.json           # Root package runner configurations
└── README.md              # Project documentation (this file)
```

---

## 💻 Quick Start (Running from Root)

You can run and manage the entire application directly from this root directory.

### Prerequisites
Make sure you have:
*   [Node.js](https://nodejs.org/) 22 (Vite 8 requires `^20.19.0 || >=22.12.0`, pinned in the `engines` field of each `package.json`)
*   [MongoDB](https://www.mongodb.com/) installed and running locally, or have access to a MongoDB Atlas cluster URI.

### 1. Install Dependencies
Run the install script from the root directory to install packages for the root, frontend, and backend projects:
```bash
# Installs root helper dependencies (e.g., concurrently)
npm install

# Installs dependencies inside backend/ and frontend/
npm run install:all
```

### 2. Environment Configuration
Create a `.env` file inside the `backend` folder. You can use `backend/.env.example` as a template:
```bash
cp backend/.env.example backend/.env
```
Open `backend/.env` and fill in the required credentials:
*   `PORT` (e.g., `5000`)
*   `NODE_ENV` (`development` or `production`)
*   `MONGODB_URI` (MongoDB connection URI)
*   `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` (Keys for user access/refresh tokens)
*   `JWT_ACCESS_EXPIRES` / `JWT_REFRESH_EXPIRES` (JWT token durations, e.g., `15m` / `7d`)
*   `GEMINI_API_KEY_1`, `GEMINI_API_KEY_2`, `GEMINI_API_KEY_3` (Rotated Google Gemini API keys)
*   `GEMINI_FLASH_MODEL` / `GEMINI_PRO_MODEL` / `GEMINI_PLANNER_MODEL` / `GEMINI_EMBED_MODEL` (Gemini models; defaults `gemini-3.5-flash-lite`, `gemini-3-flash-preview`, `gemini-3.5-flash-lite`, `gemini-embedding-2`)
*   `GROQ_MAIN_MODEL` / `GROQ_FALLBACK_MODEL` (Groq models; defaults `openai/gpt-oss-120b` and `llama-3.3-70b-versatile`)
*   `GROQ_API_KEY_1`, `GROQ_API_KEY_2`, `GROQ_API_KEY_3` (Rotated Groq API keys)
*   `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` (Cloudinary file storage configurations)
*   SMTP configs (`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS`, `EMAIL_FROM`)
*   `CLIENT_URL` (Frontend URL for CORS setup, e.g., `http://localhost:5173`)
*   `COOKIE_SAMESITE` (optional refresh-cookie policy: `strict`, `lax`, or `none`. Defaults to `strict` in development and `none` with `secure` in production, which cross-site hosting needs. Set `strict` if frontend and backend share one site)
*   `TRUST_PROXY` (set to `1` behind one reverse proxy such as Render, so IP rate limiters see the real client IP. Leave unset when the backend is exposed directly)
*   `DAILY_BUDGET_USD` with `AI_COST_PER_1K_TOKENS_USD` (daily AI spend ceiling, enforced from recorded tokens; both are required, see `backend/.env.example`)
*   Daily Rate Limits (`DAILY_QUIZ_LIMIT`, `DAILY_CHAT_LIMIT`, `DAILY_RESUME_LIMIT`, `DAILY_PDF_LIMIT`)

### 3. Run Development Servers
Start both the Vite dev server and the backend Express nodemon server concurrently with a single command:
```bash
npm run dev
```
*   **Frontend** will be accessible at: [http://localhost:5173](http://localhost:5173)
*   **Backend** API will be running at: [http://localhost:5000](http://localhost:5000)
*   **API Health Check**: Verify status at [http://localhost:5000/api/health](http://localhost:5000/api/health)

### 4. Production Deployment
The frontend and backend deploy separately. There is no single
production command that hosts both: the frontend is a static build
and the backend is the only long-running server.

**Frontend (static hosting, for example Vercel):**
1. Set the project root directory to `frontend`, build command
   `npm run build`, output directory `dist`, Node 22.
2. Set `VITE_API_URL` in the hosting provider to the deployed
   backend API base URL including the `/api` suffix, for example
   `https://your-backend.example.com/api`. It is read at build time,
   production builds fail without it, and changing it requires a
   redeploy. See `frontend/.env.example`.
3. `frontend/vercel.json` rewrites all routes to `/index.html` so
   deep links into the single-page app do not 404. On another static
   host, configure the equivalent SPA fallback rewrite.

**Backend (for example Render):**
1. Set the root directory to `backend`, build command
   `npm install`, start command `npm start`, Node 22, and health
   check path `/api/health`. The server listens on `$PORT`.
2. Set the variables from `backend/.env.example`, with
   `NODE_ENV=production`, `CLIENT_URL` set to the exact deployed
   frontend origin, `TRUST_PROXY=1` (one reverse proxy in front of
   the app, so IP rate limiters see the real client IP), and
   `COOKIE_SAMESITE` left unset for cross-site hosting (production
   default `none` with `secure`) or set to `strict` when frontend
   and backend share one site.
3. If MongoDB Atlas is used, add the backend host's outbound IP
   addresses to the Atlas Network Access list, or the backend
   cannot connect to the database.

### Atlas Vector Search index (required for fast chat retrieval)

Chat over uploaded notes uses MongoDB Atlas Vector Search. The index
is a manual prerequisite: Mongoose cannot create it. In Atlas, on the
`notechunks` collection, create a search index named exactly
`vector_index` of type `vectorSearch` with this definition:

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 3072,
      "similarity": "cosine"
    },
    { "type": "filter", "path": "userId" },
    { "type": "filter", "path": "noteId" },
    { "type": "filter", "path": "embeddingModel" }
  ]
}
```

3072 is the output dimension of the default embedding model
`gemini-embedding-2`. If you change `GEMINI_EMBED_MODEL`, set
`GEMINI_EMBED_DIMENSIONS` to that model's output dimensions, rebuild
this index with the same number, and re-upload notes so chunks are
re-embedded: vectors from different models are not comparable, and
retrieval excludes chunks whose stored model or dimension does not
match the current one. The backend warns at startup when the index is
missing or its dimensions differ. Without the index (or on non-Atlas
MongoDB), chat still works through a slower manual similarity scan
over the user's chunks.

Locally, `npm start` from the root starts only the backend, and
`npm run preview:frontend` previews a production frontend build on
`$PORT` (default 4173). Build it first with `VITE_API_URL` set:
`VITE_API_URL=https://your-backend.example.com/api npm run build:frontend`.

---

## ⚙️ Available Scripts

The following scripts can be executed from the root folder:

| Script | Description |
| :--- | :--- |
| `npm run install:all` | Installs npm modules inside both frontend and backend subfolders. |
| `npm run dev` | Launches both the frontend dev server and backend Express server concurrently. |
| `npm run dev:frontend` | Launches the frontend development server individually. |
| `npm run dev:backend` | Launches the backend development server (with nodemon) individually. |
| `npm run build:frontend` | Compiles the React production bundle into `frontend/dist`. |
| `npm run start` | Starts the backend service only (the frontend deploys as a static build). |
| `npm run preview:frontend` | Previews a production frontend build on `$PORT` (default 4173). |

---

## 🔒 Security & Best Practices

1.  **Never commit env secrets**: Make sure `backend/.env` and `frontend/.env` (if any) are never committed. They are excluded in `.gitignore` by default.
2.  **API Rate Limiting**: The backend comes configured with `express-rate-limit` to prevent brute force attacks on auth routes.
3.  **Security Headers**: Integrated `helmet` in backend for secure HTTP headers.
