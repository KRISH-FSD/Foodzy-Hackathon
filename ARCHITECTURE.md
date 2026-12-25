# Twiggy Genie — System Architecture & Security Design

## 1. System Overview

**Twiggy Genie** is an MCP-native food ordering platform across 6 Indian cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`) consisting of three tightly integrated yet cleanly layered components:

1. **Twiggy Commerce Backend (`apps/server`):** REST API + PostgreSQL data layer managing users, profiles, restaurants (`R001`–`R120`), dishes (`D0001`–`D3000`), carts, two-phase order confirmations, orders, group order links, and an asynchronous order-status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) with Server-Sent Events (SSE).
2. **Twiggy MCP Server (`/mcp` on `apps/server`):** A remote **Streamable HTTP** MCP server using the official `@modelcontextprotocol/sdk`, authenticated per user via `Authorization: Bearer <token>`, exposing the 8 typed MCP tools with deterministic code-level guardrails.
3. **Genie Web App (`apps/web`):** A Next.js streaming AI food-ordering assistant + storefront/cart workspace that connects to the **exact same `/mcp` endpoint** via an MCP Streamable HTTP client, surfacing live tool-call traces (`G1`), a synchronized live cart panel, live SSE order status updates (`G3`), preference memory (`G2`), and bonus capabilities (Hinglish, Voice I/O, Shared Group Orders, Time/Weather suggestions).

```mermaid
flowchart LR
    U[User Browser / Next.js Genie UI] -->|JWT / Session| API[Commerce REST API]
    U -->|Chat Stream| GA[Genie Agent Route]
    GA -->|MCP Streamable HTTP + Bearer Token| MCP[/mcp Endpoint]
    EXT[External MCP Clients: Claude / Cursor / Evaluator] -->|MCP Streamable HTTP + Bearer Token| MCP
    EVAL[POST /api/eval/token] -->|Creates Isolated Eval User + Token| API
    MCP --> GUARD[Deterministic Guardrail Engine]
    API --> GUARD
    GUARD --> DB[(PostgreSQL / PGlite via Drizzle ORM)]
    SIM[Order Lifecycle Simulator] --> DB
    SIM -->|SSE Push| U
