# ROP — Renewal Risk Dashboard

## Getting started

```bash
docker-compose up --build
```

That's it. Docker will start the database, run the schema and seed migrations automatically:

| Service      | URL                   | Description                       |
| ------------ | --------------------- | --------------------------------- |
| **Frontend** | http://localhost:5173 | React app (your dashboard)        |
| **Backend**  | http://localhost:3003 | Express API                       |
| **Database** | localhost:5432        | PostgreSQL (user: rop, pass: rop) |
| **Mock RMS** | http://localhost:3001 | Receives webhook POSTs (bonus)    |

## How to use the dashboard

1. Open http://localhost:5173 — you'll see the seeded property "Park Meadows Apartments"
2. Click it to open the Renewal Risk Dashboard
3. Click **"Calculate Risk Scores"** — this calls `POST /api/v1/properties/:propertyId/renewal-risk/calculate`, scores all active residents, stores the results, and displays them in the table
4. Use the **tier filter buttons** (HIGH / MED / LOW) to narrow the list
5. Click any **column header** to sort by Resident, Days to Expiry, or Risk Score
6. Click any **row** to expand the signal breakdown — shows which of the 4 risk signals fired for that resident and why
7. Click **"↗ Trigger"** on any row to fire a `renewal.risk_flagged` event to the mock RMS — the button shows "✓ Event sent" on success or "✗ Failed" on error

To confirm webhook delivery, check the mock RMS logs:

```bash
docker-compose logs mock-rms
```

## Decisions and assumptions

**Single endpoint for calculate + return**
The spec asked for a POST that stores and returns results in one call. I didn't add a separate GET — the frontend POSTs every time it needs data. This keeps the contract simple and avoids stale reads.

**Bulk queries instead of N+1**
The scoring logic needs three pieces of data per resident: their lease + market rent, delinquency status, and renewal offer status. I handle this with 3 queries total regardless of how many residents a property has — one `JOIN LATERAL` query for residents/leases/pricing, one bulk query for all delinquent resident IDs in the property, one bulk query for all offer IDs. Results are loaded into `Set`s for O(1) per-resident lookups.

**Scoring in TypeScript, not SQL**
The interaction bonuses and capping logic are conditional and easier to read, trace, and test in application code. SQL handles data retrieval; TypeScript handles business logic.

**Trigger as a backend proxy**
The frontend never calls the mock RMS directly — it goes through the backend. In production, credentials, headers, and any retry logic would live server-side, so this mirrors that pattern even in a simple case.

**`renewal_risk_scores` appends on each calculation**
The current `INSERT` adds a new row every run. I assumed this was acceptable for the exercise since the spec says to store results and return the latest. In production I'd use `INSERT ... ON CONFLICT DO UPDATE` to avoid unbounded table growth.

## What I'd improve with more time

**Idempotent score storage** — Add a unique constraint on `(property_id, resident_id, lease_id)` with a date bucket and use upsert so repeated calculations don't accumulate duplicate rows.

**Tests** — At minimum:

- Unit tests for the scoring formula: each signal in isolation, then the three interaction bonuses stacking, then the cap at 100
- An integration test that uses the seeded data and asserts known scores (e.g. Tom Baker should score 100, Alice Johnson should score low)
- A test for the 404 path when property ID is invalid or has no active residents

**Error granularity** — If a resident is missing unit pricing, the query silently drops them (the `JOIN LATERAL` requires a match). I'd surface a warning in the response so operators know which units have incomplete data.

**Persistent trigger state** — The "✓ Event sent" indicator resets after 3 seconds. It would be more useful to persist it until the next recalculation so there's a visible record of which residents were triggered in the current session.

## Ambiguities

**Residents missing unit_pricing data**
The spec says to use the most recent unit_pricing record, but doesn't specify what to do if none exists. Decision: I used JOIN LATERAL which silently excludes any resident whose unit has no pricing row — they won't appear in the results or the count. I chose this over a fallback of 0% rent gap because returning a score without real pricing data could be misleading to a property manager. In production I'd surface a warning listing which units are missing data.

**"Last 6 months" for delinquency**
The spec says any `late_fee` in the last 6 months triggers the delinquency signal, but doesn't clarify if that means 180 fixed days or 6 calendar months. **Decision:** I used `CURRENT_DATE - INTERVAL '6 months'` which in PostgreSQL counts calendar months — this felt more natural for a billing context where "6 months ago" means the same date 6 months back, not exactly 180 days.

## AI assistance

I used Claude (Anthropic) throughout this project.

**What AI helped with:**

- SQL query structure, specifically the `JOIN LATERAL` pattern for fetching the most recent `unit_pricing` row per unit
- Initial TypeScript types for the API response shape
- React component scaffolding and the `Record<residentId, state>` pattern for independent per-row button states
- AI assisted throughout the entire process of code creation and refinement — from the initial implementation of the backend endpoint and scoring logic, to building the React dashboard, to iterating on the UI and error handling based on feedback at each step

**What I reviewed and refined manually:**

- The interaction bonus conditions — they overlap (e.g. delinquent + ≤60 days fires separately from delinquent + ≤30 days + rent gap) and needed careful reading against the spec to get right
- The `e.stopPropagation()` on the trigger button to prevent the row expand/collapse handler from also firing
- Query correctness against the actual schema — column names, join conditions, and the `charge_code = 'late_fee'` filter for delinquency detection
- Error handling throughout — I asked AI to add .catch blocks, finally to guarantee the loading state always turns off even on failure, and the 404 validations for invalid property ID and missing residents
- Asked AI to make the calculate button label change to "Recalculate" after the first fetch, so it's clear to the user that clicking it again will refresh the data rather than run it for the first time
- Reviewed the full implementation against the spec requirements to make sure the scoring formula, response format, table columns, color-coding, loading/error states, and bonus integration all matched what was asked before considering it done
