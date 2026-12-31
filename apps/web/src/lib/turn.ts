import { connectMcpToolkit, type GenieUserProfile, type PreferenceMemorySummary } from './genie-agent';
import { countWords, interpret } from './intent';
import type { CartState, OrderPreview } from './types';
import { CUISINES, isDietCompatible, type PaymentMethod } from '@twiggy/shared';

const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  upi: 'UPI',
  card: 'Card',
  bank: 'Bank',
  cod: 'Cash on Delivery',
};

function detectPaymentMethod(text: string): PaymentMethod | undefined {
  if (/\b(upi|gpay|google pay|phonepe|paytm|bhim)\b/.test(text)) return 'upi';
  if (/\b(card|credit|debit|visa|mastercard|rupay)\b/.test(text)) return 'card';
  if (/\b(bank|netbanking|net banking|neft|imps)\b/.test(text)) return 'bank';
  if (/\b(cod|cash|cash on delivery|pay on delivery)\b/.test(text)) return 'cod';
  return undefined;
}

export type Pending = Pick<
  OrderPreview,
  'confirmation_id' | 'total_amount' | 'requires_high_value_confirm'
> & { second?: boolean; payment_method?: PaymentMethod };
export type Trace = { id: string; name: string; args: Record<string, unknown>; result?: unknown };
type Dish = {
  id: string;
  name: string;
  price: number;
  eta_minutes: number;
  spice_level: number;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  rating: number;
};
type Restaurant = {
  cuisine: string;
  id: string;
  name: string;
  rating?: number;
  matching_safe_dishes: Dish[];
};

function cuisineNameMismatch(name: string, cuisine: string): boolean {
  const n = name.toLowerCase();
  if (/biryani/.test(n) && cuisine !== 'Biryani') return true;
  if (/\b(dragon|wok|noodle)/.test(n) && cuisine !== 'Chinese') return true;
  if (/\b(sweet|bakery|dessert)/.test(n) && cuisine !== 'Desserts') return true;
  if (/\b(tiffin|dosa|idli)/.test(n) && cuisine !== 'South Indian') return true;
  if (/\bchaat/.test(n) && cuisine !== 'Street Food') return true;
  if (/\b(coastal|fish|seafood)/.test(n) && cuisine !== 'Seafood') return true;
  return false;
}
type Outcome =
  | 'clarify'
  | 'preview'
  | 'second'
  | 'placed'
  | 'alternative'
  | 'options'
  | 'updated'
  | 'blocked'
  | 'tracking';