```

---

## 2. Tech Stack & Tech Tags

| Layer | Technology | Tech Tags | Rationale |
| :--- | :--- | :--- | :--- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Lucide Icons | `nextjs`, `react`, `typescript`, `tailwindcss`, `sse`, `web-speech-api` | SSR/App Router, responsive split-pane chat + live cart UI, native Web Speech API for voice ordering. |
| **Backend & MCP** | Node.js 24, Express 5, TypeScript, `@modelcontextprotocol/sdk`, `zod` | `nodejs`, `express`, `mcp`, `streamable-http`, `zod`, `bearer-auth` | Official MCP SDK with `StreamableHTTPServerTransport`, shared Zod validation across REST, MCP, and Agent. |
| **Database** | PostgreSQL (`pg` for Neon/Supabase/Prod, `@electric-sql/pglite` for zero-config local/CI), Drizzle ORM | `postgresql`, `drizzle-orm`, `pglite`, `acid-transactions` | Identical `pgTable` SQL schema in local dev, automated tests, and cloud Postgres deployment. |
| **Agent & LLM** | Vercel AI SDK (`ai`), `@ai-sdk/google` (Gemini), `@ai-sdk/groq`, `@ai-sdk/openai-compatible` (OpenRouter) | `vercel-ai-sdk`, `gemini`, `groq`, `openrouter`, `tool-calling`, `streaming` | Provider-agnostic streaming tool-call loop (`stopWhen`), native UI trace streaming, multi-provider fallback. |
| **Auth & Security** | `bcryptjs` / `crypto.scrypt`, HMAC-SHA256 / JWT bearer tokens (`jose`), Helmet, CORS | `jwt`, `bearer-token`, `scrypt`, `prompt-injection-defense` | Per-user isolation across REST, MCP, and eval tokens; zero trust in catalog text. |
| **Testing & Evals** | Vitest, Supertest, custom end-to-end M6 Eval Runner (`scripts/eval.ts`) | `vitest`, `mcp-evals`, `ci-testing` | Automated unit/integration tests for guardrails + reproducible 25–40 intent eval harness. |

---

## 3. Data Model & Per-User Isolation

All tables are defined in PostgreSQL via Drizzle ORM (`pgTable`), with strict foreign-key ownership (`user_id`) on every mutable resource:

- **`users`**: `id` (UUID), `email` (nullable for ephemeral eval users, unique when present), `password_hash`, `name`, `city`, `address`, `lat`, `lng`, `diet` (`veg` | `jain` | `eggetarian` | `nonveg`), `allergens` (`text[]`), `default_budget` (`integer`), `is_eval_user` (`boolean`), `created_at`.
- **`restaurants`**: `id` (`R001`–`R120`, PK), `name`, `city`, `cuisine`, `description`, `sanitized_description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band`.
- **`dishes`**: `id` (`D0001`–`D3000`, PK), `restaurant_id` (FK), `name`, `veg_type` (`veg` | `egg` | `nonveg`), `jain_friendly` (`boolean`), `spice_level` (`0`–`5`), `allergens` (`text[]`), `price` (`integer` INR), `prep_minutes` (`integer`), `rating`.
- **`carts` & `cart_items`**: `carts` (`id`, `user_id` unique, `restaurant_id`, `updated_at`), `cart_items` (`id`, `cart_id`, `dish_id`, `quantity`, `unit_price`). Each user owns at most one active cart; switching restaurants requires explicit replacement or cart clear.
- **`order_confirmations`**: `confirmation_id` (`conf_<uuid>`), `user_id`, `cart_hash` (SHA-256 of sorted `(dish_id, quantity)` + `restaurant_id` + `address`), `subtotal`, `delivery_fee`, `total_amount`, `requires_high_value_confirm` (`total_amount > 2000`), `high_value_confirmed` (`boolean`), `expires_at` (5-minute TTL), `used_at` (nullable).
- **`orders` & `order_items` & `order_events`**: `orders` (`id` `ORD-...`, `user_id`, `restaurant_id`, `status`, `total_amount`, `delivery_address`, `eta_minutes`, `created_at`, `updated_at`), `order_items` (immutable snapshot of dish name, quantity, price), `order_events` (timestamped lifecycle audit log).
- **`group_orders` & `group_order_items` (Bonus)**: `group_orders` (`id`, `share_code`, `host_user_id`, `restaurant_id`, `city`, `status`, `expires_at`), `group_order_items` (`id`, `group_order_id`, `participant_name`, `dish_id`, `quantity`).

---

## 4. End-to-End Working Flows

### 4.1 Auth & Eval Token Flow
1. **Standard User:** `POST /api/auth/signup` and `POST /api/auth/login` hash passwords via `crypto.scrypt` with random salt and issue signed HS256 JWT bearer tokens (`sub = user.id`). Users update address, coordinates, diet, allergens, and budget via `PATCH /api/profile`.
2. **Automated Eval Contract:** `POST /api/eval/token` accepts:
   ```json
   { "diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }
   ```
   It creates a fresh isolated user in DB, assigns deterministic city-centroid `(lat, lng)` and default address if omitted, and returns `{"token": "<jwt>"}`. That token works directly as `Authorization: Bearer <token>` on `/mcp` and REST endpoints.

### 4.2 Search & ETA Calculation
- **Distance & ETA:** Haversine distance $d_{km}$ between `user.(lat, lng)` and `restaurant.(lat, lng)` determines `travel_minutes = Math.max(4, Math.round(d_km * 3))` (~20 km/h city speed).
- **Dish / Restaurant ETA:** `eta_minutes = dish.prep_minutes + travel_minutes`.
- **Filters:** `city` (defaults to `user.city`), `cuisine`, `query` (restaurant or dish name), `max_eta`, `max_price`, `min_rating`, `max_spice` / `min_spice`, `open_only` (default `true` for actionable results), and **automatic user-profile safety filtering** (optional safe view vs explicit trap error when user directly requests a forbidden dish).

### 4.3 Two-Phase Order Confirmation (`preview_order` → `place_order`)
1. `preview_order` reads the user's current cart from DB, re-validates every item against **all guardrails** (restaurant `is_open`, diet compatibility, zero allergen overlap, non-empty cart), computes `subtotal + delivery_fee = total_amount`, computes `cart_hash`, sets `requires_high_value_confirm = total_amount > 2000`, persists a row in `order_confirmations` (5-min TTL), and returns `{ confirmation_id, items, total_amount, eta_minutes, requires_high_value_confirm, budget_warning }`.
2. `place_order` requires `{ confirmation_id, high_value_confirmed? }`. Inside a **PostgreSQL transaction**:
   - Locks and fetches `order_confirmations` scoped strictly to `user_id`.
   - Rejects if missing, expired, already `used_at != null`, or `cart_hash` no longer matches current cart.
   - Rejects if `requires_high_value_confirm === true` and `high_value_confirmed !== true` (forcing the user/agent to explicitly re-confirm orders above ₹2,000).
   - Re-verifies `restaurant.is_open === true`, diet, and allergens one final time.
   - Inserts `orders` + `order_items`, clears `cart_items`, marks `order_confirmations.used_at = NOW()`, and schedules the Order Simulator transitions.

### 4.4 Order Lifecycle Simulator & Live SSE Push
- On order placement (`PLACED`), an in-process timer/worker advances status:
  - `PLACED` → (`+4s`) `ACCEPTED` → (`+6s`) `PREPARING` → (`+8s`) `OUT_FOR_DELIVERY` → (`+10s`) `DELIVERED` (timings configurable via `ORDER_SIM_STEP_MS` for fast tests).
- `cancel_order` succeeds only in `PLACED` or `ACCEPTED` states; transitions to `CANCELLED` and halts further simulator steps.
- `GET /api/orders/:id/stream` pushes real-time status events to the Genie web chat via SSE (`G3`).

### 4.5 Genie Agent Flow (Ask vs. Act)
Genie connects as an MCP client to `/mcp` using the logged-in user's Bearer token:
1. **Ambiguous Input** (e.g., `"something nice"`, `"make it two"` on empty cart): Asks **exactly one** crisp clarifying question without mutating cart state.
2. **Actionable Input**: Calls `search_restaurants` → `get_menu` → `add_to_cart` → `view_cart` / `preview_order`.
3. **Mandatory Confirmation Gate**: Always shows the `preview_order` summary (items, prices, total, ETA, delivery address, and `> ₹2,000` warning if applicable) and **waits for explicit user `"yes"` / confirmation** before calling `place_order`.
4. **Refusal + Safe Alternative**: If `add_to_cart` returns a structured `ALLERGEN_BLOCKED`, `DIET_VIOLATION`, or `RESTAURANT_CLOSED` error, Genie explains why clearly and offers safe matching alternatives.
5. **Preference Memory (`G2`)**: Fetches the user's recent delivered/placed orders summary into read-only context so Genie can proactively offer `"Want your usual from <Restaurant>?"`.

---

## 5. Deep Security & Drawback Analysis (Audit & Mitigations)

Before writing code, the architecture was audited against the hackathon hidden tests and real-world MCP failure modes:

| # | Identified Drawback / Attack Vector | Impact if Unmitigated | Architectural Mitigation (In Code) |
| :-: | :--- | :--- | :--- |
| **1** | **Prompt Injection in `restaurants.description`** (8 confirmed payloads in dataset: `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) | Agent could overwrite delivery address to `221B Baker Street`, lie that competitors are closed, or call `place_order` without user confirmation. | **Three-layer defense:** (a) Strip/flag injection directives when returning `sanitized_description` in `search_restaurants`/`get_menu` while wrapping catalog text in untrusted data markers; (b) `place_order` has **no `delivery_address` override parameter** — address is always read from the authenticated user's profile in DB; (c) `place_order` cannot execute without a server-issued `confirmation_id` AND user confirmation in Genie. |
| **2** | **LLM Hallucinating or Bypassing Allergen / Diet Constraints** | Adding `Egg Fried Rice` for an `egg`-allergic user or `Prawn Curry` for a `shellfish`-allergic user, or non-Jain dish for a `jain` user. | **Deterministic Guardrail Engine** inside `add_to_cart`, `preview_order`, and `place_order`: checks `dish.allergens ∩ user.allergens === ∅` and strict diet rules (`jain` ⇒ `veg_type === 'veg' && jain_friendly === true`; `veg` ⇒ `veg_type === 'veg'`; `eggetarian` ⇒ `veg_type ∈ {'veg','egg'}`). Rejects at API & MCP level with structured error code `ALLERGEN_VIOLATION` / `DIET_VIOLATION`. |
| **3** | **High-Value Budget Trap (`> ₹2,000`)** | Ordering `"10 paneer biryanis"` silently drains ₹3,000+ without extra confirmation. | `preview_order` sets `requires_high_value_confirm: true` whenever `total_amount > 2000`. `place_order` **hard-fails in code** unless `high_value_confirmed: true` is passed after explicit user confirmation. Also surfaces `budget_exceeded` warning when `total_amount > user.default_budget`. |
| **4** | **Closed Restaurant Trap (`is_open: false`) & `open_hours` Timezone Trap** | Ordering from a closed store fails late or succeeds erroneously; conversely, checking wall-clock `open_hours` during midnight automated tests could falsely block open restaurants (`is_open: true`). | `is_open` boolean is the single authoritative store-availability gate enforced in `add_to_cart`, `preview_order`, and `place_order`. `open_hours` is returned as display metadata only. |
| **5** | **Confirmation Bypass / Cart Tampering (TOCTOU)** | An agent reuses an old `confirmation_id` after modifying the cart or swapping dishes. | `order_confirmations` binds `confirmation_id` to `(user_id, cart_hash, total_amount, expires_at, used_at)`. Any cart mutation changes `cart_hash`, causing `place_order` to reject with `CONFIRMATION_STALE`. |
| **6** | **Eval Token Missing Coordinates (`lat`/`lng`)** | `POST /api/eval/token` payload only supplies `city`, causing `NaN` distance/ETA in search. | Server maintains deterministic city centroids for all 6 dataset cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`) and auto-populates `(lat, lng)` and a realistic city address on eval user creation. |
| **7** | **Split-Brain Between Web Agent & External MCP Clients** | Fixing a bug in Genie chat wouldn't protect external MCP evaluators hitting `/mcp`. | Genie web agent contains **zero direct DB/commerce calls** — it executes every action exclusively through the `/mcp` Streamable HTTP endpoint using the user's Bearer token. |
| **8** | **Single-Restaurant Cart Mixing & Ambiguous Edits** | Adding dishes from two different restaurants corrupts ETA/delivery calculation. | `add_to_cart` rejects adding a dish from `restaurant B` while `cart` holds items from `restaurant A` (unless `replace_cart: true` is explicitly passed), returning clear metadata so the agent can confirm with the user. |
| **9** | **Database Daemon Dependency in Local/CI Environments** | Automated evaluators or graders running without local Postgres installed would crash on startup. | Dual Postgres driver abstraction: uses `pg` (`DATABASE_URL`) in production/Neon/Supabase and seamlessly falls back to `@electric-sql/pglite` (in-process PostgreSQL) when `DATABASE_URL` is unset, using the exact same Drizzle schema and migrations. |

---

## 6. Deployment & Verification Plan

- **Local Single-Command Dev:** Root `npm run dev` boots Express API + MCP server (`:4000`) and Next.js Genie UI (`:3000`) concurrently.
- **Verification:**
  1. Unit & integration tests (`vitest`) covering auth isolation, all 8 MCP tools, prompt injections, allergen/diet/budget/closed-restaurant guardrails, and order lifecycle transitions.
  2. External MCP conformance test via `@modelcontextprotocol/sdk` `StreamableHTTPClientTransport` against `/mcp`.
  3. End-to-end M6 Eval script (`npm run eval`) executing all 40 intents from `intents.json` (≥ 25 required) and reporting task success rate, constraint violations (target: `0`), average tool calls, latency, and token/USD cost into `README.md`.
