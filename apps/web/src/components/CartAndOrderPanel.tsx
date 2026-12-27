'use client';

import { normalizeRequest } from '@/lib/indic';
import { useLanguage } from '@/components/Language';
import { useState, useEffect } from 'react';
import {
  Menu,
  ShoppingBag,
  Minus,
  Plus,
  Leaf,
  Wallet,
  ShieldCheck,
  Users,
  X,
  Trash2,
  Truck,
  Copy,
} from 'lucide-react';
import { CUISINES } from '@twiggy/shared';
import { diets, request, tool } from '@/lib/client';
import type { CartState, OrderDetail, UserProfile } from '@/lib/types';
import { MapPinned } from 'lucide-react';
import { Dialog } from './AuthProfileModal';

type Dish = {
  id: string;
  name: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  spice_level: number;
  eta_minutes: number;
};
type Restaurant = {
  id: string;
  name: string;
  rating: number;
  cuisine: string;
  matching_safe_dishes: Dish[];
};

function Labels({ dish }: { dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'allergens'> }) {
  const { t } = useLanguage();
  return (
    <span className="labels">
      <b className={dish.veg_type}>{t(dish.jain_friendly ? 'Jain' : dish.veg_type)}</b>
      {dish.allergens.map((a) => (
        <span key={a}>{t(a)}</span>
      ))}
    </span>
  );
}

