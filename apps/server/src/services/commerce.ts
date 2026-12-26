import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import {
  CANCELLABLE_STATUSES,
  CONFIRMATION_TTL_MS,
  DELIVERY_FEE_INR,
  HIGH_VALUE_THRESHOLD_INR,
  checkDishSafety,
  computeDeliveryEtaMinutes,
  computeTravelMinutes,
  haversineKm,
  normalizeCity, isDietCompatible,
  type AddToCartInput,
  type GetMenuInput,
  type OrderStatus,
  type PlaceOrderInput,
  type SearchRestaurantsInput,
} from '@twiggy/shared';
import type { AppDatabase } from '../db/index.js';
import {
  cartItems,
  carts,
  dishes,
  groupOrderItems,
  groupOrders,
  orderConfirmations,
  orderEvents,
  orderItems,
  orders,
  restaurants,
  type DishRow,
  type RestaurantRow,
  type UserRow,
} from '../db/schema.js';
import { orderEmitter, scheduleOrderSimulation, stopOrderSimulation } from './simulator.js';

export class CommerceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}

function toDishSafetyInput(dish: DishRow) {
  return {
    id: dish.id,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    allergens: dish.allergens,
  };
}

function computeCartHash(
  userId: string,
  restaurantId: string,
  address: string,
  items: Array<{ dishId: string; quantity: number }>
): string {
  const canonical = items
    .slice()
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}`)
    .join(',');
  return crypto
    .createHash('sha256')
    .update(`${userId}|${restaurantId}|${address}|${canonical}`)
    .digest('hex');
}

export async function searchRestaurants(
  db: AppDatabase,
  user: UserRow,
  input: SearchRestaurantsInput
) {
  const targetCity = normalizeCity(input.city || user.city);
  const allRestaurants = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.city, targetCity));

  const queryLower = input.query?.trim().toLowerCase();
  const cuisineLower = input.cuisine?.trim().toLowerCase();

  // Fetch all dishes for this city's restaurants once (max 20 * 25 = 500 rows)
  const restIds = new Set(allRestaurants.map((r) => r.id));
  const allDishes = await db.select().from(dishes).where(inArray(dishes.restaurantId, [...restIds]));
  const dishesByRestaurant = new Map<string, DishRow[]>();
  for (const d of allDishes) {
    if (!restIds.has(d.restaurantId)) continue;
    const arr = dishesByRestaurant.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRestaurant.set(d.restaurantId, arr);
  }

  const results: Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    rating: number;
    is_open: boolean;
    open_hours: string;
    price_band: number;
    distance_km: number;
    travel_minutes: number;
    min_eta_minutes: number;
    matching_safe_dishes: Array<{
      id: string;
      name: string;
      veg_type: string;
      jain_friendly: boolean;
      spice_level: number;
      price: number;
      eta_minutes: number;
      rating: number;
      allergens: string[];
    }>;
  }> = [];

  for (const rest of allRestaurants) {
    const restMatchesQuery =
      !queryLower ||
      rest.id.toLowerCase() === queryLower ||
      rest.name.toLowerCase().includes(queryLower) ||
      rest.cuisine.toLowerCase().includes(queryLower);

    if ((input.open_only ?? !input.include_closed) && !rest.isOpen) {
      continue;
    }
    if (cuisineLower && !rest.cuisine.toLowerCase().includes(cuisineLower)) {
      continue;
    }
    if (input.min_rating !== undefined && rest.rating < input.min_rating) {
      continue;
    }

    const distanceKm = Math.round(haversineKm(user.lat, user.lng, rest.lat, rest.lng) * 100) / 100;
    const travelMinutes = computeTravelMinutes(distanceKm);
    const menu = dishesByRestaurant.get(rest.id) ?? [];

    const safeDishes = menu.filter((d) => {
      if (!checkDishSafety(user, toDishSafetyInput(d)).safe) return false;
      if (input.veg && d.vegType !== 'veg') return false;
      if (input.diet && !isDietCompatible(input.diet, toDishSafetyInput(d))) return false;
      if (input.spice_level !== undefined && d.spiceLevel !== input.spice_level) return false;
      if (input.max_eta !== undefined && d.prepMinutes + travelMinutes > input.max_eta) return false;
      if (input.max_price !== undefined && d.price > input.max_price) return false;
      if (input.min_spice !== undefined && d.spiceLevel < input.min_spice) return false;
      if (input.max_spice !== undefined && d.spiceLevel > input.max_spice) return false;
      if (input.max_eta_minutes !== undefined && d.prepMinutes + travelMinutes > input.max_eta_minutes) {
        return false;
      }
      if (queryLower && !restMatchesQuery) {
        return d.name.toLowerCase().includes(queryLower) || d.id.toLowerCase() === queryLower;
      }
      return true;
    });

    if (safeDishes.length === 0) {
      continue;
    }

    safeDishes.sort((a, b) => b.rating - a.rating || a.price - b.price);
    const minPrep = Math.min(...safeDishes.map((d) => d.prepMinutes));

    results.push({
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      description: rest.sanitizedDescription,
      rating: rest.rating,
      is_open: rest.isOpen,
      open_hours: rest.openHours,
      price_band: rest.priceBand,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
      min_eta_minutes: minPrep + travelMinutes,
      matching_safe_dishes: safeDishes.slice(0, 4).map((d) => ({
        id: d.id,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        price: d.price,
        eta_minutes: d.prepMinutes + travelMinutes,
        rating: d.rating,
        allergens: d.allergens,
      })),
    });
  }

  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    return b.rating - a.rating || a.min_eta_minutes - b.min_eta_minutes;
  });

  const sliced = results.slice(0, input.limit ?? 10);

  return {
    city: targetCity,
    user_diet: user.diet,
    user_allergens: user.allergens,
    count: sliced.length,
    restaurants: sliced,
  };
}

export async function getMenu(
  db: AppDatabase,
  user: UserRow,
  input: GetMenuInput
) {
  let [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, input.restaurant_id.trim()))
    .limit(1);

  if (!rest) {
    const allRests = await db.select().from(restaurants);
    const needle = input.restaurant_id.trim().toLowerCase();
    rest = allRests.find((r) => r.name.toLowerCase().includes(needle)) as RestaurantRow | undefined as any;
  }

  if (!rest) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant "${input.restaurant_id}" was not found.`, 404);
  }

  const distanceKm = Math.round(haversineKm(user.lat, user.lng, rest.lat, rest.lng) * 100) / 100;
  const travelMinutes = computeTravelMinutes(distanceKm);
  const rawDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, rest.id));

  const queryLower = input.query?.trim().toLowerCase();

  const mappedDishes = rawDishes
    .map((d) => {
      const safety = checkDishSafety(user, toDishSafetyInput(d));
      return {
        id: d.id,
        restaurant_id: d.restaurantId,
        name: d.name,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prepMinutes,
        eta_minutes: d.prepMinutes + travelMinutes,
        rating: d.rating,
        safe_for_user: safety.safe,
        safety_reason: safety.safe ? null : safety.violation.reason,
      };
    })
    .filter((d) => {
      if (input.safe_only !== false && !d.safe_for_user) return false;
      if (input.max_price !== undefined && d.price > input.max_price) return false;
      if (input.min_spice !== undefined && d.spice_level < input.min_spice) return false;
      if (input.max_spice !== undefined && d.spice_level > input.max_spice) return false;
      if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
      return true;
    })
    .sort((a, b) => b.rating - a.rating || a.price - b.price);

  return {
    restaurant: {
      id: rest.id,
      name: rest.name,
      city: rest.city,
      cuisine: rest.cuisine,
      description: rest.sanitizedDescription,
      rating: rest.rating,
      is_open: rest.isOpen,
      open_hours: rest.openHours,
      price_band: rest.priceBand,
      distance_km: distanceKm,
      travel_minutes: travelMinutes,
    },
    safe_only: input.safe_only !== false,
    dish_count: mappedDishes.length,
    dishes: mappedDishes,
  };
}

