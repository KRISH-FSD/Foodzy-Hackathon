'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import {
  Send,
  Sparkles,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  UserCog,
  LogOut,
  MapPin,
  Shield,
  UtensilsCrossed,
  ShoppingCart,
  History,
  Plus,
} from 'lucide-react';
import { CUISINES } from '@twiggy/shared';
import type { CartState, OrderDetail, UserProfile } from '@/lib/types';
import { AuthProfileModal } from './AuthProfileModal';
import { ToolCallTrace } from './ToolCallTrace';
import { CartAndOrderPanel } from './CartAndOrderPanel';

interface SearchRestaurantItem {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  is_open: boolean;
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
}

export function GenieWorkspace() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [cart, setCart] = useState<CartState | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderDetail | null>(null);
  const [usualText, setUsualText] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'cart' | 'menu'>('cart');
  const [catalog, setCatalog] = useState<SearchRestaurantItem[]>([]);
  const [cuisineFilter, setCuisineFilter] = useState<string>('');
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Restore session from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('twiggy_token');
    if (saved) {
      fetch('/api/auth/me', { headers: { Authorization: `Bearer ${saved}` } })
        .then(async (res) => {
          if (!res.ok) throw new Error('expired');
          const data = await res.json();
          setToken(saved);
          setUser(data.user);
        })
        .catch(() => {
          localStorage.removeItem('twiggy_token');
        });
    }
  }, []);

  const refreshCart = useCallback(async () => {
    if (!token) return;
    const res = await fetch('/api/cart', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      setCart(await res.json());
    }
  }, [token]);

  const refreshLatestOrder = useCallback(async () => {
    if (!token) return;
    const res = await fetch('/api/orders', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      const data = await res.json();
      if (data.orders?.length > 0) {
        setActiveOrder(data.orders[0]);
      }
    }
  }, [token]);

  const fetchOrderById = useCallback(
    async (orderId: string) => {
      if (!token) return;
      const res = await fetch(`/api/orders/${orderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setActiveOrder(await res.json());
      }
    },
    [token]
  );

  const loadMemory = useCallback(async () => {
    if (!token) return;
    const res = await fetch('/api/preferences/memory', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = await res.json();
      if (data.has_history && data.recent_orders?.length > 0) {
        const last = data.recent_orders[0];
        const firstDish = last.items?.[0]?.dish_name ?? 'meal';
        setUsualText(`Order my usual (${firstDish} from ${last.restaurant_name})`);
      }
    }
  }, [token]);

  const loadCatalog = useCallback(async () => {
    if (!token) return;
    const params = new URLSearchParams({ limit: '12' });
    if (cuisineFilter) params.set('cuisine', cuisineFilter);
    const res = await fetch(`/api/restaurants?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = await res.json();
      setCatalog(data.restaurants ?? []);
    }
  }, [token, cuisineFilter]);

  useEffect(() => {
    if (!token) return;
    void refreshCart();
    void refreshLatestOrder();
    void loadMemory();
  }, [token, refreshCart, refreshLatestOrder, loadMemory]);

  useEffect(() => {
    if (token && rightTab === 'menu') {
      void loadCatalog();
    }
  }, [token, rightTab, cuisineFilter, loadCatalog]);

  const chatHeaders = useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : undefined),
    [token]
  );

  const { messages, input, setInput, handleInputChange, handleSubmit, append, status, error } =
    useChat({
      api: '/api/chat',
      headers: chatHeaders,
      onFinish: async (msg) => {
        await refreshCart();
        await refreshLatestOrder();
        if (speakReplies && typeof window !== 'undefined' && 'speechSynthesis' in window && msg.content) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(msg.content.slice(0, 320));
          window.speechSynthesis.speak(utter);
        }
      },
    });

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Bonus: Time-of-day contextual + Hinglish quick suggestions
  const quickSuggestions = useMemo(() => {
    const hour = new Date().getHours();
    const timeSuggestion =
      hour < 11
        ? 'Crispy breakfast dosa under ₹350, fast delivery'
        : hour < 16
        ? 'Quick lunch under ₹300 arriving within 30 minutes'
        : hour < 19
        ? 'Evening street food snack & chai vibes under ₹250'
        : 'Spicy dinner under ₹350 within 35 mins';

    return [
      timeSuggestion,
      'Kuch spicy aur ₹300 ke andar bhejo, peanut bilkul nahi',
      'Jain food without gluten',
      'Order 10 paneer biryanis for the office',
    ];
  }, []);

  // Bonus: Web Speech API Voice Input
  function toggleVoiceInput() {
    if (typeof window === 'undefined') return;
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Speech recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    const recognition = new (SpeechRec as new () => {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    })();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setInput(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  async function quickAddFromCatalog(dishId: string) {
    if (!token) return;
    const res = await fetch('/api/cart/items', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: false }),
    });
    if (res.status === 409) {
      if (confirm('Your cart has items from another restaurant. Replace cart?')) {
        await fetch('/api/cart/items', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: true }),
        });
      }
    }
    await refreshCart();
    setRightTab('cart');
  }

  function handleLogout() {
    localStorage.removeItem('twiggy_token');
    setToken(null);
    setUser(null);
    setCart(null);
    setActiveOrder(null);
  }

  if (!token || !user) {
    return (
      <AuthProfileModal
        mode="auth"
        token={null}
        user={null}
        onAuthenticated={(newToken, newUser) => {
          localStorage.setItem('twiggy_token', newToken);
          setToken(newToken);
          setUser(newUser);
        }}
        onProfileUpdated={() => {}}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f7f8fa]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500 text-white font-black shadow-xs">
              TG
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight text-slate-900">
                  Twiggy Genie
                </h1>
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-700">
                  MCP Streamable HTTP
                </span>
              </div>
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-orange-500" />
                {user.city} • {user.address}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
              <Shield className="w-3 h-3" />
              {user.diet.toUpperCase()}
              {user.allergens.length > 0 ? ` • No ${user.allergens.join(', ')}` : ''}
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
              Budget ₹{user.default_budget}
            </span>

            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <UserCog className="w-3.5 h-3.5 text-orange-500" />
              Profile & MCP Token
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        {/* Chat Column */}
        <section className="lg:col-span-7 xl:col-span-8 flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden h-[calc(100vh-7rem)]">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-orange-500" />
              <span className="text-sm font-bold text-slate-900">Genie Assistant</span>
              <span className="text-[11px] text-slate-400">
                English &amp; Hinglish • Code-enforced guardrails
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSpeakReplies((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium border ${
                speakReplies
                  ? 'border-orange-300 bg-orange-50 text-orange-700'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
            >
              {speakReplies ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Voice Reply
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="rounded-2xl border border-orange-100 bg-gradient-to-br from-orange-50/80 to-white p-5 space-y-3">
                <h2 className="text-base font-bold text-slate-900">
                  Hi {user.name.split(' ')[0]}! What are you craving in {user.city}?
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Genie checks every dish against your <strong>{user.diet}</strong> diet
                  {user.allergens.length > 0
                    ? ` and blocks ${user.allergens.join(', ')} allergens`
                    : ''}{' '}
                  via MCP tools, previews your cart before ordering, and pushes live delivery updates.
                </p>

                {usualText && (
                  <button
                    type="button"
                    onClick={() => append({ role: 'user', content: usualText })}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-orange-600"
                  >
                    <History className="w-3.5 h-3.5" />
                    {usualText}
                  </button>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {quickSuggestions.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => append({ role: 'user', content: prompt })}
                      className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-left text-xs text-slate-700 hover:border-orange-300 hover:bg-orange-50 transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm ${
                    m.role === 'user'
                      ? 'bg-orange-500 text-white'
                      : 'bg-slate-100/80 text-slate-800 border border-slate-200/70'
                  }`}
                >
                  {m.parts?.map((part, idx) => {
                    if (part.type === 'tool-invocation') {
                      return (
                        <ToolCallTrace
                          key={part.toolInvocation.toolCallId || idx}
                          invocation={part.toolInvocation as any}
                        />
                      );
                    }
                    if (part.type === 'text') {
                      return (
                        <div key={idx} className="whitespace-pre-wrap leading-relaxed text-[13px]">
                          {part.text}
                        </div>
                      );
                    }
                    return null;
                  })}
                  {(!m.parts || m.parts.length === 0) && m.content && (
                    <div className="whitespace-pre-wrap leading-relaxed text-[13px]">
                      {m.content}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {error.message || 'Genie could not respond. Check that an LLM API key is configured in .env.'}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-slate-100 bg-white p-3 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleVoiceInput}
              title="Voice Ordering (Speech-to-Text)"
              className={`rounded-xl p-2.5 border transition-colors ${
                listening
                  ? 'border-red-400 bg-red-50 text-red-600 animate-pulse'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              value={input}
              onChange={handleInputChange}
              placeholder="Ask Genie: e.g. 'Order spicy dosa under ₹300 in 30 mins' or 'yes' to confirm..."
              className="flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={status === 'streaming' || status === 'submitted' || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>
        </section>

        {/* Right Panel: Cart / Safe Menu Explorer */}
        <aside className="lg:col-span-5 xl:col-span-4 flex flex-col gap-3">
          <div className="flex rounded-xl bg-white p-1 border border-slate-200 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRightTab('cart')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                rightTab === 'cart' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              Cart &amp; Live Tracker ({cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setRightTab('menu')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                rightTab === 'menu' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <UtensilsCrossed className="w-3.5 h-3.5" />
              Safe Menu ({user.city})
            </button>
          </div>

          {rightTab === 'cart' ? (
            <CartAndOrderPanel
              token={token}
              cart={cart}
              activeOrder={activeOrder}
              onRefreshCart={refreshCart}
              onOrderCreated={fetchOrderById}
              onOrderUpdated={setActiveOrder}
            />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3 max-h-[calc(100vh-11rem)] overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Safe Restaurants</h3>
                <select
                  value={cuisineFilter}
                  onChange={(e) => setCuisineFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-xs bg-white"
                >
                  <option value="">All Cuisines</option>
                  {CUISINES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-3">
                {catalog.map((rest) => (
                  <div
                    key={rest.id}
                    className="rounded-xl border border-slate-200 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          {rest.name}{' '}
                          <span className="font-mono text-[10px] text-slate-400">{rest.id}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {rest.cuisine} • ★ {rest.rating} • {rest.min_eta_minutes}+ mins
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          rest.is_open ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {rest.is_open ? 'OPEN' : 'CLOSED'}
                      </span>
                    </div>

                    <div className="space-y-1">
                      {rest.matching_safe_dishes.slice(0, 3).map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-800">{d.name}</div>
                            <div className="text-[10px] text-slate-500">
                              ₹{d.price} • {d.eta_minutes}m • Spice {d.spice_level}/5
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => quickAddFromCatalog(d.id)}
                            className="inline-flex items-center gap-0.5 rounded-lg bg-orange-500 px-2 py-1 text-[11px] font-semibold text-white hover:bg-orange-600"
                          >
                            <Plus className="w-3 h-3" /> Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </main>

      {showProfileModal && (
        <AuthProfileModal
          mode="profile"
          token={token}
          user={user}
          onClose={() => setShowProfileModal(false)}
          onAuthenticated={() => {}}
          onProfileUpdated={(updated) => {
            setUser(updated);
            void refreshCart();
            void loadCatalog();
          }}
        />
      )}
    </div>
  );
}
