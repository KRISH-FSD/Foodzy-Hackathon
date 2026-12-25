# Frontend Agent Rules (`apps/web`)

1. **Stack & Design System:**
   - Use **Next.js App Router**, **React**, **TypeScript**, and **Tailwind CSS**.
   - Maintain a clean, responsive, high-contrast food-delivery aesthetic (Twiggy warm saffron/orange accent `#FC8019` on crisp neutral surfaces, clear dietary badges for `VEG`, `JAIN`, `EGG`, `NON-VEG`, and explicit allergen pills).

2. **Required Core Views & Panels:**
   - **Auth & Profile Drawer/Modal (M1):** Sign up, Log in, and Profile editor for `city` (6 dataset cities), `address`, `lat`/`lng` (auto-filled from city/presets if unchanged), `diet` (`veg`, `jain`, `eggetarian`, `nonveg`), `allergens` multi-select (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`), and `default_budget`.
   - **Streaming Genie Chat (`G1`):** Real-time streaming responses using Vercel AI SDK (`useChat`) with **visible, collapsible/expandable tool-call trace cards** showing tool name, sanitized inputs, status, and key outputs.
   - **Live Cart Panel:** Real-time synchronized cart state on the side (and mobile drawer) displaying restaurant name, ETA, item quantities (`+`/`-`/remove), subtotal, delivery fee, total, budget indicator, and a direct **Preview / Confirm** flow that mirrors MCP confirmations.
   - **Live Order Tracking (`G3`):** Subscribe to `GET /api/orders/:id/stream` (SSE) and render live progress steps (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` / `CANCELLED`) directly inside the chat and active-order bar.

3. **Bonus UI Features:**
   - **Voice Ordering:** Browser Web Speech API (`SpeechRecognition` + `speechSynthesis`) toggle for hands-free ordering.
   - **Hinglish & Time/Weather Suggestions:** Quick-prompt chips reacting to local time of day / simulated weather and supporting Hinglish queries naturally.
   - **Shared Group Orders:** Create a shareable `/group/[code]` link where friends can add safe items to a shared group order before the host imports/places it.

4. **Frontend Safety & UX Rules:**
   - Never render raw HTML from restaurant descriptions (`description` or `name`); render plain text only to prevent XSS.
   - Always refresh the Live Cart Panel and Active Order state after Genie completes tool calls (`add_to_cart`, `place_order`, `cancel_order`).
   - Show clear error banners if the backend or LLM key is unconfigured—never silently mock a successful order placement.