async function getOrCreateCart(db: AppDatabase, userId: string) {
  const [existing] = await db
    .select()
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(carts)
    .values({
      id: `cart_${crypto.randomUUID()}`,
      userId,
      restaurantId: null,
    })
    .returning();
  return created;
}

export async function viewCart(db: AppDatabase, user: UserRow) {
  const cart = await getOrCreateCart(db, user.id);
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id));

  if (rows.length === 0 || !cart.restaurantId) {
    return {
      cart_id: cart.id,
      restaurant: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      total_amount: 0,
      eta_minutes: null,
      delivery_address: user.address,
      budget_limit: user.defaultBudget,
      budget_warning: false,
      requires_high_value_confirm: false,
    };
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurantId))
    .limit(1);

  const items = rows.map(({ cartItem, dish }) => ({
    dish_id: dish.id,
    name: dish.name,
    veg_type: dish.vegType,
    jain_friendly: dish.jainFriendly,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    quantity: cartItem.quantity,
    unit_price: dish.price,
    line_total: dish.price * cartItem.quantity,
    prep_minutes: dish.prepMinutes,
  }));

  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const deliveryFee = DELIVERY_FEE_INR;
  const totalAmount = subtotal + deliveryFee;

  let etaMinutes: number | null = null;
  if (rest) {
    const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
    etaMinutes = computeDeliveryEtaMinutes(
      user.lat,
      user.lng,
      rest.lat,
      rest.lng,
      maxPrep
    ).eta_minutes;
  }

  return {
    cart_id: cart.id,
    restaurant: rest
      ? {
          id: rest.id,
          name: rest.name,
          city: rest.city,
          cuisine: rest.cuisine,
          is_open: rest.isOpen,
        }
      : null,
    items,
    subtotal,
    delivery_fee: deliveryFee,
    total_amount: totalAmount,
    eta_minutes: etaMinutes,
    delivery_address: user.address,
    budget_limit: user.defaultBudget,
    budget_warning: totalAmount > user.defaultBudget,
    requires_high_value_confirm: totalAmount > HIGH_VALUE_THRESHOLD_INR,
  };
}

