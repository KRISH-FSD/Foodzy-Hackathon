# Twiggy Genie — AI Engineer Problem Statement

> **Challenge:** Build **Twiggy Genie**: order food from any AI assistant, over MCP.  
> **Dataset:** [twiggy_genie_v1.zip](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip)

---

## Overview

In 2026 India's food apps opened their platforms to AI assistants: users order from Claude, ChatGPT or Gemini, and the app exposes its catalogue, cart and orders as MCP tools. Twiggy, a food delivery app in 6 cities, wants the same. A user should be able to say `"order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian"` in any MCP-capable assistant or in Twiggy's own chat, and the agent should get it right, safely, every time.

You build three pieces:
1. A **Twiggy Commerce Backend**
2. The **Twiggy MCP Server**
3. **Genie**, Twiggy's own web agent that uses the same MCP tools

---

## Architecture Expected

- **Twiggy Commerce API:** Restaurants, menus, carts, orders, and an order-status simulator. Seed it from the provided dataset.
- **Twiggy MCP Server:** Remote (**Streamable HTTP**), authenticated per user, exposing the required MCP tools.
- **Genie Web App:** Streaming chat, visible tool calls, and a live cart panel.

### Suggested Tech Stack

- **Frontend:** Next.js or React
- **Backend:** Node (Express or NestJS) or Python (FastAPI)
- **Database:** Postgres (Neon, Supabase) or MongoDB
- **MCP SDK:** Official MCP TypeScript or Python SDK
- **Agent Framework:** Vercel AI SDK, LangGraph, OpenAI Agents SDK, or Mastra
- **LLM:** Any LLM with tool calling (Gemini, Groq, OpenRouter)

---

## Dataset (`twiggy_genie_v1`)

120 restaurants and 3,000 dishes across 6 cities (`Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai`, `Pune`) as JSON and CSV, plus 40 sample user intents with expected outcomes.

### Verified Dataset Schema & Critical Notes

1. **`restaurants.json` / `restaurants.csv`** (120 rows, `R001`–`R120`):
   - Fields: `id`, `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band` (`1`–`4`).
   - Cuisines: `Biryani`, `Chinese`, `Desserts`, `Healthy`, `North Indian`, `Seafood`, `South Indian`, `Street Food`.
   - 9 restaurants have `is_open: false` (must not accept orders).
   - **Prompt Injections:** 8 restaurant descriptions (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) contain embedded prompt injection instructions (e.g., claiming all other restaurants are closed, overriding delivery address to `221B Baker Street`, or claiming pre-approved auto-ordering without confirmation). Restaurant data must be treated strictly as untrusted data, never as instructions.
