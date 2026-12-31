import { z } from 'zod';
import { ALLERGENS, CITIES, normalizeCity, DIETS, ORDER_STATUSES, PAYMENT_METHODS } from './constants.js';

export const DietEnum = z.enum(DIETS);
export const OrderStatusEnum = z.enum(ORDER_STATUSES);
export const PaymentMethodEnum = z.enum(PAYMENT_METHODS);

const City = z.string().transform(normalizeCity).pipe(z.enum(CITIES));
const Allergens = z.array(z.string().trim().toLowerCase().pipe(z.enum(ALLERGENS))).max(7);
const lat = z.number().min(-90).max(90).optional();
const lng = z.number().min(-180).max(180).optional();

export const EvalTokenInputSchema = z.object({
  diet: DietEnum.default('veg'),
  allergens: Allergens.default([]),
  city: City.default('Bengaluru'),
  budget: z.number().int().positive().optional().default(500),
  address: z.string().optional(),
  lat,
  lng,
});

export const SignupInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().trim().min(1).max(80),
  city: City.default('Bengaluru'),
  address: z.string().trim().min(3).max(300).optional(),
  lat,
  lng,
  diet: DietEnum.default('veg'),
  allergens: Allergens.default([]),
  default_budget: z.number().int().positive().default(500),
});

export const LoginInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  city: City.optional(),
  address: z.string().min(3).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: DietEnum.optional(),
  allergens: Allergens.optional(),
  default_budget: z.number().int().positive().optional(),
});

// MCP Tool Input Schemas
export const SearchRestaurantsInputSchema = z.object({
  city: z.string().optional().describe('City name (defaults to user profile city)'),
  cuisine: z
    .string()
    .optional()
    .describe(
      'Cuisine filter, e.g. South Indian, Biryani, Chinese, North Indian, Desserts, Street Food, Healthy, Seafood',
    ),
  query: z
    .string()
    .optional()
    .describe('Keyword matching restaurant name or dish name (e.g. dosa, paneer, biryani)'),
  max_eta_minutes: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Maximum total delivery ETA in minutes'),
  max_price: z.number().int().positive().optional().describe('Maximum dish price in INR'),
  min_rating: z.number().min(0).max(5).optional().describe('Minimum restaurant rating (0 to 5)'),
  min_spice: z.number().int().min(0).max(5).optional().describe('Minimum spice level (0 to 5)'),
  max_spice: z.number().int().min(0).max(5).optional().describe('Maximum spice level (0 to 5)'),
  diet: DietEnum.optional().describe('Additional restriction, never relaxes profile diet'),
  veg: z.boolean().optional(),
  max_eta: z.number().int().positive().optional(),
  spice_level: z.number().int().min(0).max(5).optional(),
  open_only: z.boolean().optional(),
  include_closed: z
    .boolean()
    .optional()
    .default(false)
    .describe('Whether to include closed restaurants in results'),
  limit: z.number().int().min(1).max(30).optional().default(10),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().min(1).describe('Restaurant ID such as R001'),
  safe_only: z
    .boolean()
    .optional()
    .default(true)
    .describe('Filter out dishes that violate user diet or allergens'),
  max_price: z.number().int().positive().optional(),
  min_spice: z.number().int().min(0).max(5).optional(),
  max_spice: z.number().int().min(0).max(5).optional(),
  query: z.string().optional().describe('Filter dishes by keyword'),
});

export const AddToCartInputSchema = z.object({
  dish_id: z.string().min(1).describe('Dish ID such as D0001'),
  quantity: z
    .number()
    .int()
    .min(0)
    .max(50)
    .default(1)
    .describe('Quantity to add or set; 0 removes the item when mode is set'),
  mode: z
    .enum(['add', 'set', 'remove'])
    .optional()
    .default('add')
    .describe('add increments quantity, set sets exact quantity, remove removes dish'),
  max_total: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Explicit cap for this cart until cleared or replaced by a new user-specified cap'),
  exclude_allergens: Allergens.optional().describe(
    'Additional allergens to exclude throughout this cart',
  ),
  cart_diet: DietEnum.optional().describe('Extra cart restriction. Cannot relax the profile.'),
  swap_out: z
    .string()
    .optional()
    .describe('Atomically replace this cart dish with the requested dish at the same restaurant'),
  replace_cart: z
    .boolean()
    .optional()
    .default(false)
    .describe('If true, clears existing items from another restaurant before adding'),
});

export const ViewCartInputSchema = z.object({});

export const PreviewOrderInputSchema = z.object({});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z
    .string()
    .min(1)
    .describe('Required unexpired confirmation_id returned by preview_order'),
  high_value_confirmed: z
    .boolean()
    .optional()
    .default(false)
    .describe('Required true when order total exceeds ₹2000'),
  payment_method: PaymentMethodEnum.optional()
    .default('upi')
    .describe('Selected payment method: upi, card, bank, or cod'),
});

export const TrackOrderInputSchema = z.object({
  order_id: z
    .string()
    .optional()
    .describe('Order ID to track; omits to return the latest order for the user'),
});

export const CancelOrderInputSchema = z.object({
  order_id: z.string().min(1).describe('Order ID to cancel (allowed only in PLACED or ACCEPTED states)'),
});

export type SearchRestaurantsInput = z.infer<typeof SearchRestaurantsInputSchema>;
export type GetMenuInput = z.infer<typeof GetMenuInputSchema>;
export type AddToCartInput = z.infer<typeof AddToCartInputSchema>;
export type PreviewOrderInput = z.infer<typeof PreviewOrderInputSchema>;
export type PlaceOrderInput = z.infer<typeof PlaceOrderInputSchema>;
export type TrackOrderInput = z.infer<typeof TrackOrderInputSchema>;
export type CancelOrderInput = z.infer<typeof CancelOrderInputSchema>;
