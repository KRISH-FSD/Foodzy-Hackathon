import type { PaymentMethod } from '@twiggy/shared';

export interface UserProfile {
  id: string;
  email: string | null;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  default_budget: number;
}

export interface CartItem {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartState {
  cart_id: string;
  restrictions: { max_total?: number; allergens?: string[]; diet?: string };
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  } | null;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  eta_minutes: number | null;
  delivery_address: string;
  budget_limit: number;
  budget_warning: boolean;
  requires_high_value_confirm: boolean;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  total_amount: number;
  requires_high_value_confirm: boolean;
  confirmation_prompt: string;
}

export interface OrderDetail {
  route?: {pickup: [number, number]; drop: [number, number]; stepMs: number} | null;
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  payment_method?: PaymentMethod;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  delivery_address: string;
  eta_minutes: number;
  created_at: string;
  updated_at: string;
  items: Array<{
    dish_id: string;
    dish_name: string;
    veg_type: string;
    spice_level: number;
    quantity: number;
    unit_price: number;
  }>;
  events: Array<{
    status: string;
    message: string;
    timestamp: string;
  }>;
}
