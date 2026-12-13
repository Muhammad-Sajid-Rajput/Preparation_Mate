# 🎨 Preparation Mate: Frontend Application

This directory contains the Vite-powered React frontend for the Preparation Mate application. It features a modern user interface designed with Tailwind CSS, custom HSL color systems, fluid responsiveness, and premium micro-interactions.

---

## 🚀 Key Features & Modules

*   📊 **Interactive Dashboard**: Track study pacing goals, average quiz scores, pending tasks, and recent learning activities.
*   📂 **My Notes & Study Parser**: Upload notes (PDF) into the study engine to parse details, review summary cards, and browse auto-generated chapter highlights.
*   📝 **AI Quiz Generator**: Build custom quizzes from study material, complete timed tests with interactive questionnaires, and review results with detailed AI explanation cards.
*   🧠 **Knowledge Gaps Dashboard**: View mastery status bars (color-coded red to green based on score percentages) and discover weak topics needing focus.
*   💬 **AI Study Assistant**: Discuss subjects with a dual-panel conversational chat interface, context files selector, typing indicators, and specific document source chips.
*   📅 **Study Planner Wizard**: Build a personalized daily calendar with step-by-step schedulers, target hours buttons, and upcoming day grids.
*   🎙️ **Mock Interview Simulator**: Customize target roles, experience levels (Entry/Mid/Senior), and specialization parameters to practice questions with models, answers lists, and checklists.
*   📄 **ATS Resume Review**: Drag and drop CV/Resume files to run multi-step keyword scanning loaders, compute ATS match scores, highlight strengths/weaknesses, and review side-by-side improvements.
*   ⚙️ **Profile & Account Settings**: Manage profile details and account settings.

---

## 🛠️ Technology Stack

*   **Core Framework**: React (Vite-powered for high-performance HMR)
*   **Styling**: Tailwind CSS v3 (using tailored HSL palettes, customized fonts, and fluid sizing tokens)
*   **Icons**: `lucide-react` (for UI icons) and `Material Symbols Outlined` (for high-fidelity fill-toggled indicators)
*   **Routing**: React Router DOM v7 (nested routes)
*   **State Management**: React Context (e.g., `AuthContext`, `ToastContext`, etc.)
*   **Toasts**: React Hot Toast (success/error notifications)
*   **HTTP Client**: Axios (for API requests to the backend)

---

## 📂 Project Structure

```
frontend/
├── public/                # Static assets & public resources
├── src/
│   ├── api/               # Axios client configurations and API functions
│   ├── components/
│   │   ├── layout/        # AppShell, Sidebar, Topbar, BottomTabBar, PageHeader
│   │   ├── planner/       # TodaysMission and planner components
│   │   └── ui/            # Reusable UI elements (Buttons, Badges, MasteryBars, ScoreRings, FileDropZones, Modals)
│   ├── config/            # Frontend environment & endpoint setup configurations
│   ├── constants/         # Frontend routing definitions and settings constants
│   ├── context/           # AuthContext and ToastContext for session state and toast notifications
│   ├── hooks/             # Custom React hooks
│   ├── pages/
│   │   ├── account/       # Profile.jsx, AccountSettings.jsx
│   │   ├── auth/          # Login.jsx, Register.jsx, ForgotPassword.jsx, ResetPassword.jsx, PasswordResetSuccess.jsx
│   │   ├── chat/          # AIAssistant.jsx
│   │   ├── dashboard/     # Dashboard.jsx
│   │   ├── gaps/          # KnowledgeGaps.jsx
│   │   ├── interview/     # InterviewSetup.jsx, InterviewQA.jsx, InterviewHistory.jsx
│   │   ├── landing/       # Landing.jsx
│   │   ├── notes/         # NotesList.jsx, NoteDetail.jsx, UploadModal.jsx
│   │   ├── planner/       # ActivePlan.jsx, CreatePlan.jsx
│   │   ├── quizzes/       # QuizHistory.jsx, QuizGenerate.jsx, QuizTaking.jsx, QuizResults.jsx
│   │   └── resume/        # ResumeUpload.jsx, ResumeAnalysis.jsx
│   ├── routes/            # Route guard (ProtectedRoute) and route configuration maps (AppRoutes)
│   ├── utils/             # Helper functions, local date formatters, validation utilities
│   ├── App.jsx            # Main app router wrapper
│   ├── index.css          # Google Fonts imports, custom variables, scrollbar utilities
│   └── main.jsx           # Vite entrypoint
├── tailwind.config.js     # Extended border-radius, spacing, colors, and font-size tokens
└── vite.config.js         # Build and dev server options
```

---

## 💻 Running Locally

This frontend is configured to run as part of the full-stack monorepo workspace.

### Running with Backend (Recommended)
To run both the frontend and backend concurrently from the workspace root:
1.  Navigate to the root directory `Preparation_Mate/`.
2.  Install all dependencies: `npm run install:all`
3.  Spin up both dev servers: `npm run dev`

### Running Frontend Separately
To run only the frontend (AI and account features need the backend API):
1.  Navigate to this directory:
    ```bash
    cd frontend
    ```
2.  Install dependencies inside this directory, exactly from the
    lockfile:
    ```bash
    npm ci
    ```
3.  Start the local Vite HMR server:
    ```bash
    npm run dev
    ```
    Open your browser and navigate to [http://localhost:5173](http://localhost:5173).

### Production Build
Set `VITE_API_URL` to the deployed backend API base URL including
the `/api` suffix (see `.env.example`), then compile optimized
assets for production hosting:
```bash
VITE_API_URL=https://your-backend.example.com/api npm run build
```
Production builds fail when `VITE_API_URL` is unset, so a
misconfigured deploy cannot silently call the visitor's localhost.
This produces static bundles under the `dist/` directory.
`vercel.json` in this directory carries the Vercel deploy rules:
security headers (CSP, frame denial, referrer and permissions
policy), immutable caching for hashed `/assets/*`, no-cache for
the HTML shell and `sw.js`, and an asset-aware SPA fallback that
rewrites deep links to `/index.html` but returns a real 404 for
missing assets, `/api/*`, and any path with a file extension.
Configure the equivalent headers and fallback on other static
hosts, with install command `npm ci`, build command
`npm run build`, and output directory `dist`. Node 22.13 or newer
is required (pinned in `engines` and `.nvmrc`).

The service worker caches only successful responses, and an update
is offered as a prompt that is hidden during a quiz; accepting it
in one tab never reloads another tab.

---

## 📄 Licensing & Context

The frontend is a React single-page application backed by the
Express API in `../backend`. Account, note, quiz, planner, interview,
and resume data live in MongoDB through that API, not in local state.
