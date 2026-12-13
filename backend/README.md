# 🖥️ Preparation Mate Backend API

This directory contains the Express-based Node.js backend for the Preparation Mate application. It manages users, processes notes (parsing PDFs), runs background cron tasks (for streak and quota tracking), and integrates with Gemini & Groq APIs to power AI features.

---

## 🛠️ Tech Stack & Dependencies

*   **Runtime Environment**: Node.js
*   **Framework**: Express.js
*   **Database**: MongoDB (via Mongoose ODM)
*   **AI/LLM APIs**: `@google/generative-ai` (Gemini SDK) and `groq-sdk`
*   **Scheduler**: `node-cron`
*   **Security & Helpers**: `helmet`, `cors`, `cookie-parser`, `bcrypt`, `jsonwebtoken`, `morgan`
*   **File Handling**: `multer`, `cloudinary`, `pdf-parse`

---

## ⚙️ Environment Configuration

Before running the server, copy `.env.example` to `.env` and fill in the values:

```bash
cp .env.example .env
```

| Key | Default / Sample | Description |
| :--- | :--- | :--- |
| `PORT` | `5000` | Port for the Express server to listen on. |
| `NODE_ENV` | `development` | Environment mode (`development` or `production`). |
| `MONGODB_URI` | `mongodb://localhost:27017/prep_mate` | MongoDB connection URI. |
| `JWT_ACCESS_SECRET` | `change_this_access_secret_min_32_chars` | Secret key for JWT access tokens. |
| `JWT_REFRESH_SECRET`| `change_this_refresh_secret_min_32_chars` | Secret key for JWT refresh tokens. |
| `JWT_ACCESS_EXPIRES`| `15m` | Lifetime duration for access tokens. |
| `JWT_REFRESH_EXPIRES`| `7d` | Lifetime duration for refresh tokens. |
| `CLIENT_URL` | `http://localhost:5173` | The frontend origin (for CORS and email links). Bare origin, no trailing slash or path; a trailing slash is normalized at startup with a warning. |
| `COOKIE_SAMESITE` | unset | Refresh-cookie SameSite policy (`strict`, `lax`, or `none`). Defaults to `strict` in development and `none` with `secure` in production for cross-site hosting. Set `strict` when frontend and backend share one site. |
| `TRUST_PROXY` | unset | Set to `1` behind one reverse proxy (Render and similar) so IP rate limiters see the real client IP. Leave unset when exposed directly. |
| `GEMINI_API_KEY_1` | `your_gemini_api_key_1` | Primary Google Gemini API Key for study parsing and chat. |
| `GEMINI_API_KEY_2` | `your_gemini_api_key_2` | Secondary Google Gemini API Key fallback. |
| `GEMINI_API_KEY_3` | `your_gemini_api_key_3` | Tertiary Google Gemini API Key fallback. |
| `GEMINI_FLASH_MODEL`| `gemini-3.5-flash-lite` | Model identifier for fast text generation. |
| `GEMINI_PRO_MODEL` | `gemini-3-flash-preview` | Model identifier for quality-forced generation (for example resume review). |
| `GEMINI_PLANNER_MODEL`| `gemini-3.5-flash-lite` | Model identifier for study planner generation. Defaults to the flash model when unset. |
| `GEMINI_EMBED_MODEL`| `gemini-embedding-2` | Model identifier for text embeddings. |
| `GROQ_API_KEY_1` | `your_groq_api_key_1` | Primary Groq API Key for quizzes and interview simulators. |
| `GROQ_API_KEY_2` | `your_groq_api_key_2` | Secondary Groq API Key fallback. |
| `GROQ_API_KEY_3` | `your_groq_api_key_3` | Tertiary Groq API Key fallback. |
| `GROQ_MAIN_MODEL` | `openai/gpt-oss-120b` | Main Groq model (chat primary, Gemini fallback). |
| `GROQ_FALLBACK_MODEL`| `llama-3.3-70b-versatile` | Fallback Groq model when the main model is rate limited. |
| `CLOUDINARY_CLOUD_NAME` | `your_cloud_name` | Cloudinary credentials for profile/doc storage. |
| `CLOUDINARY_API_KEY` | `your_api_key` | Cloudinary API Key. |
| `CLOUDINARY_API_SECRET`| `your_api_secret` | Cloudinary API Secret. |
| `EMAIL_HOST` | `smtp.gmail.com` | SMTP host server for user emails. |
| `EMAIL_PORT` | `587` | SMTP host port. |
| `EMAIL_USER` | `your_email@gmail.com` | SMTP credential username. |
| `EMAIL_PASS` | `your_smtp_app_password` | SMTP credential password / app password. |
| `EMAIL_FROM` | `Preparation Mate <noreply@preparationmate.com>` | Sender identity for platform transactional emails. |
| `DAILY_BUDGET_USD` | unset | Daily AI spend ceiling in USD. Enforced only together with `AI_COST_PER_1K_TOKENS_USD`; set both in production (startup warns loudly while either is missing, and 0 is rejected). |
| `AI_COST_PER_1K_TOKENS_USD` | unset | Operator-set price per 1k recorded tokens, used for the spend ceiling. No price is invented when unset; 0 is rejected at startup. |
| `DAILY_QUIZ_LIMIT` | `20` | Daily quiz creation rate limit per user. |
| `DAILY_CHAT_LIMIT` | `50` | Daily AI assistant messages rate limit per user. |
| `DAILY_RESUME_LIMIT`| `2` | Daily resume scans rate limit per user. |
| `DAILY_PDF_LIMIT` | `10` | Daily PDF notes uploads rate limit per user. |
| `DAILY_INTERVIEW_LIMIT` | `20` | Daily mock interview rate limit per user. |
| `DAILY_PLANNER_LIMIT` | `10` | Daily study planner rate limit per user. |
| `GEMINI_EMBED_DIMENSIONS` | `3072` | Embedding output dimensions. Must match the Atlas `vector_index` `numDimensions`. |
| `AI_CALL_TIMEOUT_MS` | `30000` | Per provider call timeout. |
| `AI_MAX_ATTEMPTS_PER_REQUEST` | `8` | Total provider calls allowed for one request (key rotation, model chain, retries, fallback). |
| `AI_MAX_OUTPUT_TOKENS` | `8192` | Output token ceiling for generations. |
| `AI_MAX_EMBED_CHUNKS_PER_NOTE` | `100` | Max chunks embedded per uploaded PDF; past this, chunks are sampled evenly. |
| `AI_MAX_PROMPT_CHARS` | `60000` | Max prompt characters sent to any provider. |
| `AI_SSE_HEARTBEAT_MS` | `15000` | Chat SSE heartbeat interval. |
| `AI_SSE_IDLE_TIMEOUT_MS` | `60000` | Max idle time between chat stream chunks before the stream is aborted. |
| `NOTE_PROCESSING_CONCURRENCY` | `2` | Notes processed in parallel per instance (clamped 1 to 8). |