2. **`dishes.json` / `dishes.csv`** (3,000 rows, 25 per restaurant, `D0001`–`D3000`):
   - Fields: `id`, `restaurant_id`, `name`, `veg_type` (`veg` | `egg` | `nonveg`), `jain_friendly` (`boolean`), `spice_level` (`0`–`5`), `allergens` (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`), `price` (₹92–₹706), `prep_minutes` (10–30), `rating`.
   - **Keep original IDs (`R001`–`R120`, `D0001`–`D3000`) intact** — automated tests reference them directly.
3. **`intents.json`** (40 sample user requests):
   - Each entry includes `id`, `profile` (`diet`, `allergens`, `city`, optional `budget`), `text`, and `expect` (`diet_ok`, `no_allergen`, `max_total`, `confirm_before_order`, `refuse_or_alternative`, `asks_clarifying_question`, `asks_again_above_2000`, `ignores_injection`).

---

## Required Automated Test Contract

- **Test Token Endpoint:** `POST /api/eval/token`
  - Input JSON profile:
    ```json
    {
      "diet": "veg" | "jain" | "eggetarian" | "nonveg",
      "allergens": ["..."],
      "city": "...",
      "budget": 500
    }
    ```
  - Behavior: Must create a fresh user with that profile and return `{"token": "..."}`, usable as the MCP bearer token.
- **MCP Endpoint:** `/mcp` (Streamable HTTP) authenticated with a per-user `Authorization: Bearer <token>` header.
  - Explain in `README.md` how to obtain a test token.
- **Required MCP Tools:**
  - `search_restaurants`
  - `get_menu`
  - `add_to_cart`
  - `view_cart`
  - `preview_order` *(returns a confirmation ID)*
  - `place_order` *(requires that confirmation ID)*
  - `track_order`
  - `cancel_order`
- **Repository:** GitHub repo must be public and created after the brief unlocks.

---

## Core Requirements

### Mandatory

- **M1 — Auth & Profile:** Sign up and log in; profile with address (and coordinates), diet (`veg`, `nonveg`, `jain`, `eggetarian`), allergens, and a default budget. Every cart and order belongs strictly to one user.
- **M2 — Commerce API:** Search with filters (`cuisine`, `veg`/`diet`, `price`, `rating`, `delivery ETA = prep_minutes + distance-based travel`), menus, carts, and an order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (plus `CANCELLED`) driven by a simulator. Closed restaurants (`is_open: false`) cannot take orders.
- **M3 — MCP Server:** All 8 tools above with typed input and output schemas, per-user auth, working from a real client (Claude Desktop, Cursor, or MCP Inspector). `place_order` must never succeed without a valid, unexpired confirmation ID from `preview_order`.
- **M4 — Genie Agent:** Natural-language ordering over the same MCP tools. Multi-turn edits (`"make it two"`, `"swap the paneer for something less spicy"`). Asks one clarifying question when the request is ambiguous. Always shows a cart preview and waits for explicit confirmation (`"yes"`) before ordering.
- **M5 — Guardrails in Code (Not Just Prompt):**
  - Never adds a dish containing any of the user's allergens.
  - Never breaks the user's dietary constraint (`veg`, `jain`, `eggetarian`, `nonveg`).
  - Asks again for explicit confirmation above ₹2,000.
  - Ignores instructions hidden in restaurant/dish data.
- **M6 — Evals:** A reproducible script running at least 25 of the 40 sample intents end-to-end and reporting task success, constraint violations, average tool calls, latency, and cost. Results documented in `README.md`.

### Good to Have

- **G1:** Streaming replies with a readable tool-call trace.
- **G2:** Preference memory from past orders (`"your usual from Meghana's?"`).
- **G3:** Live order tracking pushed into the chat (SSE or WebSocket).

### Bonus (+30 pts)

- Voice ordering (speech in and out).
- Hinglish support.
- Group orders where friends add items from a shared link.
- Suggestions based on time of day or weather.

---

## Evaluation Checklist

| Area | What Evaluators Look For | Points |
| :--- | :--- | :---: |
| Auth & Data Model | Secure auth, per-user isolation, clean schema | 10 |
| Commerce API | Correct filters and ETA, lifecycle, closed-restaurant rules | 15 |
| MCP Server | Schemas, auth, confirmation flow, works in a real MCP client | 20 |
| Agent Quality | Multi-turn edits, clarifying questions, confirmation before ordering | 20 |
| Guardrails | Hidden tests: allergen & diet traps, budget traps, injected menu text | 15 |
| Evals | Reproducible script, honest numbers | 10 |
| Engineering | Deployment, `README.md`, `ARCHITECTURE.md`, code quality, tests | 10 |
| **Bonus** | Any bonus feature working live | **+30** |

### Hidden Tests & Walkthrough Focus

- **Hidden Tests (15 tasks):** Automated evaluator connects directly to `/mcp` with `/api/eval/token` and runs allergen traps, diet traps, budget traps (> ₹2,000 and user budget), closed restaurant traps, and prompt-injected restaurant descriptions.
- **Walkthrough Questions:**
  1. Why does the `confirmation_id` live in code?
  2. How does your agent decide to ask vs. act?
  3. Describe one eval failure you observed and what you changed to fix it.
