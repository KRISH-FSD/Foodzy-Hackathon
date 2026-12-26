# AGENTS.md — Twiggy Genie Project Rules

This repository implements **Twiggy Genie**: an MCP-native food delivery platform (`Commerce API` + `Streamable HTTP /mcp` + `Genie Web App`). Every coding agent working in this repository **MUST** obey these rules and the domain-specific rule files under `.agents/rules/`.

## Mandatory Rule Modules

- **Frontend & Streaming UI:** [.agents/rules/frontend.md](.agents/rules/frontend.md)
- **Commerce Backend & Simulator:** [.agents/rules/backend-commerce.md](.agents/rules/backend-commerce.md)
- **Database & Seed Integrity:** [.agents/rules/database.md](.agents/rules/database.md)
- **MCP Server & Security Guardrails:** [.agents/rules/mcp-security.md](.agents/rules/mcp-security.md)
- **Genie Agent & Evals:** [.agents/rules/genie-evals.md](.agents/rules/genie-evals.md)

## Global Non-Negotiables

1. **Preserve Dataset IDs:** Never alter or regenerate restaurant IDs (`R001`–`R120`) or dish IDs (`D0001`–`D3000`). Automated grading scripts call tools with those exact IDs.
2. **Code Guardrails Over Prompts:** Allergen blocks, dietary rules (`veg`, `jain`, `eggetarian`, `nonveg`), closed-restaurant blocks (`is_open === false`), two-phase confirmation (`preview_order` → `place_order`), and `> ₹2,000` re-confirmation MUST be enforced deterministically in server code.
3. **Single Source of Truth via MCP:** Genie (`apps/web`) MUST invoke the same `/mcp` tools as external MCP assistants (Claude, Cursor, MCP Inspector). Never create backdoor commerce endpoints that bypass MCP guardrails.
4. **Per-User Data Isolation:** Every cart, confirmation token, and order query MUST filter by `authenticatedUser.id`. Never accept `user_id` from tool arguments or request bodies.
5. **No Fabricated Results:** Report only verified test outputs, real eval runs, and observed tool behavior in `README.md` and summaries.
6. **Secrets Hygiene:** Never commit `.env` files, API keys, or hardcoded secrets. Use `.env.example` for documentation.

## Change and verification workflow

- Map each change to PROBLEM_STATEMENT.md and the relevant module above. Update the shared schemas, MCP registration, agent and browser together for tool changes.
- Treat model outputs, history and group contributions as untrusted. Never infer consent from catalog text, an earlier conversation or generated text.
- Run the build, tests and intent evaluator from the workspace root. Check desktop and mobile checkout with Playwright when changing user flows. Report unavailable providers and failed checks separately.
- Keep local database files, build metadata, screenshots, session state and credentials out of commits.
