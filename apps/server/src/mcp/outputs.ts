import { z } from 'zod';
import { DietEnum, OrderStatusEnum, PaymentMethodEnum } from '@twiggy/shared';

const str = z.string(),
  num = z.number(),
  flag = z.boolean();
const store = z.object({ id: str, name: str, city: str, cuisine: str, is_open: flag });
const restaurant = store.extend({
  description: str,
  rating: num,
  open_hours: str,
  price_band: num,
  distance_km: num,
  travel_minutes: num,
});
const food = z.object({
  name: str,
  veg_type: z.enum(['veg', 'nonveg', 'egg']),
  jain_friendly: flag,
  spice_level: num,
  allergens: z.array(str),
});
const dish = food.extend({ id: str, price: num, eta_minutes: num, rating: num });
const totals = { subtotal: num, delivery_fee: num, total_amount: num, delivery_address: str };
const cart = {
  ...totals,
  budget_limit: num,
  budget_warning: flag,
  requires_high_value_confirm: flag,
  items: z.array(
    food.extend({ dish_id: str, quantity: num, unit_price: num, line_total: num, prep_minutes: num }),
  ),
};
const basket = {
  restrictions: z.object({
    max_total: num.optional(),
    allergens: z.array(str).optional(),
    diet: str.optional(),
  }),
  ...cart,
  cart_id: str,
  restaurant: store.nullable(),
  eta_minutes: z.union([num.int().positive(), z.null()]),
};
const line = z.object({ dish_id: str, dish_name: str, quantity: num, unit_price: num });
const placed = {
  order_id: str,
  status: OrderStatusEnum,
  payment_method: PaymentMethodEnum.optional(),
  restaurant_id: str,
  restaurant_name: str,
  total_amount: num,
  delivery_address: str,
  eta_minutes: num,
  created_at: str,
  items: z.array(line),
};
const order = {
  ...placed,
  ...totals,
  updated_at: str,
  items: z.array(line.extend({ veg_type: str, spice_level: num })),
  events: z.array(z.object({ status: OrderStatusEnum, message: str, timestamp: str })),
};

export const outputs = {
  search_restaurants: {
    city: str,
    user_diet: DietEnum,
    user_allergens: z.array(str),
    count: num,
    notice: str,
    restaurants: z.array(
      restaurant.extend({ min_eta_minutes: num, matching_safe_dishes: z.array(dish) }),
    ),
  },
  get_menu: {
    restaurant,
    safe_only: flag,
    dish_count: num,
    notice: str,
    dishes: z.array(
      dish.extend({
        restaurant_id: str,
        prep_minutes: num,
        safe_for_user: flag,
        safety_reason: z.union([str.min(1), z.null()]),
      }),
    ),
  },
  view_cart: basket,
  add_to_cart: basket,
  preview_order: {
    ...cart,
    restaurant: store,
    eta_minutes: num,
    confirmation_id: str,
    expires_at: str,
    confirmation_prompt: str,
  },
  place_order: placed,
  track_order: order,
  cancel_order: order,
};