export async function runTurn(
  backend: string,
  token: string,
  user: GenieUserProfile,
  message: string,
  pending?: Pending,
  trace?: (event: Trace) => void,
  memory: PreferenceMemorySummary | null = null,
  paymentMethod?: PaymentMethod,
) {
  const kit = await connectMcpToolkit(backend, token);
  const calls: string[] = [];
  let metrics = { provider: 'local', modelName: 'Genie rules v1', promptTokens: 0, completionTokens: 0 };
  let cards: Array<{
    name: string; shop: string; price: number; eta: number; rating: number;
    allergens: string[]; diet: string; spice: number;
    args: { dish_id: string; quantity: number; max_total?: number; cart_diet?: string; exclude_allergens: string[] };
  }> = [];
  const done = (kind: Outcome, text: string, next?: Pending) => ({ kind, text, next, calls, metrics, cards });
  async function call(name: string, args: Record<string, unknown> = {}) {
    const id = crypto.randomUUID();
    calls.push(name);
    const shown = { ...args };
    delete shown.confirmation_id;
    trace?.({ id, name, args: shown });
    const value = await kit.call(name, args);
    const { confirmation_id, delivery_address, confirmation_prompt, ...result } = value;
    trace?.({ id, name, args: shown, result });
    if (value.error) throw new DomainError(value.message, value.error);
    return value;
  }
  async function preview() {
    const p: CartState & OrderPreview = await call('preview_order');
    const lines = p.items.map((i) => `${i.quantity} × ${i.name} · ₹${i.line_total}`);
    return done(
      'preview',
      [
        `${p.restaurant!.name} · ${p.eta_minutes} min`,
        ...lines,
        `Subtotal ₹${p.subtotal} · Delivery ₹${p.delivery_fee} · Total ₹${p.total_amount}`,
        `Deliver to ${p.delivery_address}`,
        p.budget_warning ? `This exceeds your ₹${p.budget_limit} budget.` : '',
        p.requires_high_value_confirm ? 'Above ₹2,000, I’ll ask twice.' : '',
        'Place this order? Reply “yes” to confirm.',
      ]
        .filter(Boolean)
        .join('\n'),
      {
        confirmation_id: p.confirmation_id,
        total_amount: p.total_amount,
        requires_high_value_confirm: p.requires_high_value_confirm,
      },
    );
  }
  try {
    const text = message
      .trim()
      .toLowerCase()
      .replace(/(\d),(\d{3})/g, '$1$2')
      .replace(/[.?!]+$/, '');
    const textPayment = detectPaymentMethod(text);
    const confirmWords =
      /^(yes|yes please|confirm|confirm order|place it|place order|order it|pay|haan|ha|haan ji)(?: (?:via|by|with|using) (?:upi|gpay|phonepe|paytm|card|credit card|debit card|bank|netbanking|net banking|cod|cash|cash on delivery))?$/.test(
        text,
      ) ||
      (Boolean(pending && textPayment) &&
        /^(?:pay (?:via|by|with) )?(?:upi|gpay|phonepe|paytm|card|credit card|debit card|bank|netbanking|net banking|cod|cash|cash on delivery)$/.test(
          text,
        ));
    if (confirmWords) {
      if (!pending) {
        const cart: CartState = await call('view_cart');
        return cart.items.length
          ? await preview()
          : done('clarify', 'What would you like to add first?');
      }
      const chosenPayment: PaymentMethod = textPayment ?? paymentMethod ?? pending.payment_method ?? 'upi';
      if (pending.requires_high_value_confirm && !pending.second) {
        return done(
          'second',
          `₹${pending.total_amount} is above ₹2,000. Please confirm again. Place this ₹${pending.total_amount} order via ${PAYMENT_LABEL[chosenPayment]}?`,
          { ...pending, second: true, payment_method: chosenPayment },
        );
      }
      const order = await call('place_order', {
        confirmation_id: pending.confirmation_id,
        high_value_confirmed: !!pending.second,
        payment_method: chosenPayment,
      });
      return done(
        'placed',
        `Order ${order.order_id} placed with ${order.restaurant_name} via ${PAYMENT_LABEL[chosenPayment]} for ₹${order.total_amount}. Estimated delivery in ${order.eta_minutes} minutes.`,
      );
    }
    if (/^(no|nope|nahi|stop|cancel)$/.test(text))
      return done('updated', 'No order placed. Your cart is unchanged.');
    if (/^(track|where is|order status|cancel (my |the )?(latest )?order)/.test(text)) {
      const order = await call('track_order', {
        order_id: text.match(/ord-[a-z0-9-]+/)?.[0].toUpperCase(),
      });
      const current = text.startsWith('cancel')
        ? await call('cancel_order', { order_id: order.order_id })
        : order;
      return done(
        'tracking',
        `${current.order_id} · ${current.status.replaceAll('_', ' ')}. ${current.events.at(-1).message}`,
      );
    }
    const cart: CartState = await call('view_cart');
    const empty = done('clarify', 'Which dish would you like to add first?');
    if (/^(preview|checkout|check out|show (my )?cart|review|view cart)/.test(text))
      return cart.items.length ? await preview() : empty;
    if (/\b(usual|reorder|same as last time)\b/.test(text)) {
      const last = memory?.recent_orders[0];
      if (!last) return done('clarify', 'No previous meals yet. What would you like to try?');
      if (cart.items.length)
        return done('clarify', 'Your cart already has items. Would you like to clear it first?');
      const menu = await call('get_menu', { restaurant_id: last.restaurant_id });
      if (
        !menu.restaurant.is_open ||
        menu.restaurant.city !== user.city ||
        last.items.some((i) => !menu.dishes.some((d: Dish) => d.id === i.dish_id))
      ) {
        return done(
          'alternative',
          'Your usual is unavailable with your current preferences. Would you like another meal?',
        );
      }
      for (const item of last.items)
        await call('add_to_cart', { dish_id: item.dish_id, quantity: item.quantity });
      return await preview();
    }
    if (/^(clear |empty )(my |the )?(cart|basket)/.test(text)) {
      for (const item of cart.items)
        await call('add_to_cart', { dish_id: item.dish_id, mode: 'remove' });
      return done('updated', 'Your cart is empty.');
    }
    const swap = /\b(swap|replace)\b/.test(text) || /^(?:make (?:it|that) )?(?:less spicy|milder)$/.test(text);
    const remove = /^(remove|delete|drop|hatao)/.test(text);
    if (
      swap ||
      remove ||
      /^(make (it|that|this)|change (it|that)|double (it|that)|ek aur|one more|add another)/.test(text)
    ) {
      if (!cart.items.length) return empty;
      const subject = text.split(/ for | with | to /)[0];
      const target = subject.replace(/^(remove|delete|drop|hatao|swap|replace|add another|one more)\s+(?:the )?/, '');
      const named = cart.items.filter((i) => i.name.toLowerCase() === target);
      const matches = named.length ? named : cart.items.filter((i) =>
        i.name.toLowerCase().includes(target) || i.dish_id.toLowerCase() === target,
      );
      if (matches.length > 1 || (!matches.length && cart.items.length > 1))
        return done('clarify', 'Which cart item should I change?');
      const item = matches[0] ?? cart.items[0];
      if (
        (remove || /^(swap|replace|add another|one more) /.test(subject)) &&
        !matches.length &&
        !/^(remove|delete|drop|hatao|swap|replace|add another|one more)( (that|it|this|the item))?$/.test(subject)
      )
        return done('clarify', 'I couldn’t match that item. Which cart item should I change?');
      if (swap) {
        const mild = /less spicy|milder/.test(text);
        const replacement = text.split(/ for | with | to /)[1]?.replace(/^(?:the |a )/, '');
        const query = replacement?.replace(/\b(?:something|less spicy|milder)\b/g, '').trim();
        if (!mild && !query) return done('clarify', 'Which dish should I swap it for?');
        if (mild && !item.spice_level)
          return done(
            'alternative',
            'This is already at spice level 0. Would you like a different dish?',
          );
        const menu = await call('get_menu', {
          restaurant_id: cart.restaurant!.id,
          query: query && !/^d\d{4}$/.test(query) ? query : undefined,
          max_spice: mild ? item.spice_level - 1 : undefined,
        });
        const next = menu.dishes.find(
          (d: Dish) =>
            (!query || d.name.toLowerCase() === query || d.id.toLowerCase() === query) &&
            !cart.items.some((i) => i.dish_id === d.id) &&
            (!cart.restrictions.max_total ||
              cart.total_amount - item.line_total + d.price * item.quantity <=
                cart.restrictions.max_total) &&
            (!cart.restrictions.diet || isDietCompatible(cart.restrictions.diet, d)) &&
            !cart.restrictions.allergens?.some((a) => d.allergens.includes(a)),
        );
        if (!next)
          return done('alternative', 'I couldn’t find a matching swap here. Your cart is unchanged.');
        await call('add_to_cart', { dish_id: next.id, quantity: item.quantity, swap_out: item.dish_id });
      } else {
        const quantity = remove
          ? 0
          : /one more|ek aur|another/.test(text)
            ? item.quantity + 1
            : /double/.test(text)
              ? item.quantity * 2
              : countWords(text);
        if (quantity == null)
          return done('clarify', `How many portions of ${item.name} would you like?`);
        const changed = await call('add_to_cart', { dish_id: item.dish_id, quantity, mode: 'set' });
        if (!changed.items.length) return done('updated', 'Your cart is empty.');
      }
      return await preview();
    }

    if (/\b(vegan|halal|kosher)\b/.test(text))
      return done(
        'clarify',
        'The menu does not verify that restriction. Would you like to review the ingredients listed for a dish?',
      );
    const isDirectQuestion =
      message.trim().endsWith('?') ||
      /^(?:do you|are there|is there|can i|could i|got any|have you|how |where |what |which )/i.test(
        text,
      );
    if (
      /\b(payment|pay|cash on delivery|cod|upi|netbanking|net banking|credit card|debit card)\b/.test(
        text,
      ) &&
      (isDirectQuestion || /\b(accept|support|available|options?|methods?|how)\b/.test(text))
    ) {
      return done(
        'clarify',
        'You can pay with UPI, Bank (NetBanking), Card, or Cash on Delivery when confirming your order.',
      );
    }
    if (
      /\b(my |current )?(budget|address|city|diet|allergen|allergy|allergies|preferences?)\b/.test(
        text,
      ) &&
      /\b(what|where|which|show|check|how much)\b/.test(text) &&
      !/\b(order|add|buy|under|within|less than)\b/.test(text)
    ) {
      const allergensText = user.allergens.length ? user.allergens.join(', ') : 'none';
      return done(
        'clarify',
        `Your profile is set to ${user.city} (${user.address}), ${user.diet} diet, avoided allergens: ${allergensText}, and default budget ₹${user.default_budget}.`,
      );
    }
    if (
      /\b(which|what|list|show|any)\b.*\b(restaurants?|places?|shops?|cuisines?|categories)\b/.test(
        text,
      ) &&
      !/\b(order|add|biryani|dosa|idli|paneer|chicken|pizza|burger|dessert|sweet|chinese|spicy|under|within)\b/.test(
        text,
      )
    ) {
      const found = await call('search_restaurants', { limit: 10 });
      const rests = (found.restaurants as Restaurant[]) || [];
      if (!rests.length) {
        return done('clarify', `No open restaurants match your preferences in ${user.city} right now.`);
      }
      const cuisineList = [...new Set(rests.map((r) => r.cuisine))].join(', ');
      if (/\b(cuisines?|categories)\b/.test(text)) {
        return done(
          'options',
          `Available cuisines in ${user.city}: ${cuisineList}. Which cuisine or dish would you like?`,
        );
      }
      return done(
        'options',
        `Open restaurants in ${user.city}: ${rests
          .slice(0, 5)
          .map((r) => `${r.name} (${r.cuisine})`)
          .join(', ')}. Which restaurant or dish would you like?`,
      );
    }
    if (/\brava\s+maa?\b/.test(text))
      return done('clarify', 'Did you mean Rava Upma? Type “order Rava Upma” or tell me the dish name.');
    const plan = await interpret(text, memory);
    metrics = {
      provider: plan.provider,
      modelName: plan.modelName,
      promptTokens: plan.usage.promptTokens,
      completionTokens: plan.usage.completionTokens,
    };
    if (plan.ambiguous) return done('clarify', 'Which dish, variant and restaurant should I look for first?');
    if (!plan.actionable) return done('clarify', 'What dish or cuisine are you in the mood for?');
    const { filters, quantity, avoid } = plan;
    const budget = plan.budget || cart.restrictions.max_total;
    if (
      cart.items.some(
        (d) =>
          avoid.some((a) => d.allergens.includes(a)) ||
          (filters.diet && !isDietCompatible(filters.diet, d)),
      )
    ) {
      return done(
        'blocked',
        'Your cart already contains a dish that conflicts with this request. Remove it before continuing.',
      );
    }
    if (quantity < 1 || quantity > 50)
      return done('clarify', 'How many portions would you like, from 1 to 50?');
    const max_price = budget ? Math.floor((budget - cart.total_amount) / quantity) : undefined;
    if (max_price !== undefined && max_price < 1)
      return done('blocked', 'That would exceed your requested total. Your cart is unchanged.');
    const query = filters.query?.toLowerCase();
    const dishQuery = query === plan.shop ? undefined : query;
    const requestedName = plan.variant ? dishQuery + ' (' + plan.variant + ')' : dishQuery;
    const search = await call('search_restaurants', {
      ...filters,
      query: requestedName ?? plan.shop,
      max_price,
      limit: 30,
    });
    const choices = (search.restaurants as Restaurant[]).flatMap((r) =>
      r.matching_safe_dishes.map((d) => ({ r, d })),
    );
    const fits = (d: Dish) =>
      !avoid.some((a) => d.allergens.includes(a)) &&
      (!filters.diet || isDietCompatible(filters.diet, d));
    const meal = /breakfast|dinner|lunch|biryani|office|curry|fried rice|chinese/.test(text);
    const rank = (r: Restaurant, d: Dish) => {
      if (meal && r.cuisine === 'Desserts') return 5;
      if (/light|healthy/.test(text) && r.cuisine !== 'Healthy') return 2;
      if (/paneer/.test(text) && !/paneer/i.test(d.name)) return 1;
      if (/chicken/.test(text) && !/chicken/i.test(d.name)) return 1;
      return 0;
    };
    const exactName = (d: Dish) => d.name.toLowerCase() === requestedName;
    const exact = choices.filter(
      ({ r, d }) =>
        fits(d) &&
        (!plan.shop || r.id.toLowerCase() === plan.shop || r.name.toLowerCase() === plan.shop) &&
        (!dishQuery || d.id.toLowerCase() === dishQuery ||
          d.name.toLowerCase().includes(dishQuery)) &&
        (!plan.fullName || d.name.toLowerCase().replace(/ \((?:special|regular|combo|large)\)$/, '') === dishQuery) &&
        (!plan.variant || d.name.toLowerCase().endsWith('(' + plan.variant + ')')),
    );
    const pickScore = (r: Restaurant, d: Dish) =>
      d.rating * 0.6 +
      (r.rating ?? 4) * 0.4 -
      d.eta_minutes * 0.02 -
      (cuisineNameMismatch(r.name, r.cuisine) ? 0.35 : 0);
    exact.sort(
      (a, b) =>
        Number(exactName(b.d)) - Number(exactName(a.d)) ||
        Number(b.r.id === cart.restaurant?.id) - Number(a.r.id === cart.restaurant?.id) ||
        rank(a.r, a.d) - rank(b.r, b.d) ||
        (plan.fast || filters.max_eta
          ? a.d.eta_minutes - b.d.eta_minutes
          : plan.cheap
            ? a.d.price - b.d.price
            : Number(a.d.price * quantity > user.default_budget) -
              Number(b.d.price * quantity > user.default_budget)) ||
        pickScore(b.r, b.d) - pickScore(a.r, a.d),
    );
    const label = ({ d, r }: { d: Dish; r: Restaurant }) =>
      `${d.name} at ${r.name} · ₹${d.price} · ${d.eta_minutes} min`;
    const card = ({r, d}: typeof exact[number]) => ({
      shop: r.name, cuisine: r.cuisine, name: d.name, price: d.price, rating: d.rating, eta: d.eta_minutes,
      allergens: d.allergens, diet: d.jain_friendly ? 'Jain' : d.veg_type, spice: d.spice_level,
      args: {dish_id: d.id, quantity, max_total: budget || undefined,
        cart_diet: filters.diet, exclude_allergens: avoid},
    });
    if (!exact.length) {
      const excluded = [...new Set([...user.allergens, ...avoid])];
      const wanted = [plan.variant, dishQuery, plan.shop && "from " + plan.shop].filter(Boolean).join(" ");
      const reason = `I couldn’t find ${wanted || filters.cuisine || 'a match'} in ${user.city} for your ${user.diet} preferences${excluded.length ? ' excluding ' + excluded.join(', ') : ''}.`;
      if (plan.shop || plan.variant || /^d\d{4}$/.test(query ?? ''))
        return done('alternative', reason + ' Would you like to change the search?');
      const asksAvailabilityQuestion =
        message.trim().endsWith('?') ||
        /^(?:do you|are there|is there|can i|could i|got any|have you)\b/i.test(text);
      if (asksAvailabilityQuestion && query) {
        return done(
          'alternative',
          `${reason} Available cuisines here are ${CUISINES.join(', ')}. Would you like to browse one of those?`,
        );
      }
      const other = await call('search_restaurants', {
        ...filters,
        query: undefined,
        cuisine: undefined,
        max_price,
        limit: 30,
      });
      const alt = (other.restaurants as Restaurant[])
        .flatMap((r) => r.matching_safe_dishes.map((d) => ({ r, d })))
        .filter(({ d }) => fits(d))
        .sort((a, b) => rank(a.r, a.d) - rank(b.r, b.d) || b.d.rating - a.d.rating)[0];
      if (alt) cards = [card(alt)];
      return done(
        'alternative',
        reason + (alt ? ` Try ${label(alt)} instead?` : ' Would you like to change the search?'),
      );
    }
    const asksOptions =
      message.trim().endsWith('?') ||
      /\b(show|find|browse|suggest|recommend|list|what|which|any|anything|anyone|whichever|options?|choices?|do you have|are there|is there|can i see|tell me|available)\b/.test(
        text,
      );
    // Let the user choose a seller for an unqualified dish request.
    const compareShops = !cart.restaurant && !plan.shop && !plan.fast && !plan.cheap &&
      !budget && !filters.max_eta && !countWords(text) &&
      new Set(exact.filter(({ d }) => exactName(d)).map(({ r }) => r.id)).size > 1;
    const needsChoice = (plan.fullName && !exactName(exact[0].d)) ||
      (!!plan.shop && !dishQuery) ||
      (!!dishQuery && new Set(exact.map(({ d }) => d.name.split(' (')[0])).size > 1);
    if (asksOptions || compareShops || needsChoice) {
      const seenShops = new Set<string>();
      const diverse: typeof exact = [];
      for (const item of exact) {
        if (compareShops && !exactName(item.d)) continue;
        if (!seenShops.has(item.r.id)) {
          seenShops.add(item.r.id);
          diverse.push(item);
          if (diverse.length === 3) break;
        }
      }
      for (const item of exact) {
        if (compareShops || diverse.length === 3) break;
        if (!diverse.includes(item)) diverse.push(item);
      }
      cards = diverse.map(card);
      return done('options', diverse.map(label).join('\n') + '\nWhich dish would you like?');
    }
    const { r, d } = exact[0];
    if (cart.restaurant && cart.restaurant.id !== r.id)
      return done(
        'clarify',
        `${d.name} is from ${r.name}. Your cart is from ${cart.restaurant.name}. Would you like to clear the cart first?`,
      );
    const menu = await call('get_menu', { restaurant_id: r.id });
    if (
      !menu.restaurant.is_open ||
      !menu.dishes.some((i: Dish) => i.id === d.id && fits(i) && i.price === d.price)
    )
      return done('blocked', 'The menu changed. Please try your search again.');
    await call('add_to_cart', {
      dish_id: d.id,
      quantity,
      max_total: budget || undefined,
      cart_diet: filters.diet,
      exclude_allergens: avoid,
    });
    return await preview();
  } catch (error) {
    if (error instanceof DomainError) return done('blocked', error.message);
    throw error;
  } finally {
    await kit.close();
  }
}

class DomainError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}