export function FoodMenu({
  token,
  cuisine,
  close,
  add,
  busy,
}: {
  token: string;
  cuisine: string;
  close: () => void;
  add: (dish: string, replace: boolean) => Promise<void>;
  busy: boolean;
}) {
  const { t, words } = useLanguage();
  const [filter, setFilter] = useState(cuisine);
  const [query, search] = useState('');
  const [restaurants, set] = useState<Restaurant[]>([]);
  const [detail, open] = useState<Restaurant>();
  const [error, fail] = useState('');
  const [loading, wait] = useState(true);
  const [replace, ask] = useState('');
  useEffect(() => {
    let active = true;
    wait(true);
    fail('');
    ask('');
    const timer = setTimeout(async () => {
      try {
        const normalized=normalizeRequest(query,words);
        const result = detail
          ? await tool(token, 'get_menu', { restaurant_id: detail.id, query:normalized })
          : await tool(token, 'search_restaurants', { cuisine: filter, query:normalized, limit: 30 });
        if (active)
          set(detail ? [{ ...detail, matching_safe_dishes: result.dishes }] : result.restaurants);
      } catch (e) {
        if (active) fail((e as Error).message);
      } finally {
        if (active) wait(false);
      }
    }, 160);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, filter, query, detail, words]);
  async function select(id: string, confirmed = false) {
    fail('');
    try {
      await add(id, confirmed);
      close();
    } catch (e) {
      if ((e as Error).message.includes('replace_cart')) ask(id);
      else fail((e as Error).message);
    }
  }
  return (
    <Dialog title={detail?.name || t('Browse menu')} close={close}>
      <div className="pair settings mb-4">
        <input
          aria-label={t("Search menu")}
          placeholder={t("Search dishes")}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {detail ? (
          <button
            className="outline"
            onClick={() => {
              open(undefined);
              search('');
            }}
          >
            {t("All restaurants")} </button>
        ) : (
          <select aria-label={t("Cuisine")} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">{t("All cuisines")}</option>
            {CUISINES.map((c) => (
              <option key={c} value={c}>{t(c)}</option>
            ))}
          </select>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {loading ? (
        'Searching…'
      ) : !restaurants.some((r) => r.matching_safe_dishes.length) ? (
        <div className="my-6">
          <p>{t("No matching dishes for your preferences here.")}</p>
          <button
            className="edit mt-3"
            onClick={() => {
              search('');
              setFilter('');
              open(undefined);
            }}
          >
            {t("Explore all cuisines")} </button>
        </div>
      ) : (
        restaurants.map((r) => (
          <section className="mb-5" key={r.id}>
            {!detail && (
              <div className="between">
                <strong>
                  {r.name} · ★ {r.rating}
                </strong>
                <button
                  className="edit"
                  onClick={() => {
                    open(r);
                    search('');
                  }}
                >
                  {t("Full menu")} </button>
              </div>
            )}
            {r.matching_safe_dishes.map((d) => (
              <div className="dish" key={d.id}>
                <div>
                  <strong>{t(d.name)}</strong>
                  <Labels dish={d} />
                  <small>
                    ₹{d.price} · {d.eta_minutes}  {t("min · Spice")} {d.spice_level}/5
                  </small>
                  {replace === d.id && <p>{t("Replace the cart from another restaurant?")}</p>}
                </div>
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => select(d.id, replace === d.id)}
                >
                  {t(replace === d.id ? 'Replace' : '+ Add')}
                </button>
              </div>
            ))}
          </section>
        ))
      )}
    </Dialog>
  );
}

export function Tracker({
  order,
  cancel,
  map,
}: {
  order: OrderDetail;
  cancel: () => void;
  map: () => void;
}) {
  const { t } = useLanguage();
  const steps = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
  const index = steps.indexOf(order.status);
  return (
    <section className="tracker" aria-live="polite">
      <div className="between">
        <b className="inline">
          <Truck size={19} />
          {t(order.status).replaceAll('_', ' ')}
        </b>
        {index >= 0 && index < 2 && (
          <button className="edit" onClick={cancel}>
            {t("Cancel order")} </button>
        )}
      </div>
      <small>
        {order.restaurant_name} · {order.order_id} · ₹{order.total_amount}
      </small>
      {index >= 0 && (
        <div className="flex gap-1 my-2">
          {steps.map((s, i) => (
            <div
              key={s}
              title={s}
              className={'h-1.5 flex-1 rounded ' + (i <= index ? 'bg-orange-500' : 'bg-stone-200')}
            />
          ))}
        </div>
      )}
      {t(order.events.at(-1)?.message || '')}
      {order.route && index >= 0 && (
        <div className="mt-2">
          <button className="inline edit" onClick={map}>
            <MapPinned size={17} />
            {t(order.status === 'DELIVERED' ? 'View route' : 'Live map')}
          </button>
        </div>
      )}
    </section>
  );
}

export function CartAndOrderPanel({
  cart,
  user,
  token,
  close,
  menu,
  profile,
  change,
  preview,
  busy,
  count,
  children,
}: {
  cart: CartState | null;
  user: UserProfile;
  token: string;
  close: () => void;
  menu: () => void;
  profile: () => void;
  change: (id: string, qty: number) => void;
  preview: () => void;
  busy: boolean;
  count: number;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  const [link, share] = useState('');
  const [note, notify] = useState('');
  async function group() {
    try {
      const result = await request('group-orders', token, { restaurant_id: cart?.restaurant?.id });
      share(location.origin + '/group/' + result.share_code);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  return (
    <>
      <div className="cart-title">
        <ShoppingBag />
        {t("Your cart")} <span>{count}</span>
        <button className="mobile ml-auto" aria-label={t("Close cart")} onClick={close}>
          <X />
        </button>
      </div>
      {children}
      {!cart?.items.length ? (
        <div className="empty">
          <div className="sprite basket" />
          <h2>{t("Your cart is empty")}</h2>
          <p>{t("Add dishes through chat or browse the menu.")}</p>
          <button className="outline" onClick={menu}>
            <Menu />
            {t("Browse menu")} </button>
        </div>
      ) : (
        <section className="filled">
          <div className="between">
            <h3>{cart.restaurant?.name}</h3>
            <small>{cart.eta_minutes}  {t("min")}</small>
          </div>
          {cart.items.map((i) => (
            <div key={i.dish_id} className="dish">
              <div>
                <strong>{t(i.name)}</strong>
                <Labels dish={i} />
                <small>
                  ₹{i.unit_price}  {t("each · Spice")} {i.spice_level}/5
                </small>
              </div>
              <div className="text-right">
                <b>₹{i.line_total}</b>
                <div className="stepper">
                  <button
                    disabled={busy}
                    aria-label={t("Decrease")}
                    onClick={() => change(i.dish_id, i.quantity - 1)}
                  >
                    <Minus />
                  </button>
                  {i.quantity}
                  <button
                    disabled={busy}
                    aria-label={t("Increase")}
                    onClick={() => change(i.dish_id, i.quantity + 1)}
                  >
                    <Plus />
                  </button>
                  <button disabled={busy} aria-label={t("Remove")} onClick={() => change(i.dish_id, 0)}>
                    <Trash2 />
                  </button>
                </div>
              </div>
            </div>
          ))}
          <div className="between">
            <button className="edit" onClick={menu}>
              {t("Add dishes")} </button>
            <button className="inline" onClick={group}>
              <Users size={17} />
              {t("Group link")} </button>
          </div>
          {link && (
            <div className="between gap-2">
              <a href={link} className="truncate underline">
                {link}
              </a>
              <button
                aria-label={t("Copy link")}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    notify('Link copied');
                  } catch {
                    notify('Select the link to copy it');
                  }
                }}
              >
                <Copy size={18} />
              </button>
            </div>
          )}
          {note}
          <div className="between">
            <span>{t("Subtotal")}</span>₹{cart.subtotal}
          </div>
          <div className="between">
            <span>{t("Delivery")}</span>{t("Free")} </div>
          <div className="between text-xl font-bold">
            <span>{t("Total")}</span>₹{cart.total_amount}
          </div>
          <p className="muted">{cart.delivery_address}</p>
          {cart.restrictions?.max_total && (
            <p className="muted">{t("Cart limit ₹")}{cart.restrictions.max_total}</p>
          )}
          {cart.budget_warning && (
            <p className="warning">₹{cart.total_amount - cart.budget_limit}  {t("above your budget")}</p>
          )}
          <button className="primary" disabled={busy} onClick={preview}>
            {t("Preview order")} </button>
        </section>
      )}
      <div className="preferences">
        <div className="between">
          <h3>{t("Your preferences")}</h3>
          <button className="edit" onClick={profile}>
            {t("Edit")} </button>
        </div>
        <div>
          <Leaf color="#46861a" />
          {t(diets[user.diet])}
        </div>
        <div>
          <ShieldCheck />
          {user.allergens.length
            ? t('No') + ' ' +
              user.allergens.map((a) => t(a)).join(', ')
            : t('No allergens selected')}
        </div>
        <div>
          <Wallet />₹{user.default_budget}  {t("budget")} </div>
      </div>
    </>
  );
}