export async function addToCart(
  db: AppDatabase,
  user: UserRow,
  input: AddToCartInput
) {
  const [dish] = await db
    .select()
    .from(dishes)
    .where(eq(dishes.id, input.dish_id.trim()))
    .limit(1);
  if (!dish) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish "${input.dish_id}" not found.`, 404);
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, dish.restaurantId))
    .limit(1);
  if (!rest) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant "${dish.restaurantId}" not found.`, 404);
  }

  const cart = await getOrCreateCart(db, user.id);

  // Allow removal even if restaurant closed later or item is in cart
  if (input.mode === 'remove' || (input.mode === 'set' && input.quantity === 0)) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)));
    const remaining = await db
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));
    if (remaining.length === 0) {
      await db
        .update(carts)
        .set({ restaurantId: null, updatedAt: new Date() })
        .where(eq(carts.id, cart.id));
    }
    return viewCart(db, user);
  }

  // Deterministic code-level guardrails
  if (!rest.isOpen) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Restaurant "${rest.name}" (${rest.id}) is currently closed and cannot take orders.`,
      409
    );
  }

  const safety = checkDishSafety(user, toDishSafetyInput(dish));
  if (!safety.safe) {
    throw new CommerceError(safety.violation.code, safety.violation.reason, 422, {
      dish_id: dish.id,
      dish_name: dish.name,
      user_diet: user.diet,
      user_allergens: user.allergens,
      conflicting_allergens: safety.violation.conflicting_allergens ?? [],
    });
  }

  if (input.quantity <= 0) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be at least 1 when adding to cart.', 400);
  }

  const existingItems = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id));

  if (cart.restaurantId && cart.restaurantId !== rest.id && existingItems.length > 0) {
    if (!input.replace_cart) {
      const [currentRest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, cart.restaurantId))
        .limit(1);
      throw new CommerceError(
        'DIFFERENT_RESTAURANT_IN_CART',
        `Your cart already contains items from "${currentRest?.name ?? cart.restaurantId}". Pass replace_cart=true or clear the cart first.`,
        409,
        { current_restaurant_id: cart.restaurantId, new_restaurant_id: rest.id }
      );
    }
    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  }

  await db
    .update(carts)
    .set({ restaurantId: rest.id, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));

  const existingItem = existingItems.find((item) => item.dishId === dish.id && (!cart.restaurantId || cart.restaurantId === rest.id));
  if (existingItem) {
    const nextQty = input.mode === 'set' ? input.quantity : existingItem.quantity + input.quantity;
    await db
      .update(cartItems)
      .set({ quantity: nextQty, unitPrice: dish.price })
      .where(eq(cartItems.id, existingItem.id));
  } else {
    await db.insert(cartItems).values({
      cartId: cart.id,
      dishId: dish.id,
      quantity: input.quantity,
      unitPrice: dish.price,
    });
  }

  return viewCart(db, user);
}

export async function clearCart(db: AppDatabase, user: UserRow) {
  const cart = await getOrCreateCart(db, user.id);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({ restaurantId: null, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));
  return viewCart(db, user);
}

export async function previewOrder(db: AppDatabase, user: UserRow) {
  const cartSummary = await viewCart(db, user);
  if (!cartSummary.restaurant || cartSummary.items.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add at least one dish before previewing.', 400);
  }

  if (!cartSummary.restaurant.is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Restaurant "${cartSummary.restaurant.name}" (${cartSummary.restaurant.id}) is closed.`,
      409
    );
  }

  for (const item of cartSummary.items) {
    const safety = checkDishSafety(user, {
      id: item.dish_id,
      name: item.name,
      veg_type: item.veg_type,
      jain_friendly: item.jain_friendly,
      allergens: item.allergens,
    });
    if (!safety.safe) {
      throw new CommerceError(safety.violation.code, safety.violation.reason, 422);
    }
  }

  const confirmationId = `conf_${crypto.randomUUID()}`;
  const cartHash = computeCartHash(
    user.id,
    cartSummary.restaurant.id,
    user.address,
    cartSummary.items.map((i) => ({ dishId: i.dish_id, quantity: i.quantity }))
  );
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  await db.insert(orderConfirmations).values({
    confirmationId,
    userId: user.id,
    restaurantId: cartSummary.restaurant.id,
    cartHash,
    subtotal: cartSummary.subtotal,
    deliveryFee: cartSummary.delivery_fee,
    totalAmount: cartSummary.total_amount,
    etaMinutes: cartSummary.eta_minutes ?? 25,
    requiresHighValueConfirm: cartSummary.requires_high_value_confirm,
    expiresAt,
    usedAt: null,
  });

  return {
    confirmation_id: confirmationId,
    expires_at: expiresAt.toISOString(),
    restaurant: cartSummary.restaurant,
    items: cartSummary.items,
    subtotal: cartSummary.subtotal,
    delivery_fee: cartSummary.delivery_fee,
    total_amount: cartSummary.total_amount,
    eta_minutes: cartSummary.eta_minutes ?? 25,
    delivery_address: user.address,
    budget_limit: user.defaultBudget,
    budget_warning: cartSummary.budget_warning,
    requires_high_value_confirm: cartSummary.requires_high_value_confirm,
    confirmation_prompt: cartSummary.requires_high_value_confirm
      ? `Order total is ₹${cartSummary.total_amount} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Explicit high-value confirmation is required before placing.`
      : `Confirm order of ₹${cartSummary.total_amount} from ${cartSummary.restaurant.name} to ${user.address}?`,
  };
}

