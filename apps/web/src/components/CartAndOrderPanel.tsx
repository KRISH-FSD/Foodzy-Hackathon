'use client';

import { normalizeRequest } from '@/lib/indic';
import { useLanguage } from '@/components/Language';
import { useState, useEffect } from 'react';
import {
  ArrowLeft,
  Menu,
  Search,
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
import { ModernSelect } from './Select';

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

export function MenuBrowser({
  token,
  cuisine,
  onCuisineChange,
  cartItems = [],
  add,
  busy,
  inline = false,
}: {
  token: string;
  cuisine: string;
  onCuisineChange?: (next: string) => void;
  cartItems?: Array<{ dish_id: string; quantity: number }>;
  add: (dish: string, replace: boolean) => Promise<void>;
  busy: boolean;
  inline?: boolean;
}) {
  const { t, words } = useLanguage();
  const [filter, setFilter] = useState(cuisine);
  const [query, search] = useState('');
  const [restaurants, set] = useState<Restaurant[]>([]);
  const [detail, open] = useState<Restaurant>();
  const [error, fail] = useState('');
  const [loading, wait] = useState(true);
  const [replace, ask] = useState('');
  const [addingId, setAddingId] = useState('');
  const [addedId, setAddedId] = useState('');

  useEffect(() => {
    setFilter(cuisine);
    open(undefined);
  }, [cuisine]);

  useEffect(() => {
    let active = true;
    wait(true);
    fail('');
    ask('');
    const timer = setTimeout(async () => {
      try {
        const normalized = normalizeRequest(query, words);
        const result = detail
          ? await tool(token, 'get_menu', { restaurant_id: detail.id, query: normalized })
          : await tool(token, 'search_restaurants', { cuisine: filter, query: normalized, limit: 30 });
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

  function pickCuisine(next: string) {
    setFilter(next);
    onCuisineChange?.(next);
  }

  async function select(id: string, confirmed = false) {
    fail('');
    setAddingId(id);
    try {
      await add(id, confirmed);
      ask('');
      setAddedId(id);
      setTimeout(() => setAddedId((prev) => (prev === id ? '' : prev)), 1400);
    } catch (e) {
      if ((e as Error).message.includes('replace_cart')) ask(id);
      else fail((e as Error).message);
    } finally {
      setAddingId('');
    }
  }

  const counts = new Map(cartItems.map((item) => [item.dish_id, item.quantity]));

  return (
    <div className={inline ? 'menu-browser inline-browser' : 'menu-browser'}>
      {inline && (
        <div className="menu-browser-head">
          <div>
            <h2>{detail ? detail.name : t('Browse menu')}</h2>
            <p className="muted">
              {detail
                ? `${detail.cuisine} · ★ ${detail.rating}`
                : t('Pick dishes matched to your city, diet, and allergy preferences.')}
            </p>
          </div>
          {detail && (
            <button
              type="button"
              className="outline inline"
              onClick={() => {
                open(undefined);
                search('');
              }}
            >
              <ArrowLeft size={15} />
              {t('All restaurants')}
            </button>
          )}
        </div>
      )}

      <div className="menu-controls">
        <div className="menu-search">
          <Search size={16} aria-hidden="true" />
          <input
            aria-label={t('Search menu')}
            placeholder={t('Search dishes…')}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="menu-clear"
              aria-label={t('Clear search')}
              onClick={() => search('')}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {!inline && (
          detail ? (
            <button
              type="button"
              className="outline"
              onClick={() => {
                open(undefined);
                search('');
              }}
            >
              {t('All restaurants')}
            </button>
          ) : (
            <ModernSelect
              variant="field"
              ariaLabel={t('Cuisine')}
              value={filter}
              options={[
                { value: '', label: t('All cuisines') },
                ...CUISINES.map((c) => ({ value: c, label: t(c) })),
              ]}
              onChange={pickCuisine}
            />
          )
        )}
      </div>

      {inline && !detail && (
        <div className="cuisine-chips" role="group" aria-label={t('Cuisine filters')}>
          <button
            type="button"
            className={'cuisine-chip' + (!filter ? ' active' : '')}
            onClick={() => pickCuisine('')}
          >
            {t('All cuisines')}
          </button>
          {CUISINES.map((c) => (
            <button
              key={c}
              type="button"
              className={'cuisine-chip' + (filter === c ? ' active' : '')}
              onClick={() => pickCuisine(c)}
            >
              {t(c)}
            </button>
          ))}
        </div>
      )}

      {error && <p role="alert">{error}</p>}

      {loading ? (
        <p className="menu-empty">{t('Searching…')}</p>
      ) : !restaurants.some((r) => r.matching_safe_dishes.length) ? (
        <div className="menu-empty">
          <p>{t('No matching dishes for your preferences here.')}</p>
          <button
            type="button"
            className="edit mt-3"
            onClick={() => {
              search('');
              pickCuisine('');
              open(undefined);
            }}
          >
            {t('Explore all cuisines')}
          </button>
        </div>
      ) : (
        <div className="menu-list">
          {restaurants
            .filter((r) => r.matching_safe_dishes.length)
            .map((r) => (
              <section className="menu-restaurant" key={r.id}>
                {!detail && (
                  <div className="menu-restaurant-head">
                    <div>
                      <strong>{r.name}</strong>
                      <small>
                        {t(r.cuisine)} · ★ {r.rating}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="edit"
                      onClick={() => {
                        open(r);
                        search('');
                      }}
                    >
                      {t('Full menu')}
                    </button>
                  </div>
                )}
                <div className={inline ? 'menu-grid' : 'menu-stack'}>
                  {r.matching_safe_dishes.map((d) => {
                    const qty = counts.get(d.id) ?? 0;
                    const isReplacing = replace === d.id;
                    const isAdding = addingId === d.id;
                    const isAdded = addedId === d.id;
                    return (
                      <article className={'menu-card' + (qty > 0 ? ' in-cart' : '')} key={d.id}>
                        <div className="menu-card-body">
                          <div className="menu-card-top">
                            <strong>{t(d.name)}</strong>
                            <span className="menu-price">₹{d.price}</span>
                          </div>
                          <Labels dish={d} />
                          <small>
                            {d.eta_minutes} {t('min · Spice')} {d.spice_level}/5
                          </small>
                          {isReplacing && (
                            <p className="menu-replace-note">
                              {t('Replace the cart from another restaurant?')}
                            </p>
                          )}
                        </div>
                        <div className="menu-card-foot">
                          {qty > 0 && (
                            <span className="menu-qty-pill">
                              {t('In cart')}: {qty}
                            </span>
                          )}
                          <button
                            type="button"
                            className={'menu-add-btn ' + (isReplacing ? 'primary' : 'outline')}
                            disabled={busy || isAdding}
                            onClick={() => select(d.id, isReplacing)}
                          >
                            {isReplacing
                              ? t('Replace')
                              : isAdded
                                ? t('Added')
                                : qty > 0
                                  ? t('+ Add more')
                                  : t('+ Add')}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
        </div>
      )}
    </div>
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
  const { t } = useLanguage();
  return (
    <Dialog title={t('Browse menu')} close={close}>
      <MenuBrowser
        token={token}
        cuisine={cuisine}
        busy={busy}
        add={async (dish, replace) => {
          await add(dish, replace);
          close();
        }}
      />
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
  const paymentLabels: Record<string, string> = {
    upi: 'UPI',
    card: 'Card',
    bank: 'Bank',
    cod: 'Cash on Delivery',
  };
  const payLabel = order.payment_method ? paymentLabels[order.payment_method] || '' : '';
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
        {payLabel ? ` · ${t(payLabel)}` : ''}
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
