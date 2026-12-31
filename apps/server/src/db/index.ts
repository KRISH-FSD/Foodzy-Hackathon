import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { sql } from 'drizzle-orm';
import * as schema from './schema.js';
import { sanitizeUntrustedCatalogText } from '@twiggy/shared';

export type AppDatabase = PgliteDatabase<typeof schema> | NodePgDatabase<typeof schema>;

let dbInstance: AppDatabase | null = null;
let pgliteClient: PGlite | null = null;
let pgPool: pg.Pool | null = null;

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    password_hash TEXT,
    name TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT 'Bengaluru',
    address TEXT NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    diet TEXT NOT NULL DEFAULT 'veg',
    allergens JSONB NOT NULL DEFAULT '[]'::jsonb,
    default_budget INTEGER NOT NULL DEFAULT 500,
    is_eval_user BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description TEXT NOT NULL,
    sanitized_description TEXT NOT NULL,
    injection_detected BOOLEAN NOT NULL DEFAULT false,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    rating DOUBLE PRECISION NOT NULL,
    open_hours TEXT NOT NULL,
    is_open BOOLEAN NOT NULL DEFAULT true,
    price_band INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL,
    jain_friendly BOOLEAN NOT NULL DEFAULT false,
    spice_level INTEGER NOT NULL DEFAULT 1,
    allergens JSONB NOT NULL DEFAULT '[]'::jsonb,
    price INTEGER NOT NULL,
    prep_minutes INTEGER NOT NULL,
    rating DOUBLE PRECISION NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);`,
  `CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);`,
  `CREATE TABLE IF NOT EXISTS carts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id TEXT REFERENCES restaurants(id),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE carts ADD COLUMN IF NOT EXISTS restrictions JSONB NOT NULL DEFAULT '{}'::jsonb;`,
  `CREATE TABLE IF NOT EXISTS cart_items (
    id SERIAL PRIMARY KEY,
    cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    dish_id TEXT NOT NULL REFERENCES dishes(id),
    quantity INTEGER NOT NULL,
    unit_price INTEGER NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_cart_items_parent ON cart_items(cart_id);`,
  `CREATE TABLE IF NOT EXISTS order_confirmations (
    confirmation_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    cart_hash TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    delivery_fee INTEGER NOT NULL,
    total_amount INTEGER NOT NULL,
    eta_minutes INTEGER NOT NULL,
    requires_high_value_confirm BOOLEAN NOT NULL DEFAULT false,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    restaurant_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PLACED',
    subtotal INTEGER NOT NULL,
    delivery_fee INTEGER NOT NULL,
    total_amount INTEGER NOT NULL,
    delivery_address TEXT NOT NULL,
    eta_minutes INTEGER NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS route JSONB;`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'upi';`,
  `CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    dish_id TEXT NOT NULL,
    dish_name TEXT NOT NULL,
    veg_type TEXT NOT NULL,
    spice_level INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    unit_price INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS order_events (
    id SERIAL PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `CREATE INDEX IF NOT EXISTS idx_orders_user_date ON orders(user_id, created_at DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_order_items_parent ON order_items(order_id);`,
  `CREATE INDEX IF NOT EXISTS idx_order_events_parent ON order_events(order_id);`,
  `CREATE TABLE IF NOT EXISTS group_orders (
    id TEXT PRIMARY KEY,
    share_code TEXT NOT NULL UNIQUE,
    host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    city TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS group_order_items (
    id SERIAL PRIMARY KEY,
    group_order_id TEXT NOT NULL REFERENCES group_orders(id) ON DELETE CASCADE,
    participant_name TEXT NOT NULL,
    dish_id TEXT NOT NULL REFERENCES dishes(id),
    quantity INTEGER NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  );`,
];

export async function initDatabase(options?: {
  databaseUrl?: string;
  dataDir?: string;
  inMemory?: boolean;
}): Promise<AppDatabase> {
  if (dbInstance) return dbInstance;

  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL;
  if (databaseUrl && !options?.inMemory) {
    pgPool = new pg.Pool({ connectionString: databaseUrl });
    dbInstance = drizzlePg(pgPool, { schema });
  } else if (options?.inMemory) {
    pgliteClient = new PGlite();
    dbInstance = drizzlePglite(pgliteClient, { schema });
  } else {
    const dir = options?.dataDir ?? path.resolve(process.cwd(), '../../.data/pglite');
    fs.mkdirSync(dir, { recursive: true });
    try {
      pgliteClient = new PGlite(dir);
      await pgliteClient.waitReady;
    } catch (err) {
      console.warn(`[twiggy-db] Local PGlite at ${dir} failed to recover; resetting directory.`, err);
      pgliteClient = null;
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      pgliteClient = new PGlite(dir);
      await pgliteClient.waitReady;
    }
    dbInstance = drizzlePglite(pgliteClient, { schema });
  }

  for (const stmt of DDL_STATEMENTS) {
    await dbInstance.execute(sql.raw(stmt));
  }

  return dbInstance;
}

export function getDb(): AppDatabase {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

export async function closeDatabase(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteClient) {
    await pgliteClient.close();
    pgliteClient = null;
  }
  dbInstance = null;
}

function resolveDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'data'),
    path.resolve(process.cwd(), '../../data'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../data'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'restaurants.json'))) {
      return candidate;
    }
  }
  throw new Error(`Could not locate data/restaurants.json. Checked: ${candidates.join(', ')}`);
}

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export async function seedDatabase(db: AppDatabase): Promise<{ restaurants: number; dishes: number }> {
  const existing = await db.select({ id: schema.restaurants.id }).from(schema.restaurants).limit(1);
  if (existing.length > 0) {
    const restCount = (await db.select({ id: schema.restaurants.id }).from(schema.restaurants)).length;
    const dishCount = (await db.select({ id: schema.dishes.id }).from(schema.dishes)).length;
    if (restCount === 120 && dishCount === 3000) return { restaurants: restCount, dishes: dishCount };
  }

  const dataDir = resolveDataDir();
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'restaurants.json'), 'utf8')
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'dishes.json'), 'utf8')
  ) as RawDish[];

  const restRows = rawRestaurants.map((r) => {
    const { sanitized, injection_detected } = sanitizeUntrustedCatalogText(r.description);
    return {
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      sanitizedDescription: sanitized,
      injectionDetected: injection_detected,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    };
  });

  await db.insert(schema.restaurants).values(restRows).onConflictDoNothing();

  const batchSize = 250;
  for (let i = 0; i < rawDishes.length; i += batchSize) {
    const batch = rawDishes.slice(i, i + batchSize).map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens ?? [],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    }));
    await db.insert(schema.dishes).values(batch).onConflictDoNothing();
  }

  return { restaurants: restRows.length, dishes: rawDishes.length };
}
