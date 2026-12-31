export const CITIES = [
  'Bengaluru',
  'Chennai',
  'Delhi',
  'Hyderabad',
  'Mumbai',
  'Pune',
] as const;

export type City = (typeof CITIES)[number];

export const CITY_CENTROIDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.96801, lng: 77.5871, defaultAddress: 'MG Road, Indiranagar, Bengaluru 560001' },
  Chennai: { lat: 13.06893, lng: 80.27467, defaultAddress: 'Nungambakkam High Rd, Chennai 600034' },
  Delhi: { lat: 28.62248, lng: 77.21457, defaultAddress: 'Connaught Place, New Delhi 110001' },
  Hyderabad: { lat: 17.38923, lng: 78.48036, defaultAddress: 'Banjara Hills Rd No 12, Hyderabad 500034' },
  Mumbai: { lat: 19.05897, lng: 72.87822, defaultAddress: 'Bandra West, Mumbai 400050' },
  Pune: { lat: 18.51159, lng: 73.87447, defaultAddress: 'Koregaon Park, Pune 411001' },
};

export const CUISINES = [
  'Biryani',
  'Chinese',
  'Desserts',
  'Healthy',
  'North Indian',
  'Seafood',
  'South Indian',
  'Street Food',
] as const;

export const ALLERGENS = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
] as const;

export type Allergen = (typeof ALLERGENS)[number];

export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIETS)[number];

export const VEG_TYPES = ['veg', 'egg', 'nonveg'] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ['upi', 'card', 'bank', 'cod'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set(['PLACED', 'ACCEPTED']);

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
export const DELIVERY_FEE_INR = 0;

export function normalizeCity(city: string): string {
  const trimmed = city.trim().toLowerCase();
  const aliasMap: Record<string, string> = {
    bangalore: 'Bengaluru',
    bengaluru: 'Bengaluru',
    chennai: 'Chennai',
    madras: 'Chennai',
    delhi: 'Delhi',
    'new delhi': 'Delhi',
    hyderabad: 'Hyderabad',
    mumbai: 'Mumbai',
    bombay: 'Mumbai',
    pune: 'Pune',
  };
  return aliasMap[trimmed] ?? city.trim();
}

export function getCityCentroid(city: string): { lat: number; lng: number; defaultAddress: string } {
  const norm = normalizeCity(city);
  return CITY_CENTROIDS[norm] ?? CITY_CENTROIDS.Bengaluru;
}
