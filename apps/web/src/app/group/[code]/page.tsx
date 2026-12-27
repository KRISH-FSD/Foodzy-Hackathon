'use client';

import { LanguagePicker, useLanguage } from '@/components/Language';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Users, Plus, ShoppingCart, ArrowLeft } from 'lucide-react';

interface GroupData {
  share_code: string;
  status: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  } | null;
  items: Array<{
    id: number;
    participant_name: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  total_amount: number;
  menu: Array<{
    id: string;
    name: string;
    veg_type: string;
    spice_level: number;
    allergens: string[];
    price: number;
    rating: number;
  }>;
}

export default function GroupOrderPage() {
  const { t } = useLanguage();
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = params.code;
  const [busy, wait] = useState(false);
  const [group, setGroup] = useState<GroupData | null>(null);
  const [participantName, setParticipantName] = useState('Friend');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadGroup = useCallback(async () => {
    const res = await fetch(`/api/group-orders/${code}`);
    if (!res.ok) {
      setError('Group order link not found.');
      return;
    }
    setGroup(await res.json());
  }, [code]);

  useEffect(() => {
    function refresh() {
      void loadGroup().catch(() => setError('Group unavailable. Check your connection.'));
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [loadGroup]);

  async function run(action: () => Promise<void>) {
    wait(true);
    try {
      await action();
    } catch {
      setError('Connection interrupted. Check your basket before trying again.');
    } finally {
      wait(false);
    }
  }

  async function addItem(dishId: string) {
    setError(null);
    const res = await fetch(`/api/group-orders/${code}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        participant_name: participantName || 'Guest',
        dish_id: dishId,
        quantity: 1,
      }),
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.message || 'Could not add item');
      return;
    }
    setGroup(await res.json());
  }

  async function importToHostCart() {
    const token = localStorage.getItem('twiggy_token');
    if (!token) {
      setError('Log in on the main Twiggy Genie page as the host to import items.');
      return;
    }
    const res = await fetch(`/api/group-orders/${code}/import`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.message || 'Import failed');
      return;
    }
    const skippedMsg =
      data.skipped?.length > 0
        ? ` (${data.skipped.length} item(s) blocked by host diet/allergen guardrails)`
        : '';
    setStatusMsg(`Imported into host cart${skippedMsg}! Redirecting...`);
    setTimeout(() => router.push('/'), 1200);
  }

  return (
    <div className="min-h-screen bg-[#faf8f7] p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => router.push('/')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />  {t("Back to Genie Chat")} </button><LanguagePicker/>
          <span className="rounded-full bg-orange-100 px-3 py-1 text-sm font-bold text-orange-700">
            {t("Group order ·")} {code.slice(0, 6)}
          </span>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700">
            {statusMsg}
          </div>
        )}

        {group && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
            <div className="md:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
              <div>
                <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Users className="w-5 h-5 text-orange-500" />
                  {group.restaurant?.name}
                </h1>
                <p className="text-sm text-slate-500">
                  {group.restaurant?.cuisine} • {group.restaurant?.city}
                </p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">{t("Your Name")}</label>
                <input
                  value={participantName}
                  onChange={(e) => setParticipantName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
                {group.menu.map((dish) => (
                  <div
                    key={dish.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 text-sm"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{t(dish.name)}</div>
                      <div className="text-[13px] text-slate-500">
                        ₹{dish.price} • {dish.veg_type.toUpperCase()}  {t("• Spice")} {dish.spice_level}/5
                        {dish.allergens.length > 0 ? ` • Allergens: ${dish.allergens.join(', ')}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || group.status !== 'OPEN'}
                      onClick={() => run(() => addItem(dish.id))}
                      className="inline-flex items-center gap-1 rounded-lg bg-orange-500 px-2.5 py-1.5 font-semibold text-white hover:bg-orange-600"
                    >
                      <Plus className="w-3.5 h-3.5" />  {t("Add")} </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="md:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 space-y-4 h-fit">
              <h2 className="text-sm font-bold text-slate-900">{t("Group Basket")}</h2>
              {group.items.length === 0 ? (
                <p className="text-sm text-slate-400">{t("No items added yet.")}</p>
              ) : (
                <div className="divide-y divide-slate-100 text-sm">
                  {group.items.map((item) => (
                    <div key={item.id} className="flex justify-between py-2">
                      <div>
                        <div className="font-semibold text-slate-800">
                          {item.quantity}{t("x")} {t(item.dish_name)}
                        </div>
                        <div className="text-[13px] text-slate-500">
                          {t("Added by")} {item.participant_name}
                        </div>
                      </div>
                      <span className="font-semibold">₹{item.line_total}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="border-t border-slate-100 pt-3 flex justify-between text-sm font-bold">
                <span>{t("Group Total")}</span>
                <span>₹{group.total_amount}</span>
              </div>

              <button
                type="button"
                onClick={() => run(importToHostCart)}
                disabled={busy || group.items.length === 0 || group.status !== 'OPEN'}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                {t(group.status === 'OPEN' ? 'Host: Import Safe Items to My Cart' : 'Group imported')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