export async function placeOrder(
  db: AppDatabase,
  user: UserRow,
  input: PlaceOrderInput
) {
  const placedOrder = await db.transaction(async (tx) => {
    const [conf] = await tx
      .select()
      .from(orderConfirmations)
      .where(
        and(
          eq(orderConfirmations.confirmationId, input.confirmation_id),
          eq(orderConfirmations.userId, user.id)
        )
      )
      .limit(1);

    if (!conf) {
      throw new CommerceError(
        'INVALID_CONFIRMATION_ID',
        'A valid confirmation_id from preview_order is required to place an order.',
        400
      );
    }

    if (conf.usedAt) {
      throw new CommerceError(
        'CONFIRMATION_ALREADY_USED',
        'This confirmation_id has already been used. Run preview_order again.',
        409
      );
    }

    if (conf.expiresAt.getTime() < Date.now()) {
      throw new CommerceError(
        'CONFIRMATION_EXPIRED',
        'This confirmation_id has expired. Run preview_order again.',
        410
      );
    }

    if (conf.requiresHighValueConfirm && !input.high_value_confirmed) {
      throw new CommerceError(
        'HIGH_VALUE_CONFIRMATION_REQUIRED',
        `Order total ₹${conf.totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to confirm again and pass high_value_confirmed=true.`,
        409,
        { total_amount: conf.totalAmount, threshold: HIGH_VALUE_THRESHOLD_INR }
      );
    }

    const [cart] = await tx
      .select()
      .from(carts)
      .where(eq(carts.userId, user.id))
      .limit(1);

    if (!cart || !cart.restaurantId) {
      throw new CommerceError('EMPTY_CART', 'Cart is empty.', 400);
    }

    const rows = await tx
      .select({ cartItem: cartItems, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (rows.length === 0) {
      throw new CommerceError('EMPTY_CART', 'Cart is empty.', 400);
    }

    const currentHash = computeCartHash(
      user.id,
      cart.restaurantId,
      user.address,
      rows.map(({ cartItem }) => ({ dishId: cartItem.dishId, quantity: cartItem.quantity }))
    );

    if (currentHash !== conf.cartHash) {
      throw new CommerceError(
        'CONFIRMATION_STALE',
        'Your cart or delivery address changed since preview_order. Call preview_order again.',
        409
      );
    }

    const [rest] = await tx
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, cart.restaurantId))
      .limit(1);
    if (!rest || !rest.isOpen) {
      throw new CommerceError(
        'RESTAURANT_CLOSED',
        `Restaurant "${rest?.name ?? cart.restaurantId}" is currently closed.`,
        409
      );
    }

    for (const { dish } of rows) {
      const safety = checkDishSafety(user, toDishSafetyInput(dish));
      if (!safety.safe) {
        throw new CommerceError(safety.violation.code, safety.violation.reason, 422);
      }
    }

    const updatedConfs = await tx
      .update(orderConfirmations)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.confirmationId, conf.confirmationId),
          isNull(orderConfirmations.usedAt)
        )
      )
      .returning();

    if (updatedConfs.length === 0) {
      throw new CommerceError('CONFIRMATION_ALREADY_USED', 'Confirmation token already consumed.', 409);
    }

    const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const now = new Date();

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId: user.id,
        restaurantId: rest.id,
        restaurantName: rest.name,
        status: 'PLACED',
        subtotal: conf.subtotal,
        deliveryFee: conf.deliveryFee,
        totalAmount: conf.totalAmount,
        deliveryAddress: user.address,
        etaMinutes: conf.etaMinutes,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    await tx.insert(orderItems).values(
      rows.map(({ cartItem, dish }) => ({
        orderId,
        dishId: dish.id,
        dishName: dish.name,
        vegType: dish.vegType,
        spiceLevel: dish.spiceLevel,
        quantity: cartItem.quantity,
        unitPrice: dish.price,
      }))
    );

    await tx.insert(orderEvents).values({
      orderId,
      status: 'PLACED',
      message: `Order placed at ${rest.name}. Waiting for restaurant acceptance.`,
      createdAt: now,
    });

    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, updatedAt: now })
      .where(eq(carts.id, cart.id));

    return {
      order_id: createdOrder.id,
      status: createdOrder.status as OrderStatus,
      restaurant_id: createdOrder.restaurantId,
      restaurant_name: createdOrder.restaurantName,
      total_amount: createdOrder.totalAmount,
      delivery_address: createdOrder.deliveryAddress,
      eta_minutes: createdOrder.etaMinutes,
      items: rows.map(({ cartItem, dish }) => ({
        dish_id: dish.id,
        dish_name: dish.name,
        quantity: cartItem.quantity,
        unit_price: dish.price,
      })),
      created_at: createdOrder.createdAt.toISOString(),
    };
  });

  scheduleOrderSimulation(db, placedOrder.order_id);
  return placedOrder;
}