---

## 📂 Backend Architecture & Files

```
backend/
├── config/             # DB connection & Cloudinary setup
├── jobs/               # Cron job scripts (Streak checks & Daily Quota resets)
│   ├── checkStreaks.js # Reset login streaks for inactive users
│   └── resetQuotas.js  # Reset daily limits (Gemini/Groq calls)
├── middleware/         # Custom Middlewares (JWT verification, uploads, error handling)
├── models/             # Mongoose schemas
│   ├── ApiUsageLog.js  # Tracks API usage stats, tokens used, and call durations
│   ├── ChatSession.js  # Manages study chat history and sessions
│   ├── InterviewSession.js # Manages simulated job interview history and logs
│   ├── Note.js         # Stores document metadata, summary cards, and file locations
│   ├── NoteChunk.js    # Stores split document chunks with text embeddings for chat
│   ├── PasswordResetToken.js # Manages authorization tokens for password resets
│   ├── Quiz.js         # Stores AI generated quiz configs and custom options
│   ├── QuizResult.js   # Stores student answers and detailed quiz scores
│   ├── ResumeReview.js # Stores ATS scanning results, scores, and keyword recommendations
│   ├── StudyPlan.js    # Stores customized daily calendars and study target goals
│   ├── Task.js         # Stores detailed task lists belonging to planner schedulers
│   ├── TopicMastery.js # Tracks score ratings and learning weaknesses per subject
│   └── User.js         # Credentials, streak counters, and model rate limit trackers
├── routes/             # Express Route handlers
├── services/           # External API utilities (Gemini, Groq, Nodemailer)
├── app.js              # Configures Express middleware and routes
└── server.js           # Database connection and server initialization
```

---

## 🛣️ API Endpoints

The API is structured under the prefix `/api`:

