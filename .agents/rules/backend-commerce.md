# Backend & Commerce API Agent Rules (`apps/server`)

1. **Required Automated Contract:**
   - `POST /api/eval/token` MUST accept `{ diet, allergens, city, budget? }`, create a fresh isolated user in the database with deterministic city-centroid `(lat, lng)` and address, and return `200 OK` with `{ "token": "<bearer_jwt>", "user": { ... } }`.
   - `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/profile` MUST validate input with Zod and never expose `password_hash`.

2. **Commerce Search & ETA Rules (M2):**
   - `GET /api/restaurants` and `search_restaurants` MUST support filtering by `city`, `cuisine`, `query`, `diet`, `max_price`, `min_rating`, `max_eta`, `spice_level`, and `open_only`.
   - **ETA Formula:** `travel_minutes = Math.max(4, Math.round(haversineKm(user, restaurant) * 3))` and `eta_minutes = dish.prep_minutes + travel_minutes` (for restaurant search, use minimum/average prep time + travel time).
   - **Store Availability:** `restaurant.is_open === false` MUST block `add_to_cart`, `preview_order`, and `place_order` with HTTP `409` / structured error `RESTAURANT_CLOSED`. Do **not** reject `is_open === true` restaurants based on wall-clock time against `open_hours` so automated evaluators work 24/7.

3. **Order Lifecycle & Simulator (M2 & G3):**
   - Valid lifecycle states: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, plus `CANCELLED` (allowed only from `PLACED` or `ACCEPTED`).
   - Simulator automatically progresses placed orders on configurable intervals (`ORDER_SIM_STEP_MS`, default `5000`ms) and broadcasts updates over SSE (`GET /api/orders/:id/stream`) with auth verification (`?token=` or `Authorization: Bearer`).

4. **Shared Domain Logic:**
   - All commerce logic lives in `apps/server/src/services/commerce.ts` and `apps/server/src/services/guardrails.ts`. Both REST routes and MCP tools MUST invoke these shared services so behavior is 100% identical.