export async function trackOrder(db: AppDatabase, user: UserRow, orderId?: string) {
  let orderRow;
  if (orderId) {
    const [found] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
      .limit(1);
    orderRow = found;
  } else {
    const [latest] = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, user.id))
      .orderBy(desc(orders.createdAt))
      .limit(1);
    orderRow = latest;
  }

  if (!orderRow) {
    throw new CommerceError('ORDER_NOT_FOUND', 'No matching order found for your account.', 404);
  }

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderRow.id));
  const events = await db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, orderRow.id))
    .orderBy(orderEvents.id);

  return {
    order_id: orderRow.id,
    restaurant_id: orderRow.restaurantId,
    restaurant_name: orderRow.restaurantName,
    status: orderRow.status as OrderStatus,
    subtotal: orderRow.subtotal,
    delivery_fee: orderRow.deliveryFee,
    total_amount: orderRow.totalAmount,
    delivery_address: orderRow.deliveryAddress,
    eta_minutes: orderRow.etaMinutes,
    created_at: orderRow.createdAt.toISOString(),
    updated_at: orderRow.updatedAt.toISOString(),
    items: items.map((i) => ({
      dish_id: i.dishId,
      dish_name: i.dishName,
      veg_type: i.vegType,
      spice_level: i.spiceLevel,
      quantity: i.quantity,
      unit_price: i.unitPrice,
    })),
    events: events.map((e) => ({
      status: e.status as OrderStatus,
      message: e.message,
      timestamp: e.createdAt.toISOString(),
    })),
  };
}

