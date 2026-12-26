import { Router, type Response } from 'express';
import {
  AddToCartInputSchema,
  GetMenuInputSchema,
  EvalTokenInputSchema,
  LoginInputSchema,
  PlaceOrderInputSchema,
  SearchRestaurantsInputSchema,
  SignupInputSchema,
  UpdateProfileSchema,
} from '@twiggy/shared';
import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';
import {
  AuthError,
  createAuthMiddleware,
  createEvalUser,
  loginUser,
  sanitizeUser,
  signupUser,
  updateUserProfile,
  type AuthenticatedRequest,
} from '../services/auth.js';
import {
  CommerceError,
  addGroupOrderItem,
  addToCart,
  cancelOrder,
  clearCart,
  createGroupOrder,
  getGroupOrder,
  getMenu,
  getUserPreferenceSummary,
  importGroupOrderToHostCart,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from '../services/commerce.js';
import { orderEmitter } from '../services/simulator.js';

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Invalid request payload.',
      issues: err.issues,
    });
    return;
  }
  if (err instanceof AuthError || err instanceof CommerceError) {
    res.status(err.statusCode).json({
      error: err.code,
      message: err.message,
      ...(err instanceof CommerceError && err.details ? { details: err.details } : {}),
    });
    return;
  }
  console.error('[API Error]', err);
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: 'Unexpected server error',
  });
}

export function createApiRouter(db: AppDatabase): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(db);

  // Health
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'twiggy-genie-api', timestamp: new Date().toISOString() });
  });

  // Required Automated Eval Contract: POST /api/eval/token
  router.post('/eval/token', async (req, res) => {
    try {
      const parsed = EvalTokenInputSchema.parse(req.body ?? {});
      const result = await createEvalUser(db, parsed);
      res.status(200).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Auth & Profile (M1)
  router.post('/auth/signup', async (req, res) => {
    try {
      const parsed = SignupInputSchema.parse(req.body);
      const result = await signupUser(db, parsed);
      res.status(201).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/auth/login', async (req, res) => {
    try {
      const parsed = LoginInputSchema.parse(req.body);
      const result = await loginUser(db, parsed);
      res.status(200).json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: sanitizeUser(req.authUser!) });
  });

  router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = UpdateProfileSchema.parse(req.body);
      const updated = await updateUserProfile(db, req.authUser!.id, parsed);
      res.json({ user: updated });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Commerce Search & Menus (M2)
  router.get('/restaurants', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = SearchRestaurantsInputSchema.parse({
        city: typeof req.query.city === 'string' ? req.query.city : undefined,
        cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
        max_eta_minutes: req.query.max_eta_minutes ? Number(req.query.max_eta_minutes) : undefined,
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
        min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
        max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
        diet: req.query.diet,
        veg: req.query.veg === 'true',
        max_eta: req.query.max_eta ? Number(req.query.max_eta) : undefined,
        spice_level: req.query.spice_level !== undefined ? Number(req.query.spice_level) : undefined,
        open_only: req.query.open_only === undefined ? undefined : req.query.open_only !== 'false',
        include_closed: req.query.include_closed === 'true',
        limit: req.query.limit ? Number(req.query.limit) : 10,
      });
      const data = await searchRestaurants(db, req.authUser!, parsed);
      res.json(data);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/restaurants/:id/menu', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const data = await getMenu(db, req.authUser!, GetMenuInputSchema.parse({
        restaurant_id: String(req.params.id),
        safe_only: req.query.safe_only !== 'false',
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
        max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
        query: typeof req.query.query === 'string' ? req.query.query : undefined,
      }));
      res.json(data);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Cart Routes
  router.get('/cart', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const cart = await viewCart(db, req.authUser!);
      res.json(cart);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/cart/items', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = AddToCartInputSchema.parse(req.body);
      const cart = await addToCart(db, req.authUser!, parsed);
      res.json(cart);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.delete('/cart', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const cart = await clearCart(db, req.authUser!);
      res.json(cart);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Order Preview, Placement, Tracking & SSE Stream
  router.post('/orders/preview', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const preview = await previewOrder(db, req.authUser!);
      res.json(preview);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/orders', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const parsed = PlaceOrderInputSchema.parse(req.body);
      const order = await placeOrder(db, req.authUser!, parsed);
      res.status(201).json(order);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/orders', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const userOrders = await listOrders(db, req.authUser!);
      res.json({ orders: userOrders });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/orders/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const order = await trackOrder(db, req.authUser!, String(req.params.id));
      res.json(order);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/orders/:id/cancel', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const order = await cancelOrder(db, req.authUser!, String(req.params.id));
      res.json(order);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Live Order Status SSE Stream (G3)
  router.get('/orders/:id/stream', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const order = await trackOrder(db, req.authUser!, String(req.params.id));

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const sendEvent = (payload: unknown) => {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      };

      sendEvent({
        order_id: order.order_id,
        status: order.status,
        message: order.events[order.events.length - 1]?.message ?? `Current status: ${order.status}`,
        timestamp: order.updated_at,
      });

      if (order.status === 'DELIVERED' || order.status === 'CANCELLED') {
        res.end();
        return;
      }

      const listener = (payload: { status: string }) => {
        sendEvent(payload);
        if (payload.status === 'DELIVERED' || payload.status === 'CANCELLED') {
          orderEmitter.off(`order:${order.order_id}`, listener);
          res.end();
        }
      };

      orderEmitter.on(`order:${order.order_id}`, listener);
      const heartbeat = setInterval(() => {
        res.write(': ping\n\n');
      }, 15000);

      req.on('close', () => {
        clearInterval(heartbeat);
        orderEmitter.off(`order:${order.order_id}`, listener);
      });
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Preference Memory (G2)
  router.get('/preferences/memory', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const summary = await getUserPreferenceSummary(db, req.authUser!);
      res.json(summary);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  // Bonus: Shared Group Orders
  router.post('/group-orders', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const body = z.object({ restaurant_id: z.string().min(1) }).parse(req.body);
      const group = await createGroupOrder(db, req.authUser!, body.restaurant_id);
      res.status(201).json(group);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.get('/group-orders/:code', async (req, res) => {
    try {
      const group = await getGroupOrder(db, String(req.params.code));
      res.json(group);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/group-orders/:code/items', async (req, res) => {
    try {
      const body = z
        .object({
          participant_name: z.string().min(1).max(40),
          dish_id: z.string().min(1),
          quantity: z.number().int().min(1).max(20).default(1),
        })
        .parse(req.body);
      const group = await addGroupOrderItem(
        db,
        String(req.params.code),
        body.participant_name,
        body.dish_id,
        body.quantity
      );
      res.status(201).json(group);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  router.post('/group-orders/:code/import', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const result = await importGroupOrderToHostCart(db, req.authUser!, String(req.params.code));
      res.json(result);
    } catch (err) {
      handleRouteError(res, err);
    }
  });

  return router;
}
