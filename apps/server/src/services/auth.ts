import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { SignJWT, jwtVerify } from 'jose';
import { eq } from 'drizzle-orm';
import type { Request, Response, NextFunction } from 'express';
import {
  getCityCentroid,
  normalizeCity,
  type EvalTokenInputSchema,
  type LoginInputSchema,
  type SignupInputSchema,
  type UpdateProfileSchema,
} from '@twiggy/shared';
import type { z } from 'zod';
import { users, type UserRow } from '../db/schema.js';
import type { AppDatabase } from '../db/index.js';

const scryptAsync = promisify(crypto.scrypt);

function loadDevSecret(): string {
  if (process.env.NODE_ENV === 'test' || process.env.NODE_ENV === 'production') {
    return crypto.randomBytes(48).toString('hex');
  }
  try {
    const dir = path.resolve(process.cwd(), '.data');
    const file = path.join(dir, '.jwt-secret');
    if (fs.existsSync(file)) {
      const stored = fs.readFileSync(file, 'utf8').trim();
      if (stored.length >= 32) return stored;
    }
    fs.mkdirSync(dir, { recursive: true });
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(48).toString('hex');
  }
}

const localSecret = loadDevSecret();
function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET || localSecret;
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export async function signUserToken(userId: string): Promise<string> {
  return new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

export async function verifyUserToken(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), { algorithms: ['HS256'] });
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

export function sanitizeUser(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    default_budget: user.defaultBudget,
    is_eval_user: user.isEvalUser,
    created_at: user.createdAt,
  };
}

export async function createEvalUser(
  db: AppDatabase,
  input: z.infer<typeof EvalTokenInputSchema>
) {
  const id = `eval_${crypto.randomUUID()}`;
  const city = normalizeCity(input.city);
  const centroid = getCityCentroid(city);

  const [created] = await db
    .insert(users)
    .values({
      id,
      email: null,
      passwordHash: null,
      name: `Eval User (${city})`,
      city,
      address: input.address ?? centroid.defaultAddress,
      lat: input.lat ?? centroid.lat,
      lng: input.lng ?? centroid.lng,
      diet: input.diet,
      allergens: input.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean),
      defaultBudget: input.budget ?? 500,
      isEvalUser: true,
    })
    .returning();

  const token = await signUserToken(created.id);
  return { token, user: sanitizeUser(created) };
}

export async function signupUser(
  db: AppDatabase,
  input: z.infer<typeof SignupInputSchema>
) {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, input.email.toLowerCase()))
    .limit(1);
  if (existing.length > 0) {
    throw new AuthError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const city = normalizeCity(input.city);
  const centroid = getCityCentroid(city);
  const passwordHash = await hashPassword(input.password);
  const id = `usr_${crypto.randomUUID()}`;

  const [created] = await db
    .insert(users)
    .values({
      id,
      email: input.email.toLowerCase(),
      passwordHash,
      name: input.name.trim(),
      city,
      address: input.address?.trim() || centroid.defaultAddress,
      lat: input.lat ?? centroid.lat,
      lng: input.lng ?? centroid.lng,
      diet: input.diet,
      allergens: input.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean),
      defaultBudget: input.default_budget,
      isEvalUser: false,
    })
    .returning();

  const token = await signUserToken(created.id);
  return { token, user: sanitizeUser(created) };
}

export async function loginUser(
  db: AppDatabase,
  input: z.infer<typeof LoginInputSchema>
) {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, input.email.toLowerCase()))
    .limit(1);
  if (!user || !user.passwordHash) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }

  const token = await signUserToken(user.id);
  return { token, user: sanitizeUser(user) };
}

export async function updateUserProfile(
  db: AppDatabase,
  userId: string,
  patch: z.infer<typeof UpdateProfileSchema>
) {
  const [existing] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!existing) {
    throw new AuthError('NOT_FOUND', 'User not found.', 404);
  }

  const nextCity = patch.city ? normalizeCity(patch.city) : existing.city;
  const cityChanged = nextCity !== existing.city;
  const centroid = getCityCentroid(nextCity);

  const [updated] = await db
    .update(users)
    .set({
      name: patch.name?.trim() ?? existing.name,
      city: nextCity,
      address: patch.address?.trim() ?? (cityChanged ? centroid.defaultAddress : existing.address),
      lat: patch.lat ?? (cityChanged ? centroid.lat : existing.lat),
      lng: patch.lng ?? (cityChanged ? centroid.lng : existing.lng),
      diet: patch.diet ?? existing.diet,
      allergens: patch.allergens
        ? patch.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean)
        : existing.allergens,
      defaultBudget: patch.default_budget ?? existing.defaultBudget,
    })
    .where(eq(users.id, userId))
    .returning();

  return sanitizeUser(updated);
}

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 401
  ) {
    super(message);
  }
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserRow;
}

export async function authenticateBearerHeader(
  db: AppDatabase,
  authHeader: string | undefined
): Promise<UserRow | null> {
  let token: string | undefined;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    token = authHeader.slice(7).trim();

  }
  if (!token) return null;

  const userId = await verifyUserToken(token);
  if (!userId) return null;

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return user ?? null;
}

export function createAuthMiddleware(db: AppDatabase) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = await authenticateBearerHeader(db, req.headers.authorization);
    if (!user) {
      res.status(401).json({
        error: 'UNAUTHORIZED',
        message: 'Valid Authorization: Bearer <token> header is required.',
      });
      return;
    }
    req.authUser = user;
    next();
  };
}