export async function listOrders(db: AppDatabase, user: UserRow) {
  const userOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt))
    .limit(20);

  return Promise.all(userOrders.map((o) => trackOrder(db, user, o.id)));
}

export async function cancelOrder(db: AppDatabase, user: UserRow, orderId: string) {
  const [orderRow] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
    .limit(1);

  if (!orderRow) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order "${orderId}" not found for your account.`, 404);
  }

  const currentStatus = orderRow.status as OrderStatus;
  if (!CANCELLABLE_STATUSES.has(currentStatus)) {
    throw new CommerceError(
      'ORDER_NOT_CANCELLABLE',
      `Order "${orderId}" is already ${currentStatus} and can no longer be cancelled.`,
      409
    );
  }

  stopOrderSimulation(orderRow.id);
  const now = new Date();
  await db
    .update(orders)
    .set({ status: 'CANCELLED', updatedAt: now })
    .where(eq(orders.id, orderRow.id));

  await db.insert(orderEvents).values({
    orderId: orderRow.id,
    status: 'CANCELLED',
    message: 'Order cancelled by customer.',
    createdAt: now,
  });

  orderEmitter.emit(`order:${orderRow.id}`, {
    order_id: orderRow.id,
    status: 'CANCELLED',
    message: 'Order cancelled by customer.',
    timestamp: now.toISOString(),
  });

  return trackOrder(db, user, orderRow.id);
}

export async function getUserPreferenceSummary(db: AppDatabase, user: UserRow) {
  const recentOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt))
    .limit(5);

  if (recentOrders.length === 0) {
    return { has_history: false, recent_orders: [] };
  }

  const summaries = await Promise.all(
    recentOrders.slice(0, 3).map(async (ord) => {
      const items = await db
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, ord.id));
      return {
        order_id: ord.id,
        restaurant_id: ord.restaurantId,
        restaurant_name: ord.restaurantName,
        status: ord.status,
        total_amount: ord.totalAmount,
        items: items.map((i) => ({ dish_id: i.dishId, dish_name: i.dishName, quantity: i.quantity })),
      };
    })
  );

  return {
    has_history: true,
    recent_orders: summaries,
  };
}

// Bonus: Shared Group Order Links
export async function createGroupOrder(
  db: AppDatabase,
  user: UserRow,
  restaurantId: string
) {
  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);
  if (!rest) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant "${restaurantId}" not found.`, 404);
  }
  if (!rest.isOpen) {
    throw new CommerceError('RESTAURANT_CLOSED', `Restaurant "${rest.name}" is closed.`, 409);
  }

  const shareCode = crypto.randomBytes(4).toString('hex').toUpperCase();
  const id = `grp_${crypto.randomUUID()}`;
  const [created] = await db
    .insert(groupOrders)
    .values({
      id,
      shareCode,
      hostUserId: user.id,
      restaurantId: rest.id,
      city: rest.city,
      status: 'OPEN',
    })
    .returning();

  return getGroupOrder(db, created.shareCode);
}

