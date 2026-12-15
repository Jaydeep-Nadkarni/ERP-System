# AI Assistant and AI Insights

Added on request (December 2026). This replaces the original "no AI features" constraint for this module only.

## What it does
- **Ask** (sidebar → AI Assistant, or the floating *Ask AI* button): a plain-language question becomes one or more read-only SQL queries. The answer is written only from the rows those queries return.
- **AI Insights**: the existing analytics engine computes the exact KPIs for a section and period. The model then writes a summary, highlights, risks and actions from those numbers.

## How retrieval works (RAG)
1. **Schema retrieval**: each `reporting.*` view has a business description, and its live columns come from `information_schema`. BM25 picks the most relevant views for the question.
2. **Entity grounding**: customer, item, material and vendor names in the question are matched against master data, so the SQL filters on exact stored names.
3. **Document retrieval**: `docs/*.md` is split by heading and BM25-ranked. Rules and definitions are included for "how / why / what is" questions, and the model can also call a `search_docs` tool.
4. **Tool loop**: the model calls `run_sql`, `describe_views` and `search_docs`, for at most 6 steps.
5. **Verification**: every figure in the answer is checked against the query results. Rounding, kg→t, lakh/crore, sums, differences and percentages are allowed. Unmatched figures are flagged in the UI, and the queries with their rows are shown under each answer.

## Security
- The Groq API key is stored only in `server/.env` (`GROQ_API_KEY`). The browser never sees it.
- SQL runs as the **`powerbi_ro`** role, which can only SELECT from the `reporting` schema. It has no access to `public`, the `reporting_hr` pay data, or any write privilege. Each query runs in a `READ ONLY` transaction with an 8-second timeout and a 200-row cap.
- A static guard allows a single `SELECT`/`WITH` statement. It also blocks system catalogs and functions, and allows only the reporting views the user's **own permissions** cover (for example, HR views need `hr.view`). The view-to-permission map is `VIEWS` in `server/src/services/ai/knowledge.js`.
- Every question is written to the audit log as `AI_QUERY`, together with the SQL that ran. Each user is limited to 20 AI requests per minute.
- **Data leaves the premises**: question text, schema descriptions and query results are sent to Groq to generate the answer. Salary data is never available to the assistant.

## Configuration (`server/.env`)
| Variable | Purpose |
|---|---|
| `GROQ_API_KEY` | Enables the feature. Leave empty to disable it. |
| `GROQ_MODEL` | Default `openai/gpt-oss-20b`. |
| `POWERBI_PASSWORD` / `AI_DATABASE_URL` | Read-only connection. Built automatically from `DATABASE_URL` and `POWERBI_PASSWORD`. |

Groq's free tier allows about 8,000 tokens per minute, so the server waits and retries briefly when it hits that limit. Heavy use needs a paid Groq tier.

## Code
`server/src/services/ai/{groq,readonlyDb,knowledge,assistant,insights}.js`, `server/src/routes/ai.js`, `client/src/components/ai/*`, `client/src/pages/ai/AiAssistant.jsx`.
