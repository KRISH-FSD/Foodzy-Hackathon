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
  MessageSquare,
  Mic,
  ShoppingBag,
  Shield,
  Sparkle,
  SquarePen,
  User,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { request, tool } from '@/lib/client';
import { KOKORO_VOICES } from '@/lib/kokoroSpeech';
import type { PaymentMethod } from '@twiggy/shared';
import type { CartState, OrderDetail, UserProfile } from '@/lib/types';
import { AuthProfileModal, Dialog } from './AuthProfileModal';
import { Onboarding } from './Onboarding';
import { CartAndOrderPanel, FoodMenu, MenuBrowser, Tracker } from './CartAndOrderPanel';
import { ToolTraceGroup, type ToolInvocationPart } from './ToolCallTrace';
import { OrderPreviewCard } from './OrderPreviewCard';
import { ModernSelect } from './Select';

type Session = { token: string; user: UserProfile };
const key = 'twiggy_token';
const guestSetup = 'twiggy_guest_setup';
const terminal = ['DELIVERED', 'CANCELLED'];

async function restore(signal: AbortSignal): Promise<Session | null> {
  const token = localStorage.getItem(key);
  if (!token) return null;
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
  const res = await fetch('/api/auth/me', {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (res.ok) return { token, user: (await res.json()).user };
  if (res.status !== 401) throw Error('Session unavailable');
  if (localStorage.getItem(key) === token) localStorage.removeItem(key);
  return null;
}

export function GenieWorkspace() {
  const { t } = useLanguage();
  const [session, set] = useState<Session | null>();
  const [review, setReview] = useState(false);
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
          if (signal.aborted) return;
          // Guests from the old automatic setup must review their defaults once.
          setReview(!!s && !s.user.email && localStorage.getItem(guestSetup) !== s.user.id);
          set(s);
        })
        .catch(() => {
          if (!signal.aborted) fail(true);
        });
    };
    const timer = setTimeout(sync, 0);
    function changed(e: StorageEvent) {
      if (e.key === key || e.key === null || e.key === guestSetup) {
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
  }, []);
  function save(token: string, user: UserProfile) {
    if (!user.email) localStorage.setItem(guestSetup, user.id);
    localStorage.setItem(key, token);
    setReview(false);
    set({ token, user });
    reset((v) => v + 1);
  }
  function logout() {
    localStorage.removeItem(key);
    localStorage.removeItem(guestSetup);
    setReview(false);
    set(null);
  }
  if (session === null || (session && review))
    return <Onboarding save={save} previous={session ?? undefined} />;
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
      save={save}
      logout={logout}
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
  const [tab, setTab] = useState<'chat' | 'menu'>('chat');
  const [drawer, toggle] = useState(false);
  const [cuisine, filter] = useState('');
  const [cart, setCart] = useState<CartState | null>(null);
  const [history, orders] = useState<OrderDetail[]>([]);
  const [mutating, wait] = useState(false);
  const [problem, fail] = useState('');
  const [speaking, speak] = useState(false);
  const [invalid, invalidate] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | ''>('');
  const paymentMethodRef = useRef<PaymentMethod | ''>('');
  paymentMethodRef.current = paymentMethod;
  const end = useRef<HTMLDivElement>(null);
  const [mappedId, mapOrder] = useState<string>();
  const mapped = history.find((o) => o.order_id === mappedId);
  const active = history.find((o) => !terminal.includes(o.status)) || history[0];
  const usual = history.find((o) => o.status !== 'CANCELLED');
  const count = cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0;
  const isAuthError = useCallback((err: unknown) => {
    const e = err as { status?: number; code?: string; message?: string } | null;
    return (
      e?.status === 401 ||
      e?.code === 'UNAUTHORIZED' ||
      /Session expired|Sign in to continue|Bearer <token>/i.test(e?.message || '')
    );
  }, []);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useCallback(async (isRetry = false) => {
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    try {
      const [basket, data] = await Promise.all([tool(token, 'view_cart'), request('orders', token)]);
      setCart(basket);
      if (!basket.items.length) setPaymentMethod('');
      orders(data.orders);
      fail((prev) =>
        /Ordering service unavailable|Could not reach the ordering service/i.test(prev) ? '' : prev,
      );
    } catch (e) {
      if (isAuthError(e)) {
        logout();
        return;
      }
      const status = (e as { status?: number } | null)?.status ?? 0;
      if (!isRetry && (status === 0 || status >= 500)) {
        retryTimer.current = setTimeout(() => {
          void refresh(true);
        }, 1200);
        return;
      }
      fail((e as Error).message);
    }
  }, [token, isAuthError, logout]);
  useEffect(() => {
    const onFocus = () => {
      void refresh();
    };
    void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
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
      payment_method: paymentMethodRef.current || undefined,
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
    onError: (err) => {
      voice.stop();
      if (isAuthError(err)) {
        logout();
        return;
      }
      void refresh();
    },
  });
  const busy = mutating || status === 'streaming' || status === 'submitted';
  const last = messages.at(-1);
  const ticket =
    last?.role === 'assistant' && !invalid && !busy
      ? (last.annotations?.at(-1) as
          | { state?: { second?: boolean; total_amount: number; payment_method?: PaymentMethod } }
          | undefined)
      : undefined;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages, active?.status, busy]);
  function send(content: string) {
    if (busy || !content.trim()) return;
    setTab('chat');
    setInput('');
    fail('');
    toggle(false);
    show(undefined);
    void append({ role: 'user', content: content.trim() });
  }
  function menu(value = '') {
    voice.stop();
    toggle(false);
    show(undefined);
    filter(value);
    setTab('menu');
  }
  async function change(args: Record<string, unknown>) {
    wait(true);
    fail('');
    try {
      setCart(await tool(token, 'add_to_cart', args));
      invalidate(true);
    } catch (e) {
      if (isAuthError(e)) {
        logout();
        return;
      }
      throw e;
    } finally {
      wait(false);
    }
  }
  async function cancel() {
    if (!active || busy) return;
    wait(true);
    let signedOut = false;
    try {
      await tool(token, 'cancel_order', { order_id: active.order_id });
    } catch (e) {
      if (isAuthError(e)) {
        signedOut = true;
        logout();
        return;
      }
      fail((e as Error).message);
    } finally {
      if (!signedOut) await refresh();
      wait(false);
    }
  }
  const voice = useConversation(
    fail,
    (text) => setInput(text ? [input.trimEnd(), text].filter(Boolean).join(' ') : input),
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
              if (!window.speechSynthesis && !voice.kokoroSupported)
                return fail('Voice replies are unavailable in this browser.');
              const next = !speaking;
              voice.stop();
              speak(next);
              if (next) voice.warmKokoro();
            }}
          >
            {speaking ? <Volume2 /> : <VolumeX />}{t("Voice")} {t(speaking ? 'on' : 'off')}
          </button>
          <button
            aria-label={t("New chat")}
            title={t("New chat")}
            onClick={() => {
              voice.stop();
              setTab('chat');
              setMessages([]);
              fail('');
              setInput('');
            }}
            disabled={busy}
          >
            <SquarePen />
          </button>
          <div className="workspace-tabs" role="tablist" aria-label={t('Workspace view')}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'chat'}
              className={'workspace-tab' + (tab === 'chat' ? ' active' : '')}
              onClick={() => setTab('chat')}
            >
              <MessageSquare size={15} />
              <span>{t('Chat')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'menu'}
              className={'workspace-tab' + (tab === 'menu' ? ' active' : '')}
              onClick={() => {
                voice.stop();
                setTab('menu');
              }}
            >
              <UtensilsCrossed size={15} />
              <span>{t('Menu')}</span>
            </button>
          </div>
        </div>
        <section className={tab === 'menu' ? 'conversation menu-view' : 'conversation'}>
          {tab === 'menu' ? (
            <MenuBrowser
              inline
              token={token}
              cuisine={cuisine}
              onCuisineChange={filter}
              cartItems={cart?.items}
              busy={busy}
              add={async (dish_id, replace_cart) => {
                await change({ dish_id, replace_cart });
              }}
            />
          ) : !messages.length ? (
            <div className="welcome">
              <GenieFace state={face} hero />
              <h1>
                {lang==='en'?<>What are you <em>craving?</em></>:t('What are you craving?')}
              </h1>
              <p>{t("Tell me what sounds good, or pick a favourite below.")}</p>
              <div className="cuisines">
                {(
                  [
                    ['Biryani', '/cuisines/biryani.webp'],
                    ['South Indian', '/cuisines/south-indian.webp'],
                    ['Chinese', '/cuisines/chinese.webp'],
                    ['Desserts', '/cuisines/desserts.webp'],
                  ] as const
                ).map(([c, src]) => (
                  <button key={c} onClick={() => menu(c)}>
                    <img src={src} alt="" aria-hidden="true" loading="eager" decoding="async" />
                    <span>
                      {t(c)}
                      <ArrowUpRight />
                    </span>
                  </button>
                ))}
              </div>
              <div className="quick">
                <button onClick={() => send('Suggest ' + meal + ' under ₹' + user.default_budget)}>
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
              {messages.map((m) => {
                const toolInvocations =
                  m.parts
                    ?.filter((part) => part.type === 'tool-invocation')
                    .map((part) => part.toolInvocation as ToolInvocationPart) ?? [];
                const previewPart = [...toolInvocations]
                  .reverse()
                  .find((inv) => inv.toolName === 'preview_order' && inv.state === 'result');
                const previewResult =
                  previewPart?.result &&
                  typeof previewPart.result === 'object' &&
                  !('error' in (previewPart.result as Record<string, unknown>))
                    ? (previewPart.result as Partial<CartState>)
                    : null;
                const activeTicket = m.id === last?.id ? ticket?.state : undefined;
                const showPreviewCard = Boolean(
                  m.role === 'assistant' && (previewResult || activeTicket?.second),
                );
                const textContent =
                  m.content.endsWith('Which dish would you like?') &&
                  (m.annotations?.at(-1) as { cards?: unknown })?.cards
                    ? 'Which dish would you like?'
                    : m.content;

                return (
                  <article
                    className={m.role + (showPreviewCard ? ' has-preview' : '')}
                    key={m.id}
                  >
                    {m.role === 'assistant' && (
                      <b className="inline">
                        <Sparkle color="#fc7019" size={18} />
                        Genie
                      </b>
                    )}
                    {toolInvocations.length > 0 && <ToolTraceGroup invocations={toolInvocations} />}
                    {showPreviewCard ? (
                      <OrderPreviewCard
                        preview={previewResult}
                        address={user.address}
                        ticket={activeTicket}
                        busy={busy}
                        paymentMethod={paymentMethod}
                        onSelectPayment={(method) => {
                          paymentMethodRef.current = method;
                          setPaymentMethod(method);
                        }}
                        onConfirm={() => send('yes')}
                        onCancel={() => {
                          paymentMethodRef.current = '';
                          setPaymentMethod('');
                          send('no');
                        }}
                        onCompare={(dishName) => send('Show options for ' + dishName)}
                      />
                    ) : (
                      <p>{textContent}</p>
                    )}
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
                );
              })}
              {status === 'submitted' && <p role="status">{t("Checking your request…")}</p>}
              {tracker}
              <div ref={end} />
            </div>
          )}
        </section>
        <footer>
          {(error || problem) && <p role="alert">{t(problem || error?.message || '')}</p>}
          {tab === 'menu' ? (
            <div className="menu-footer-bar">
              <button type="button" className="outline inline" onClick={() => setTab('chat')}>
                <MessageSquare size={15} />
                {t('Back to chat')}
              </button>
              {count > 0 && (
                <button
                  type="button"
                  className="primary inline"
                  disabled={busy}
                  onClick={() => {
                    if (window.innerWidth <= 820) toggle(true);
                    else send('Preview order');
                  }}
                >
                  <ShoppingBag size={15} />
                  {t('Preview order')} ({count}) · ₹{cart?.total_amount ?? 0}
                </button>
              )}
            </div>
          ) : voice.mode === 'live' ? (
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
                <div className="speech-engine-group">
                  {speaking && voice.kokoroSupported && (
                    <ModernSelect
                      variant="pill"
                      inline
                      align="end"
                      placement="up"
                      ariaLabel={t('Speaking voice')}
                      value={voice.ttsEngine === 'browser' ? 'browser' : voice.kokoroVoice}
                      options={[
                        ...KOKORO_VOICES.map((v) => {
                          const [short, trait] = v.label.split(' · ');
                          return { value: v.id, label: `${short} (AI)`, hint: trait };
                        }),
                        { value: 'browser', label: t('Browser voice') },
                      ]}
                      onChange={(val) => {
                        if (val === 'browser') {
                          voice.chooseTtsEngine('browser');
                        } else {
                          voice.chooseTtsEngine('kokoro');
                          voice.chooseKokoroVoice(val);
                        }
                      }}
                    />
                  )}
                  {speaking && voice.ttsEngine === 'kokoro' && voice.kokoroSupported && voice.ttsProgress !== null && !voice.kokoroReady && (
                    <span className="text-xs text-stone-500">
                      {t('AI voice')} {voice.ttsProgress}%
                    </span>
                  )}
                </div>
                {talking && (
                  <button className="edit" onClick={voice.stop}>
                    {t('Stop audio')}{' '}
                  </button>
                )}
              </div>
              {voice.mode === 'dictate' && (
                <div className="voice-dictate-pill" role="status">
                  <span className="voice-dictate-dot" aria-hidden="true" />
                  <span>{voice.partial || t(voice.transcribing ? 'Thinking…' : 'Listening…')}</span>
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
