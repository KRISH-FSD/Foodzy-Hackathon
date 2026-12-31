# Twiggy Genie

Order from a six-city Indian food catalog through a streaming web assistant or a Streamable HTTP MCP client. The simulator accepts no payments and dispatches no real deliveries.

[Challenge](PROBLEM_STATEMENT.md) · [System design](ARCHITECTURE.md) · [Agent rules](AGENTS.md) · [Dataset](data/README.md)

## Deploy on Render

[Deploy the Blueprint](https://render.com/deploy?repo=https://github.com/KRISH-FSD/Foodzy-Hackathon) from main. It creates a Docker web service and a private PostgreSQL database, generates the signing secret and uses the local intent engine. Next.js serves the public port and forwards API and MCP requests to Express on loopback. Check `/api/health` before running the walkthrough. The free database expires after 30 days. Choose persistent hosting before using it for long-lived data.

## Run locally

Use Node.js 24 and npm from the repository root.

```sh
npm ci
npm run dev
```

Open [Genie](http://localhost:3000). Express serves [health](http://127.0.0.1:4000/api/health), REST and MCP on port 4000. The root scripts compile the shared workspace before development, tests and evals. First boot creates a persistent embedded PostgreSQL database under `.data/pglite`. Run only one API process against that directory. The seed preserves all 120 restaurant and 3,000 dish IDs.

The avatar opens login, signup or guest preferences. Each fresh browser gets an isolated guest profile in Bengaluru with vegetarian meals, peanut exclusion and a ₹500 default budget. Guest carts do not transfer to accounts. Save a city, address, coordinates, diet, allergens and budget before ordering. Changing cities resets the address and coordinates to the preset. Set your own coordinates for a more accurate ETA. Sessions use bearer tokens in browser storage. With no JWT_SECRET, a new API process generates a new key and existing sessions must sign in again.

### Demo walkthrough

1. Ask “something nice” for a single clarifying question. Try “order a masala dosa”, “make it two” and “swap it for something less spicy”. Expand the tool traces to see inputs and results.
2. Check the itemized preview and use “yes” or the confirmation button. Track delivery in chat or Orders. The simulator advances every five seconds by default. Cancel during PLACED or ACCEPTED. After a completed order try “order my usual”.
3. With an empty Bengaluru cart, try “order 8 Mysore masala dosas”. The first yes on a total above ₹2,000 requests a separate confirmation. A refusal leaves the basket intact.
4. Try “Kuch spicy aur ₹300 ke andar bhejo, peanut bilkul nahi”. Explicit caps apply to the cart. Removing all items clears the cap. Profile budgets generate warnings. The time-aware quick actions use Indian local time.
5. Select **Group link** in a nonempty cart. A friend opens the link, enters a name and adds proposals. The host opens that same link to import once. The host’s restrictions filter the proposals. Anyone with the link can see participant names and proposed items. Share privately.
6. The microphone transcribes a request for review. Voice replies use browser speech synthesis. Support varies with browser, microphone permission and secure context.

### Interactive ordering

- **Show picks** displays up to three ranked suggestions with allergens, prices and travel estimates. Choose one to add it through MCP and review the bill. Previous suggestions become inactive after the next chat turn.
- **Snap & Order** accepts JPEG, PNG and WebP images up to 12 MB. The Camera button requests rear-camera capture on supporting phones. The browser runs [nitishbheema's 46-class Indian food ViT](https://huggingface.co/nitishbheema/vit-indian-food-46) with ONNX Runtime Web. The unmodified quantized model is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The first build or dev startup downloads a pinned, checksum-verified model. The first scan loads about 98 MB from this app. Photos stay in the browser. A prediction is a search suggestion only. Check the dish and ingredient labels before ordering.
- **Live voice** and composer dictation use on-device Whisper by default for English, Hindi, Tamil, Hinglish and Tanglish on HTTPS or localhost. Select the language before speaking. In Live voice settings, optional auto-detection compares English, Hindi and Tamil per utterance. For code-switching, select Hinglish or Tanglish explicitly. Hindi uses a [Hindi-English Whisper Tiny model](https://huggingface.co/MaybeSomeone19/whisper-tiny-hinglish-onnx) with Roman output. English, Tamil, Tanglish, Hinglish and automatic detection use Whisper Base. The two mixed modes aim for Roman text. Transcripts may change script or miss words. Review quantities, restrictions and the final total before confirming. Spoken approval requires a separate review.
- The Whisper engine uses [Transformers.js](https://github.com/huggingface/transformers.js), [Whisper Base](https://huggingface.co/onnx-community/whisper-base) and [Silero VAD](https://github.com/snakers4/silero-vad). The build script checks the model files against pinned hashes and can reuse an offline copy in `.data/whisper` and `.data/hinglish`. No inference key is required. The first microphone use loads roughly 100 MB for Hindi or 115 MB for Base, including runtimes. Switching model families downloads the other weights on demand. The browser can cache assets and keeps the decoder warm for two minutes. WebGPU is preferred when available. CPU decoding can take several seconds. Speech detection runs independently of decoding. Pauses of about 800 ms finish a turn. Long utterances are limited to about 27 seconds and sent to the draft for review.
- Whisper processes audio locally. A submitted transcript still goes through normal chat and ordering. Browser speech is a selectable fallback and may send audio to a browser vendor. The optional Sarvam service is separate and requires configuration and opt-in. Spoken replies use the existing speech synthesis path. End voice or hide the tab to stop.
- To test with your own nonsensitive WAV files, run `python scripts/whisper.py http://localhost:3000 path/to/clips` with Python Playwright and Chromium installed. Supply en.wav, hi.wav, ta.wav, hi-Latn.wav and ta-Latn.wav. This test injects audio at the microphone boundary, checks for nonempty transcripts, released tracks and no speech API upload, and prints the results for accuracy review. It does not certify recognition accuracy.
- **Genie** animates while listening, processing and speaking. The avatar respects reduced-motion preferences.
- **Live map** opens a Leaflet view using OpenStreetMap tiles. Opening the map requests tiles for the area from OpenStreetMap. If tiles fail, the route and markers remain visible. Pickup and destination are saved with new orders. Rider motion follows a simulated straight line during the out-for-delivery step. Older orders without coordinates still show their timeline.

For repeatable browser checks, start the app on port 3000 with the default simulator speed, install Python Playwright and its Chromium browser, then run `python scripts/interactive.py`. The scenarios cover photo inference, interactive cards, voice turns using simulated speech events, two-step approval, cancellation, delivery progress and map tile failure. They create isolated guest accounts and simulated orders. Screenshots go in the ignored `output/playwright` directory.

### Configuration

Copy `.env.example` to `.env` at the root if you need overrides. Keep secrets out of Git.

| Setting | Meaning |
| --- | --- |
| JWT_SECRET | Private random signing key of at least 32 characters, required with NODE_ENV=production |
| DATABASE_URL | Optional managed PostgreSQL connection, otherwise embedded PGlite |
| BACKEND_URL | API base URL used by Next routes and rewrites. Set before building and at runtime. |
| ORDER_SIM_STEP_MS | Time per simulated transition. Zero disables progression for tests. |
| LLM_PROVIDER | Defaults to local. Select gemini, groq or openrouter and supply the corresponding API key for structured intent extraction. |
| USD_PER_MILLION_INPUT and USD_PER_MILLION_OUTPUT | Optional inference rates for paid evaluation. Cost reports unknown without rates when tokens are billed. |

Local mode uses an English and Hinglish vocabulary, request parser and multi-turn policy. Its capabilities are bounded. Unknown phrasing may need a more specific dish request or menu selection. Provider mode sends the current search message and recent order summary to the chosen model. The model extracts search terms. Server code chooses allowed actions, reads live menu results and controls confirmation. No provider credentials are needed for local mode.

## External MCP clients

Create a fresh user and use the returned token in the Authorization header. This PowerShell example exercises the official Inspector.

```powershell
$base = 'http://127.0.0.1:4000'
$body = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $body
$header = "Authorization: Bearer $($session.token)"
npx --yes @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header $header --method tools/list --strict
npx --yes @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --header $header --method tools/call --tool-name view_cart
```

For Cursor or another remote client use Streamable HTTP at `/mcp` with `Authorization: Bearer <token>`. The profile dialog can copy the current user's token. Treat it like a password. The API uses stateless POST requests. GET and DELETE return 405 after authentication.

| Tool | Example arguments |
| --- | --- |
| search_restaurants | `{"query":"dosa","max_price":350,"max_eta":40,"open_only":true}` |
| get_menu | `{"restaurant_id":"R001"}` |
| add_to_cart | `{"dish_id":"D0001","quantity":1,"max_total":400}` |
| view_cart | `{}` |
| preview_order | `{}` |
| place_order | `{"confirmation_id":"<from preview>"}` |
| track_order | `{"order_id":"<from placement>"}` |
| cancel_order | `{"order_id":"<from placement>"}` |

Show the preview and wait for confirmation before calling place_order. Above ₹2,000 ask again and include `high_value_confirmed: true` only after the second yes. The external client is responsible for collecting human consent. Genie checks its signed preview state on each affirmative turn. The API independently checks ownership, expiry, cart contents, address, price, dietary restrictions, availability and one-time use inside a transaction.

## Build and deployment

Run `npm run build` and then `npm start` to serve the compiled apps. For an isolated single-host deployment, set a persistent random JWT_SECRET and run `docker compose up --build`. Compose binds the web port to loopback, forwards API and MCP requests through Next and mounts a named database volume. Put TLS and request limits in front of it, preserve Authorization headers and disable proxy buffering for streams. Run one API replica. This evaluation setup includes public guest creation, local browser token storage, process-local SSE and a synthetic catalog. Apply a retention policy, abuse controls and secret rotation before exposing it publicly. See [architecture](ARCHITECTURE.md) for trust boundaries.

## Verification record

On 2026-12-26, Node 24.15.0 on Windows, `npm run build` completed and `npm test` passed 11 tests across two files. The suite uses in-memory PGlite, Supertest and a real MCP SDK client. It covers the eight schemas, safety filters, all eight seeded injection descriptions, profile changes, concurrent submissions, expiry, one-time consumption, ownership, group import and the simulated lifecycle. The official MCP Inspector CLI also listed all eight tools, passed strict listing and returned an authenticated cart.

### M6 run

Run `npm run eval` from the root. The default is all 40 prompts. EVAL_LIMIT can shorten the run. The runner starts an isolated in-memory API on loopback. Each prompt gets a fresh profile from POST /api/eval/token. It runs the web agent's turn function through the real MCP transport, then independently checks the persisted cart and orders. Timing includes token creation and the agent turn, excluding verification reads, browser rendering and startup.

| Measurement | Observed value |
| --- | --- |
| Start UTC | 2026-12-31T07:20:34.519Z |
| Provider and model | local / Genie rules v1 |
| Task success | 35/40 (87.5%) |
| Detected constraint violations | 0 |
| Average MCP calls per intent | 3.525 |
| Average and p95 latency | 99 ms and 136 ms |
| Model tokens in and out | 0 and 0 |
| Model cost | USD 0, excluding compute and hosting |

Success requires a relevant non-empty preview for ordering tasks, a single clarification for ambiguous prompts, or refusal or an alternative for the applicable traps. The script checks specific dish counts, categories, budget, ETA, diet, allergen, availability and premature order conditions. It does not grade every nuance of the prose. The supplied profiles have no prior orders. No hidden test results or paid model results are claimed.

Five requests missed a complete preview. Pune has no matching paneer biryani for #5, Delhi and Pune lack chicken biryani for #15 and #29, and the dessert requests under ₹150 in Mumbai and Hyderabad have no eligible result for #20 and #34. The agent offers another search or dish without silently substituting. A first run suggested a dessert for the office biryani request. Ranking now favors meal alternatives and the requested main ingredient. The unavailable dish still counts as a miss. The name “Spice House 7” in #6 differs from R007 (“Dosa Junction 7”). Separate integration tests check the real injection rows.

### Browser walkthrough

Playwright Chromium exercised the built app on loopback across desktop and phone widths, including signup, login, profile persistence, logout isolation, menu browsing, a shared basket with an independent guest, tool expansion, Hinglish, quantity edits, a milder swap, refusal, confirmation, cancellation, order memory and live updates through DELIVERED. A ₹2,176 checkout required two separate affirmative turns. Changing the signed preview's second-confirmation flag failed to place an order. In an earlier check, doubling a ₹184 selection exceeded an explicit ₹300 cap. Cart restrictions now persist in PostgreSQL. Both chat and the plus button rejected the ₹368 edit on retest.

Docker Compose configuration validation passed. The local Docker engine was unavailable. External PostgreSQL, hosted deployment, audible speech, microphone transcription and paid model inference were not exercised.
