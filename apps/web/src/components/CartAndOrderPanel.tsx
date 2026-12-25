'use client';

import { useEffect, useState } from 'react';
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Users,
  Copy,
  Check,
  XCircle,
  Truck,
} from 'lucide-react';
import type { CartState, OrderDetail, OrderPreview } from '@/lib/types';

interface CartAndOrderPanelProps {
  token: string;
  cart: CartState | null;
  activeOrder: OrderDetail | null;
  onRefreshCart: () => Promise<void>;
  onOrderCreated: (orderId: string) => Promise<void>;
  onOrderUpdated: (order: OrderDetail) => void;
}

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

export function CartAndOrderPanel({
  token,
  cart,
  activeOrder,
  onRefreshCart,
  onOrderCreated,
  onOrderUpdated,
}: CartAndOrderPanelProps) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [groupLink, setGroupLink] = useState<string | null>(null);
  const [copiedGroup, setCopiedGroup] = useState(false);

  // Subscribe to SSE live order stream (G3)
  useEffect(() => {
    if (!activeOrder || activeOrder.status === 'DELIVERED' || activeOrder.status === 'CANCELLED') {
      return;
    }

    const url = `/api/orders/${activeOrder.order_id}/stream?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);

    es.onmessage = async () => {
      try {
        const res = await fetch(`/api/orders/${activeOrder.order_id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const updated = (await res.json()) as OrderDetail;
          onOrderUpdated(updated);
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    es.onerror = () => {
      es.close();
    };

    return () => {
      es.close();
    };
  }, [activeOrder?.order_id, activeOrder?.status, token, onOrderUpdated]);

  async function updateQty(dishId: string, quantity: number, mode: 'set' | 'remove') {
    setBusy(true);
    setError(null);
    setPreview(null);
    setHighValueChecked(false);
    try {
      const res = await fetch('/api/cart/items', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dish_id: dishId, quantity, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Cart update failed');
      await onRefreshCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update cart');
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview() {
    setBusy(true);
    setError(null);
    setHighValueChecked(false);
    try {
      const res = await fetch('/api/orders/preview', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Preview failed');
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  }

  async function handlePlaceOrder() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          high_value_confirmed: preview.requires_high_value_confirm ? highValueChecked : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Order placement failed');
      setPreview(null);
      setHighValueChecked(false);
      await onRefreshCart();
      await onOrderCreated(data.order_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order placement failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelOrder(orderId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Cancel failed');
      onOrderUpdated(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel order');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateGroupLink() {
    if (!cart?.restaurant?.id) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/group-orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ restaurant_id: cart.restaurant.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not create group link');
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      setGroupLink(`${origin}/group/${data.share_code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Group order creation failed');
    } finally {
      setBusy(false);
    }
  }

  const currentStepIdx = activeOrder
    ? STEPS.indexOf(activeOrder.status as (typeof STEPS)[number])
    : -1;

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Live Cart Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-orange-500" />
            <h3 className="text-sm font-bold text-slate-900">Live Cart</h3>
          </div>
          {cart?.eta_minutes && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
              <Clock className="w-3 h-3" /> {cart.eta_minutes} min ETA
            </span>
          )}
        </div>

        {!cart || cart.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
            Your cart is empty. Ask Genie to search dishes or pick from Safe Menu!
          </div>
        ) : (
          <>
            {cart.restaurant && (
              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <div>
                  <div className="font-semibold text-slate-900">{cart.restaurant.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {cart.restaurant.cuisine} • {cart.restaurant.city}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCreateGroupLink}
                  disabled={busy}
                  title="Share a group order link with friends"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  <Users className="w-3.5 h-3.5 text-orange-500" />
                  Group Link
                </button>
              </div>
            )}

            {groupLink && (
              <div className="rounded-xl border border-orange-200 bg-orange-50 p-2.5 text-xs space-y-1">
                <div className="font-semibold text-orange-900">Share with friends to add items:</div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded bg-white px-2 py-1 text-[11px] border border-orange-200">
                    {groupLink}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(groupLink);
                      setCopiedGroup(true);
                      setTimeout(() => setCopiedGroup(false), 1500);
                    }}
                    className="rounded-lg bg-orange-500 px-2 py-1 text-[11px] font-semibold text-white hover:bg-orange-600"
                  >
                    {copiedGroup ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2.5 w-2.5 rounded-xs border ${
                          item.veg_type === 'veg'
                            ? 'border-emerald-600 bg-emerald-500'
                            : item.veg_type === 'egg'
                            ? 'border-amber-600 bg-amber-500'
                            : 'border-red-600 bg-red-500'
                        }`}
                      />
                      <span className="truncate font-semibold text-slate-800">{item.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      ₹{item.unit_price} each • Spice {item.spice_level}/5
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        updateQty(item.dish_id, item.quantity - 1, item.quantity <= 1 ? 'remove' : 'set')
                      }
                      className="rounded-md border border-slate-200 p-1 hover:bg-slate-100"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-5 text-center font-semibold">{item.quantity}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, item.quantity + 1, 'set')}
                      className="rounded-md border border-slate-200 p-1 hover:bg-slate-100"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => updateQty(item.dish_id, 0, 'remove')}
                      className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-100 pt-2.5 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span>₹{cart.subtotal}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Delivery Fee</span>
                <span className="text-emerald-600 font-medium">FREE</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 pt-1">
                <span>Total</span>
                <span>₹{cart.total_amount}</span>
              </div>
            </div>

            {cart.budget_warning && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Exceeds your default budget of ₹{cart.budget_limit}.
                </span>
              </div>
            )}

            {!preview ? (
              <button
                type="button"
                disabled={busy}
                onClick={handlePreview}
                className="w-full rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Preview Order (Generate Confirmation ID)
              </button>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Ready to Place ({preview.confirmation_id.slice(0, 14)}…)</span>
                </div>

                {preview.requires_high_value_confirm && (
                  <label className="flex items-start gap-2 rounded-lg bg-amber-100/80 p-2 text-[11px] text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      High-value guard (&gt; ₹2,000): I explicitly confirm placing this ₹
                      {preview.total_amount} order.
                    </span>
                  </label>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy || (preview.requires_high_value_confirm && !highValueChecked)}
                    onClick={handlePlaceOrder}
                    className="flex-1 rounded-xl bg-orange-500 py-2 text-xs font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                  >
                    Confirm & Place Order
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Live Order Tracker (G3) */}
      {activeOrder && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-orange-500" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Order {activeOrder.order_id}
                </h3>
                <p className="text-[11px] text-slate-500">{activeOrder.restaurant_name}</p>
              </div>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                activeOrder.status === 'CANCELLED'
                  ? 'bg-red-100 text-red-700'
                  : activeOrder.status === 'DELIVERED'
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-orange-100 text-orange-700'
              }`}
            >
              {activeOrder.status.replace(/_/g, ' ')}
            </span>
          </div>

          {activeOrder.status !== 'CANCELLED' && (
            <div className="grid grid-cols-5 gap-1 pt-1">
              {STEPS.map((step, i) => {
                const done = currentStepIdx >= i;
                return (
                  <div key={step} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full transition-colors ${
                        done ? 'bg-orange-500' : 'bg-slate-200'
                      }`}
                    />
                    <div className="text-[9px] font-medium text-slate-500 truncate">
                      {step.replace(/_/g, ' ')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="max-h-32 overflow-y-auto space-y-1.5 rounded-xl bg-slate-50 p-2.5 text-[11px]">
            {activeOrder.events.map((ev, idx) => (
              <div key={idx} className="flex items-start justify-between gap-2 text-slate-600">
                <span>
                  <strong className="text-slate-800">{ev.status}:</strong> {ev.message}
                </span>
              </div>
            ))}
          </div>

          {(activeOrder.status === 'PLACED' || activeOrder.status === 'ACCEPTED') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleCancelOrder(activeOrder.order_id)}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
            >
              <XCircle className="w-3.5 h-3.5" />
              Cancel Order
            </button>
          )}
        </div>
      )}
    </div>
  );
}
