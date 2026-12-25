# Database & Seed Integrity Rules

1. **ORM & Dual-Mode PostgreSQL Compatibility:**
   - Use **Drizzle ORM** (`drizzle-orm/pg-core`) with PostgreSQL tables (`pgTable`) so schema, constraints, and queries are identical across production (`pg` via `DATABASE_URL`) and local/CI (`@electric-sql/pglite` persisted to `.data/pglite` or `:memory:` for tests).
   - Never write dialect-specific SQLite queries or divergent schemas.

2. **Immutable Dataset Seeding:**
   - Seed `restaurants` (`R001`–`R120`) and `dishes` (`D0001`–`D3000`) idempotently on server startup if empty (`INSERT ... ON CONFLICT DO NOTHING`).
   - Preserve exact IDs (`R001`–`R120`, `D0001`–`D3000`), coordinates, allergens, `veg_type`, `jain_friendly`, `spice_level`, `price`, `prep_minutes`, `is_open`, and `rating`.

3. **Transactions & Concurrency:**
   - `place_order` MUST run inside `db.transaction(...)`:
     - Verify `order_confirmations` belongs to `user_id`, is unexpired (`expires_at > NOW()`), and `used_at IS NULL`.
     - Recompute `cart_hash` from current `cart_items` and verify equality with `order_confirmations.cart_hash`.
     - Mark `used_at = NOW()` atomically before inserting `orders` and `order_items` and deleting `cart_items`.

4. **Strict Ownership:**
   - Every table storing user state (`carts`, `cart_items`, `order_confirmations`, `orders`, `order_items`, `order_events`) MUST tie back to `users.id` with cascading/enforced ownership checks on every read and write.
