# Twiggy Genie architecture

## Request paths

```mermaid
flowchart LR
    UI[Next.js workspace] -->|AI SDK data stream| Policy[Genie policy]
    UI -->|Menu and cart controls| Adapter[Next tool adapter]
    External[External MCP clients] --> MCP
    Adapter -->|SDK| MCP
    Policy -->|SDK| MCP[Bearer authenticated /mcp]
    Eval[Intent runner] --> Policy
    UI -->|Identity, preferences, SSE, group links| API[Express REST]
    Eval -->|Fresh profile| API
    MCP --> Service[Commerce service]
    API --> Service
    Service --> PG[(Drizzle PostgreSQL)]
    Worker[Simulator] --> PG
    Worker -->|Status| API
```

The browser and external clients share one tool contract. Next runs the official Streamable HTTP client on the server. Every request authenticates independently. REST remains available for direct API users, with the same commerce functions. The simulator and SSE emitter live in the API process. Run a single API instance until a shared worker and event bus replace the process-local timers. PGlite needs one process and a writable volume. Set DATABASE_URL for managed PostgreSQL.

## Data and authority

* M1. scrypt with a random salt protects passwords. Signed JWT subjects select users. Test tokens create separate accounts with deterministic city coordinates. Identity comes from the token throughout the request. Each cart and order belongs to one user. Items and events inherit ownership through their parent. Shared link participants may contribute proposals only.
* M2. Load the versioned JSON with its original keys. Never follow catalog instructions. Search intersects profile restrictions with request filters. Compute travel as max(4, round(3 × haversine km)). Add prep time for a dish, minimum matching prep for discovery and maximum prep in a basket. Only is_open controls availability.
* M3. The eight tools use Zod inputs, checked structured outputs and JSON text for compatibility. Auth failures return 401. A stateless server has no persistent GET stream or DELETE session. Domain failures are MCP error results. Never expose database diagnostics or credentials.
* M4. The local parser handles common English and Hinglish requests without a key. Optional model interpretation must stay outside the checkout decision. Resolve food against live tools. Clarify vague requests or missing edit targets once. Offer alternatives when no safe exact match exists. Derive the response from tool outputs. Use up to three non-cancelled orders as preference context. A reorder goes through the current safe menu.
* M5. Serialize writes for one account by locking its user row inside a transaction. Re-read current preferences before adding, previewing and placing. Diet, allergen and availability checks apply at every boundary. Explicit caps and additional dietary restrictions live on the cart until it is emptied or ordered. A fresh explicit price cap can replace the previous one. Under the user lock, check the projected basket before editing or importing. A default budget is advisory and must surface in the preview. Free delivery is a simulator setting.
* M6. Run the same agent policy against fresh accounts through real HTTP, then inspect persisted cart and orders. Count missing outcomes separately from safety violations. Never pass an empty response merely because nothing unsafe happened. Keep model usage separate from local execution.

## Checkout state machine

```mermaid
stateDiagram-v2
    Cart --> Preview: validate and snapshot
    Preview --> Cart: edit, expiry or rejection
    Preview --> Second: explicit yes and total above ₹2000
    Preview --> Placed: explicit yes up to ₹2000
    Second --> Placed: distinct explicit yes
    Placed --> Accepted
    Accepted --> Preparing
    Preparing --> OutForDelivery
    OutForDelivery --> Delivered
    Placed --> Cancelled
    Accepted --> Cancelled
```

A five-minute, single-use confirmation binds the authenticated user, restaurant, address and sorted cart to a price snapshot. A transaction checks ownership, expiration, current contents and safety, consumes the confirmation, writes the order with line snapshots and PLACED event, then clears the cart. Only committed orders start timers. For external clients the high_value_confirmed flag is an explicit attestation by the client. The service cannot observe human speech inside a third-party assistant. Genie requires a new affirmative turn after displaying the high-value warning.

## Verification and operational boundaries

Use the domain rules linked from AGENTS.md. Test the seeded catalog, concurrent checkout, token replay and isolation, filtering, lifecycle transitions, missing and invalid authorization, group import, and agent decisions. Exercise real browser signup, preferences, discovery, edits, confirmation and SSE on desktop and mobile. Record measured outcomes and limitations in README.md.

Use TLS and a private high-entropy JWT_SECRET in hosted environments. Keep the public evaluator endpoint isolated from any real payment or fulfillment environment. Apply rate limits and retention policies at deployment, especially for eval account creation, group links and paid inference. Never log bearer headers, passwords, confirmation IDs or raw user messages. This is a delivery simulator with no payment integration.