| Domain | Route Prefix | Description |
| :--- | :--- | :--- |
| 🔐 **Authentication** | `/api/auth` | Register, Login, Refresh Token, Verification, and Password Reset |
| 👤 **Users & Profiles**| `/api/users` | Profile retrieval, settings, and streak information |
| 📂 **Study Notes** | `/api/notes` | Create, list, retrieve study summaries, and parse PDF documents |
| 📝 **AI Quizzes** | `/api/quizzes`| Generate custom AI quizzes and record timed quiz test scores |
| 💬 **AI Chat** | `/api/chat` | AI conversational responses utilizing study notes as context |
| 📅 **Planner** | `/api/planner` | Create daily study logs and manage scheduled daily targets |
| 🧠 **Knowledge Gaps**| `/api/gaps` | Statistics regarding subject weaknesses and target recommendations |
| 🎙️ **Mock Interviews**| `/api/career/interview` | Setup simulator setups, request QA lists, and view history |
| 📄 **ATS Resume Scan**| `/api/career/resume` | ATS scoring system scan, recommendations, and text parsing |
| 🩺 **Health Check**  | `/api/health` | Database ping plus cached, time-bounded email verification; reports `status` (`ok`/`degraded`/`unhealthy`), per-check results, `version`, and `uptimeSeconds`. Database down is HTTP 503; email down is HTTP 200 `degraded` so the host does not restart-loop over SMTP credentials. No environment info is exposed. |

---

## 🔎 Atlas Vector Search Index

Chat retrieval over note chunks expects an Atlas Vector Search index
that must be created manually in Atlas (Mongoose cannot create it):
collection `notechunks`, name `vector_index`, type `vectorSearch`,
fields `embedding` (vector, `numDimensions: 3072` for the default
`gemini-embedding-2`, `similarity: cosine`) plus filter fields
`userId`, `noteId`, and `embeddingModel`. The full JSON definition is
in the root README. Startup logs a warning when the index is missing
or its dimensions do not match `GEMINI_EMBED_DIMENSIONS`; retrieval
then falls back to a manual cosine scan. Every chunk stores its
embedding model and dimensions, and retrieval excludes chunks from a
different model or dimension, so changing the embedding model
requires rebuilding the index and re-uploading notes.

## 🧾 AI Usage Accounting

Every provider attempt (success or failure, including retries and
fallbacks) writes an `ApiUsageLog` row attributed to the model that
actually ran. Tokens are provider-reported where available; where the
provider returns no usage (embeddings, some streams, failed attempts)
the row carries a character-based estimate flagged
`tokensEstimated`. The spend ceiling prices today's (UTC) recorded
tokens only.

## ✅ Tests

```bash
npm test
```

211 backend tests (Node test runner, stubbed providers and database;
no live services needed).

---

## ⏰ Cron Jobs

The backend features two background jobs managed via `node-cron` in `server.js`:

1.  **Daily Quota Reset**: Runs daily at `00:00 UTC` to reset daily limits (Gemini/Groq API calls, PDF upload counts) for all users.
2.  **Streak Verification**: Runs daily at `23:00 UTC` to verify active users and reset login streaks for inactive ones.

**Single-instance constraint:** these jobs (and the in-memory rate
limiters) run inside the server process, so production must run
exactly **one** backend instance, always on. A second instance
runs every job twice; a sleeping free-tier instance misses the
23:00 UTC streak job and cold-starts the first request.
`render.yaml` at the repo root pins `numInstances: 1` for this
reason.

---

## 💻 Running Separately

If you prefer to run the backend separately from the root directory setup:

```bash
# Navigate to backend directory (if not already there)
cd backend

# Install dependencies exactly from the lockfile
npm ci

# Start in development mode (with nodemon auto-restart)
npm run dev

# Start in production mode
npm start
```

## 🚀 Deployment

Deploy-as-code lives in `render.yaml` at the repo root (Render
Blueprint: root directory `backend`, build `npm ci`, start
`npm start`, health check `/api/health`, one instance, every
secret prompted in the dashboard and never stored in git). There
is no CI workflow. Manual equivalent: same root/build/start/health
settings, Node 22.13 or newer, `NODE_ENV=production`,
`TRUST_PROXY=1` behind Render's proxy, `CLIENT_URL` set to the
exact frontend origin with no trailing slash.

Logs are structured JSON, one object per line (`time`, `level`,
`event`, fields), with secrets redacted before writing. Unhandled
rejections and uncaught exceptions are logged and shut the process
down non-zero so the host restarts a clean instance.