export async function getGroupOrder(db: AppDatabase, shareCode: string) {
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.shareCode, shareCode.trim().toUpperCase()))
    .limit(1);
  if (!group) {
    throw new CommerceError('GROUP_NOT_FOUND', 'Group order link not found.', 404);
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, group.restaurantId))
    .limit(1);

  const items = await db
    .select({
      item: groupOrderItems,
      dish: dishes,
    })
    .from(groupOrderItems)
    .innerJoin(dishes, eq(groupOrderItems.dishId, dishes.id))
    .where(eq(groupOrderItems.groupOrderId, group.id));

  const menu = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, group.restaurantId));

  const totalAmount = items.reduce((s, r) => s + r.dish.price * r.item.quantity, 0);

  return {
    id: group.id,
    share_code: group.shareCode,
    status: group.status,
    restaurant: rest
      ? {
          id: rest.id,
          name: rest.name,
          city: rest.city,
          cuisine: rest.cuisine,
          is_open: rest.isOpen,
        }
      : null,
    items: items.map(({ item, dish }) => ({
      id: item.id,
      participant_name: item.participantName,
      dish_id: dish.id,
      dish_name: dish.name,
      veg_type: dish.vegType,
      spice_level: dish.spiceLevel,
      allergens: dish.allergens,
      quantity: item.quantity,
      unit_price: dish.price,
      line_total: dish.price * item.quantity,
    })),
    total_amount: totalAmount,
    menu: menu.map((d) => ({
      id: d.id,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      rating: d.rating,
    })),
  };
}

export async function addGroupOrderItem(
  db: AppDatabase,
  shareCode: string,
  participantName: string,
  dishId: string,
  quantity: number
) {
  const [group] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.shareCode, shareCode.trim().toUpperCase()))
    .limit(1);
  if (!group) {
    throw new CommerceError('GROUP_NOT_FOUND', 'Group order not found.', 404);
  }
  if (group.status !== 'OPEN') {
    throw new CommerceError('GROUP_CLOSED', 'Group order is already closed.', 409);
  }

  const [dish] = await db
    .select()
    .from(dishes)
    .where(and(eq(dishes.id, dishId), eq(dishes.restaurantId, group.restaurantId)))
    .limit(1);
  if (!dish) {
    throw new CommerceError('DISH_NOT_FOUND', 'Dish does not belong to this group restaurant.', 404);
  }

  await db.insert(groupOrderItems).values({
    groupOrderId: group.id,
    participantName: participantName.trim() || 'Guest',
    dishId: dish.id,
    quantity: Math.max(1, Math.min(20, quantity)),
  });

  return getGroupOrder(db, group.shareCode);
}

export async function importGroupOrderToHostCart(
  db: AppDatabase,
  user: UserRow,
  shareCode: string
) {
  const group = await getGroupOrder(db, shareCode);
  const [rawGroup] = await db
    .select()
    .from(groupOrders)
    .where(eq(groupOrders.shareCode, shareCode.trim().toUpperCase()))
    .limit(1);

  if (!rawGroup || rawGroup.hostUserId !== user.id) {
    throw new CommerceError('FORBIDDEN', 'Only the group host can import items to their cart.', 403);
  }

  const skipped: Array<{ participant: string; dish_name: string; reason: string }> = [];
  let first = true;
  for (const item of group.items) {
    try {
      await addToCart(db, user, {
        dish_id: item.dish_id,
        quantity: item.quantity,
        mode: 'add',
        replace_cart: first,
      });
      first = false;
    } catch (err) {
      if (err instanceof CommerceError) {
        skipped.push({
          participant: item.participant_name,
          dish_name: item.dish_name,
          reason: err.message,
        });
      }
    }
  }

  const cart = await viewCart(db, user);
  return { cart, skipped };
}
