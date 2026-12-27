'use client';

import { LanguagePicker, useLanguage } from '@/components/Language';
import { VoiceRoom } from './VoiceRoom';
import { approves } from '@/lib/indic';
import { useConversation } from './useConversation';
import { DeliveryMap } from './DeliveryMap';
import { PhotoSearch } from './PhotoSearch';
import { FoodCards } from './FoodCards';
import { GenieFace } from './GenieFace';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import {
  ArrowUp,
  ArrowUpRight,
  Bike,
  Camera,
  ChevronDown,
  History,
  Leaf,
  MapPin,
  Mic,
  ShoppingBag,
  Shield,
  Sparkle,
  SquarePen,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { request, tool } from '@/lib/client';
import type { CartState, OrderDetail, UserProfile } from '@/lib/types';
import { AuthProfileModal, Dialog } from './AuthProfileModal';
import { CartAndOrderPanel, FoodMenu, Tracker } from './CartAndOrderPanel';
import { ToolCallTrace } from './ToolCallTrace';

type Session = { token: string; user: UserProfile };
const key = 'twiggy_token';
const terminal = ['DELIVERED', 'CANCELLED'];

async function restore(signal: AbortSignal) {
  // Next may start before the API finishes seeding. Retry only a read,
  // never guest creation, cart edits or checkout.
  for (const delay of [0, 500, 1000, 2000, 4000, 6000, 8000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    signal.throwIfAborted();
    const health = await fetch('/api/health', {
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
    }).catch(() => null);
    if (health?.ok) break;
    if (delay === 8000) throw Error('API unavailable');
  }
  signal.throwIfAborted();
  const token = localStorage.getItem(key);
  if (token) {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (res.ok) return { token, user: (await res.json()).user };
    if (res.status !== 401) throw Error('Session unavailable');
  }
  const guest = await request('eval/token', undefined, {
    city: 'Bengaluru',
    diet: 'veg',
    allergens: ['peanut'],
  });
  signal.throwIfAborted();
  localStorage.setItem(key, guest.token);
  return guest;
}

export function GenieWorkspace() {
  const { t } = useLanguage();
  const [session, set] = useState<Session>();
  const [error, fail] = useState(false);
  const [version, reset] = useState(0);
  useEffect(() => {
    let pending: AbortController | undefined;
    const sync = () => {
      pending?.abort();
      pending = new AbortController();
      const { signal } = pending;
      fail(false);
      restore(signal)
        .then((s) => {
          if (!signal.aborted) set(s);
        })
        .catch(() => {
          if (!signal.aborted) fail(true);
        });
    };
    const timer = setTimeout(sync, 0);
    function changed(e: StorageEvent) {
      if (e.key === key) {
        set(undefined);
        sync();
      }
    }
    window.addEventListener('storage', changed);
    return () => {
      pending?.abort();
      clearTimeout(timer);
      window.removeEventListener('storage', changed);
    };
  }, [version]);
  if (!session)
    return (
      <main className="grid h-dvh place-content-center justify-items-center gap-4">
        <div className="sprite mascot" />
        {error ? (
          <>
            <p role="alert">{t("Can’t reach Twiggy. Check that the API is running.")}</p>
            <button className="outline" onClick={() => location.reload()}>
              {t("Retry")} </button>
          </>
        ) : (
          'Getting the menu ready…'
        )}
      </main>
    );
  return (
    <Workspace
      key={session.user.id + '-' + version}
      {...session}
      save={(token, user) => {
        localStorage.setItem(key, token);
        set({ token, user });
        reset((v) => v + 1);
      }}
      logout={() => {
        localStorage.removeItem(key);
        set(undefined);
        reset((v) => v + 1);
      }}
    />
  );
}

function Workspace({
  token,
  user,
  save,
  logout,
}: Session & { save: (token: string, user: UserProfile) => void; logout: () => void }) {
  const { t,lang } = useLanguage();
  const [modal, show] = useState<'profile' | 'menu' | 'orders' | 'photo'>();
  const [drawer, toggle] = useState(false);
  const [cuisine, filter] = useState('');
  const [cart, setCart] = useState<CartState | null>(null);
  const [history, orders] = useState<OrderDetail[]>([]);
  const [mutating, wait] = useState(false);
  const [problem, fail] = useState('');
  const [speaking, speak] = useState(false);
  const [invalid, invalidate] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const [mappedId, mapOrder] = useState<string>();
  const mapped = history.find((o) => o.order_id === mappedId);
  const active = history.find((o) => !terminal.includes(o.status)) || history[0];
  const usual = history.find((o) => o.status !== 'CANCELLED');
  const count = cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;
  const refresh = useCallback(async () => {
    try {
      const [basket, data] = await Promise.all([tool(token, 'view_cart'), request('orders', token)]);
      setCart(basket);
      orders(data.orders);
    } catch (e) {
      fail((e as Error).message);
    }
  }, [token]);
  useEffect(() => {
    void refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);
  const liveId = active && !terminal.includes(active.status) ? active.order_id : undefined;
  useEffect(() => {
    if (!liveId) return;
    const abort = new AbortController();
    // Some proxies buffer SSE until the response closes. Fetch only order
    // status while the stream is silent, leaving the cart untouched.
    let lastEvent = Date.now();
    let polling = false;
    const fallback = setInterval(async () => {
      if (polling || Date.now() - lastEvent < 5500) return;
      polling = true;
      const started = Date.now();
      try {
        const data = await request('orders', token);
        if (!abort.signal.aborted && lastEvent < started) orders(data.orders);
      } catch {
        // Keep the stream and retry on the next tick.
      } finally {
        polling = false;
      }
    }, 3000);
    let retry: ReturnType<typeof setTimeout>;
    async function stream() {
      try {
        const res = await fetch('/api/orders/' + liveId + '/stream', {
          headers: { Authorization: 'Bearer ' + token },
          signal: abort.signal,
        });
        if (!res.ok || !res.body) throw Error();
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        while (!abort.signal.aborted) {
          const chunk = await reader.read();
          if (chunk.done) break;
          if (chunk.value.includes('data:')) {
            lastEvent = Date.now();
            await refresh();
          }
        }
      } catch {
        /* Reconnect below and fetch any missed state. */
      }
      if (!abort.signal.aborted)
        retry = setTimeout(() => {
          void refresh();
          void stream();
        }, 2500);
    }
    void stream();
    return () => {
      abort.abort();
      clearInterval(fallback);
      clearTimeout(retry);
    };
  }, [liveId, token, refresh]);

  const replyRef = useRef<(message: string, read: boolean) => void>(() => {});
  const { messages, input, setInput, append, status, error, setMessages } = useChat({
    api: '/api/chat',
    headers: { Authorization: 'Bearer ' + token },
    experimental_prepareRequestBody: ({ messages }) => ({
      language: lang,
      messages: messages.slice(-2).map(({ role, content, annotations }) => ({
        role,
        content,
        annotations: invalid ? undefined : annotations,
      })),
    }),
    onFinish: async (msg) => {
      invalidate(false);
      replyRef.current(msg.content, speaking);
      await refresh();
    },
    onError: () => {
      voice.stop();
      void refresh();
    },
  });
  const busy = mutating || status === 'streaming' || status === 'submitted';
  const last = messages.at(-1);
  const ticket =
    last?.role === 'assistant' && !invalid && !busy
      ? (last.annotations?.at(-1) as { state?: { second?: boolean; total_amount: number } } | undefined)
      : undefined;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, active?.status, busy]);
  function send(content: string) {
    if (busy || !content.trim()) return;
    setInput('');
    fail('');
    toggle(false);
    show(undefined);
    void append({ role: 'user', content: content.trim() });
  }
  function menu(value = '') {
    filter(value);
    show('menu');
  }
  async function change(args: Record<string, unknown>) {
    wait(true);
    fail('');
    try {
      setCart(await tool(token, 'add_to_cart', args));
      invalidate(true);
    } finally {
      wait(false);
    }
  }
  async function cancel() {
    if (!active || busy) return;
    wait(true);
    try {
      await tool(token, 'cancel_order', { order_id: active.order_id });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      await refresh();
      wait(false);
    }
  }
  const voice = useConversation(
    fail,
    (text) => setInput((previous) => [previous.trim(), text].filter(Boolean).join(' ')),
    (text) => {
      if (ticket?.state && approves(text)) {
        voice.stop();
        setInput(text);
        fail('Check the total and tap Confirm or send your reply.');
      } else send(text);
    },
    busy || !!modal || drawer,
    token,
  );
  replyRef.current = voice.reply;
  const { listening, talking } = voice;
  const face = talking ? 'speaking' : listening ? 'listening' : busy ? 'thinking' : 'ready';
  function openMap(id: string) {
    voice.stop();
    mapOrder(id);
  }
  const tracker = active && (
    <Tracker order={active} cancel={cancel} map={() => openMap(active.order_id)} />
  );
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      timeZone: 'Asia/Kolkata',
      hourCycle: 'h23',
    }).format(new Date()),
  );
  const meal = hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : hour < 19 ? 'snack' : 'dinner';
  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <span className="sprite logo" />
          Twiggy&nbsp;<em>Genie</em>
        </div>
        <button className="location" onClick={() => show('profile')}>
          <MapPin />
          {user.city}
          <ChevronDown />
        </button>
        <LanguagePicker compact disabled={busy}/>
        <button className="orders" aria-label={t("Orders")} onClick={() => show('orders')}>
          <History />
          <span>{t("Orders")}</span>
        </button>
        <button className="mobile bag" aria-label={t("Open cart")} onClick={() => toggle(true)}>
          <ShoppingBag />
          {count}
        </button>
        <button
          className="avatar"
          aria-label={t("Profile and sign in")}
          title={user.email || 'Sign in or create an account'}
          onClick={() => show('profile')}
        >
          <User />
        </button>
      </header>
      <main className="chat">
        <div className="toolbar">
          <GenieFace state={face} />
          <b>{t("Genie chat")}</b>
          <button
            className="inline"
            onClick={() => {
              if (!window.speechSynthesis) return fail('Voice replies are unavailable in this browser.');
              voice.stop();
              speak(!speaking);
            }}
          >
            {speaking ? <Volume2 /> : <VolumeX />}{t("Voice")} {t(speaking ? 'on' : 'off')}
          </button>
          <button
            aria-label={t("New chat")}
            title={t("New chat")}
            onClick={() => {
              voice.stop();
              setMessages([]);
              fail('');
              setInput('');
            }}
            disabled={busy}
          >
            <SquarePen />
          </button>
          <button className="mobile edit ml-auto" onClick={() => menu()}>
            {t("Menu")} </button>
        </div>
        <section className="conversation">
          {!messages.length ? (
            <div className="welcome">
              <GenieFace state={face} hero />
              <h1>
                {lang==='en'?<>What are you <em>craving?</em></>:t('What are you craving?')}
              </h1>
              <p>{t("Tell me what sounds good, or pick a favourite below.")}</p>
              <div className="cuisines">
                {['Biryani', 'South Indian', 'Chinese', 'Desserts'].map((c) => (
                  <button key={c} onClick={() => menu(c)}>
                    <span>
                      {t(c)}
                      <ArrowUpRight />
                    </span>
                  </button>
                ))}
              </div>
              <div className="quick">
                <button onClick={() => send('Suggest lunch under ₹500')}>
                  <Sparkle size={16} />
                  {t("Show picks")} </button>
                <button onClick={() => send('A ' + meal + ' under ₹300')}>
                  <Leaf color="#488b22" />
                  {t("Under ₹300")} </button>
                <button onClick={() => send('Something spicy for ' + meal)}>
                  <span className="sprite chilli" />
                  {t("Something spicy")} </button>
                <button onClick={() => send('Quick delivery for ' + meal)}>
                  <Bike color="#fc7019" />
                  {t("Quick delivery")} </button>
              </div>
              {usual && (
                <button className="edit mt-3" onClick={() => send('Order my usual')}>
                  {t("Your usual from")} {usual.restaurant_name}
                </button>
              )}
              {liveId && tracker}
            </div>
          ) : (
            <div className="messages">
              {messages.map((m) => (
                <article className={m.role} key={m.id}>
                  {m.role === 'assistant' && (
                    <b className="inline">
                      <Sparkle color="#fc7019" size={18} />
                      Genie
                    </b>
                  )}
                  {m.parts?.map((part, i) =>
                    part.type === 'tool-invocation' ? (
                      <ToolCallTrace key={i} invocation={part.toolInvocation} />
                    ) : null,
                  )}
                  <p>
                    {m.content.endsWith('Which dish would you like?') &&
                    (m.annotations?.at(-1) as { cards?: unknown })?.cards
                      ? 'Which dish would you like?'
                      : m.content}
                  </p>
                  {m.role === 'assistant' && (
                    <FoodCards
                      annotation={m.annotations?.at(-1)}
                      busy={busy || m.id !== last?.id}
                      add={async (args) => {
                        await change(args);
                        send('Preview order');
                      }}
                    />
                  )}
                </article>
              ))}
              {ticket?.state && (
                <div className="flex gap-2">
                  <button className="primary" onClick={() => send('yes')}>
                    {t(ticket.state.second ? 'Confirm again' : 'Confirm order')} · ₹
                    {ticket.state.total_amount}
                  </button>
                  <button className="outline" onClick={() => send('no')}>
                    {t("No thanks")} </button>
                </div>
              )}
              {status === 'submitted' && <p role="status">{t("Checking your request…")}</p>}
              {tracker}
              <div ref={end} />
            </div>
          )}
        </section>
        <footer>
          {(error || problem) && <p role="alert">{t(problem || error?.message || '')}</p>}
          {voice.mode === 'live' ? (
            <VoiceRoom
              voice={voice}
              name={user.email ? user.name.split(' ')[0] : ''}
              review={!!ticket?.state || !!last?.annotations?.length}
              busy={busy}
              submit={(content) => {
                if (ticket?.state && approves(content)) {
                  voice.stop();
                  setInput(content);
                  fail('Check the total and tap Confirm or send your reply.');
                } else send(content);
              }}
            />
          ) : (
            <>
              <div className="voice-controls">
                <button
                  className="inline"
                  disabled={busy}
                  onClick={() => {
                    voice.stop();
                    show('photo');
                  }}
                >
                  <Camera size={15} />
                  {t('Snap & Order')}{' '}
                </button>
                <button
                  className="inline"
                  aria-pressed={false}
                  disabled={busy || !!input.trim()}
                  onClick={() => {
                    fail('');
                    voice.resume();
                  }}
                >
                  <Mic size={15} />
                  {t('Live voice')}
                </button>
                {voice.supported && voice.mode === 'off' && (
                  <select className="speech-engine" aria-label={t('Speech recognition')}
                    value={voice.local ? 'local' : 'browser'}
                    onChange={e => { fail(''); voice.browserSpeech(e.target.value === 'browser'); }}>
                    <option value="local">Whisper</option>
                    <option value="browser">{t('Browser speech')}</option>
                  </select>
                )}
                {talking && (
                  <button className="edit" onClick={voice.stop}>
                    {t('Stop audio')}{' '}
                  </button>
                )}
              </div>
              {voice.mode === 'dictate' && (
                <div className="voice-dictate-pill" role="status">
                  <span className="voice-dictate-dot" aria-hidden="true" />
                  <span>{voice.partial ? t(voice.partial) : t(voice.transcribing ? 'Thinking…' : 'Listening…')}</span>
                  <button className="edit ml-auto" type="button" onClick={voice.stop}>
                    {t('Stop')}
                  </button>
                </div>
              )}
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (voice.mode === 'dictate') voice.stop();
                  send(input);
                }}
              >
                <input
                  aria-label={t('Message Genie')}
                  value={input}
                  maxLength={1500}
                  onChange={(e) => {
                    if (voice.mode === 'dictate') voice.stop();
                    setInput(e.target.value);
                  }}
                  placeholder={t(listening ? 'Listening…' : 'Ask Genie to find your next meal…')}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    fail('');
                    if (voice.mode === 'dictate') voice.stop();
                    else {
                      voice.interrupt();
                      voice.start('dictate');
                    }
                  }}
                  aria-label={t('Voice input')}
                >
                  <Mic />
                </button>
                <button aria-label={t('Send')} disabled={busy || !input.trim()}>
                  <ArrowUp />
                </button>
              </form>
            </>
          )}
          <div className="assurance">
            <Shield />
            {t("You’ll always confirm before ordering")} </div>
        </footer>
      </main>
      {drawer && <button aria-label={t("Dismiss")} className="scrim mobile" onClick={() => toggle(false)} />}
      <aside className={drawer ? 'rail open' : 'rail'}>
        <CartAndOrderPanel
          key={cart?.restaurant?.id}
          cart={cart}
          count={count}
          token={token}
          user={user}
          busy={busy}
          close={() => toggle(false)}
          menu={() => menu()}
          profile={() => show('profile')}
          preview={() => send('Preview order')}
          change={(dish_id, quantity) =>
            change({ dish_id, quantity, mode: 'set' }).catch((e) => fail(e.message))
          }
        >
          {liveId && tracker}
          {drawer && problem && <p role="alert">{problem}</p>}
        </CartAndOrderPanel>
      </aside>
      {mapped && <DeliveryMap order={mapped} close={() => mapOrder(undefined)} />}
      {modal === 'photo' && (
        <PhotoSearch close={() => show(undefined)} search={(term) => send('Find ' + term)} />
      )}
      {modal === 'profile' && (
        <AuthProfileModal
          token={token}
          user={user}
          close={() => show(undefined)}
          save={save}
          logout={logout}
        />
      )}
      {modal === 'menu' && (
        <FoodMenu
          token={token}
          cuisine={cuisine}
          busy={busy}
          close={() => show(undefined)}
          add={async (dish_id, replace_cart) => {
            await change({ dish_id, replace_cart });
            toggle(window.innerWidth <= 820);
          }}
        />
      )}
      {modal === 'orders' && (
        <Dialog title={t("Orders")} close={() => show(undefined)}>
          {!history.length && <p>{t("No orders yet.")}</p>}
          {history.map((o) => (
            <div className="mb-5" key={o.order_id}>
              <Tracker
                order={o}
                map={() => openMap(o.order_id)}
                cancel={async () => {
                  try {
                    await tool(token, 'cancel_order', { order_id: o.order_id });
                    await refresh();
                  } catch (e) {
                    show(undefined);
                    fail((e as Error).message);
                  }
                }}
              />
              <p>{o.items.map((i) => i.quantity + ' × ' + i.dish_name).join(', ')}</p>
              <small>{o.delivery_address}</small>
            </div>
          ))}
        </Dialog>
      )}
    </div>
  );
}
