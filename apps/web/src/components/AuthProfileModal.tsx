'use client';

import { useState, useRef, useEffect } from 'react';
import { ALLERGENS, CITIES, getCityCentroid } from '@twiggy/shared';
import { X, Copy } from 'lucide-react';
import { diets, request } from '@/lib/client';
import type { UserProfile } from '@/lib/types';

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-body">
        <div className="between mb-5">
          <h2>{title}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function AuthProfileModal({
  token,
  user,
  close,
  save,
  logout,
}: {
  token: string;
  user: UserProfile;
  close: () => void;
  save: (token: string, user: UserProfile) => void;
  logout: () => void;
}) {
  const [mode, setMode] = useState<'profile' | 'login' | 'signup'>('profile');
  const [data, set] = useState({ ...user, name: user.email ? user.name : 'Guest' });
  const [error, fail] = useState('');
  const [copied, copy] = useState(false);
  const [busy, wait] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    fail('');
    const { name, address, city, lat, lng, diet, allergens, default_budget } = data;
    const details = { name, address, city, lat, lng, diet, allergens, default_budget };
    const credentials = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const answer =
        mode === 'profile'
          ? await request('profile', token, details, 'PATCH')
          : await request(
              'auth/' + mode,
              undefined,
              mode === 'signup' ? { ...credentials, ...details } : credentials,
            );
      save(answer.token || token, answer.user);
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Dialog
      title={mode === 'profile' ? 'Your preferences' : mode === 'signup' ? 'Create account' : 'Log in'}
      close={close}
    >
      {!user.email && (
        <div className="mb-4">
          <p className="muted mb-3">This guest cart stays separate from your account.</p>
          <div className="flex gap-2">
            {(['profile', 'login', 'signup'] as const).map((v, i) => (
              <button
                key={v}
                className="pill"
                aria-pressed={mode === v}
                onClick={() => {
                  setMode(v);
                  fail('');
                }}
              >
                {['Guest', 'Log in', 'Sign up'][i]}
              </button>
            ))}
          </div>
        </div>
      )}
      <form className="settings" onSubmit={submit}>
        {mode !== 'profile' && (
          <>
            <label>
              Email
              <input type="email" name="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={6}
                required
              />
            </label>
          </>
        )}
        {mode !== 'login' && (
          <>
            <div className="pair">
              <label>
                Name
                <input
                  required
                  value={data.name}
                  onChange={(e) => set({ ...data, name: e.target.value })}
                />
              </label>
              <label>
                City
                <select
                  value={data.city}
                  onChange={(e) => {
                    const city = e.target.value,
                      { defaultAddress, lat, lng } = getCityCentroid(city);
                    set({ ...data, city, address: defaultAddress, lat, lng });
                  }}
                >
                  {CITIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Delivery address
              <input
                required
                minLength={3}
                maxLength={300}
                value={data.address}
                onChange={(e) => set({ ...data, address: e.target.value })}
              />
            </label>
            <div className="pair">
              {(['lat', 'lng'] as const).map((k, i) => (
                <label key={k}>
                  {i ? 'Longitude' : 'Latitude'}
                  <input
                    type="number"
                    required
                    step="any"
                    min={i ? -180 : -90}
                    max={i ? 180 : 90}
                    value={data[k]}
                    onChange={(e) => set({ ...data, [k]: Number(e.target.value) })}
                  />
                </label>
              ))}
            </div>
            <div className="pair">
              <label>
                Diet
                <select
                  value={data.diet}
                  onChange={(e) => set({ ...data, diet: e.target.value as UserProfile['diet'] })}
                >
                  {Object.entries(diets).map(([v, label]) => (
                    <option value={v} key={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Budget (₹)
                <input
                  type="number"
                  min={1}
                  required
                  value={data.default_budget}
                  onChange={(e) => set({ ...data, default_budget: Number(e.target.value) })}
                />
              </label>
            </div>
            <fieldset>
              <legend>Allergens to exclude</legend>
              <div className="flex flex-wrap gap-2 mt-2">
                {ALLERGENS.map((a) => {
                  const active = data.allergens.includes(a);
                  return (
                    <button
                      key={a}
                      className="pill capitalize"
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        set({
                          ...data,
                          allergens: active
                            ? data.allergens.filter((x) => x !== a)
                            : [...data.allergens, a],
                        })
                      }
                    >
                      {a.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="primary">
          {mode === 'profile' ? 'Save preferences' : mode === 'signup' ? 'Create account' : 'Sign in'}
        </button>
      </form>
      {mode === 'profile' && (
        <div className="between mt-4">
          <button
            className="inline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(token);
                copy(true);
              } catch {
                fail('Clipboard unavailable on this connection');
              }
            }}
          >
            <Copy size={16} />
            {copied ? 'Copied' : 'Copy MCP token'}
          </button>
          {user.email && (
            <button className="edit" onClick={logout}>
              Log out
            </button>
          )}
        </div>
      )}
    </Dialog>
  );
}
