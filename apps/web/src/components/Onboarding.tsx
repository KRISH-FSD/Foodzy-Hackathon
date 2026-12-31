'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ALLERGENS, CITIES, getCityCentroid } from '@twiggy/shared';
import {
  ArrowLeft, ArrowRight, Check, Eye, EyeOff, House, IndianRupee, LockKeyhole, Mail, MapPin, User,
} from 'lucide-react';
import { diets, request } from '@/lib/client';
import type { UserProfile } from '@/lib/types';
import { ModernSelect } from './Select';
import './onboarding.css';

type Step = 'Account' | 'Delivery' | 'Food' | 'Login';
const steps = ['Account', 'Delivery', 'Food'] as const;
const titles = {
  Account: 'Let’s get started',
  Delivery: 'Where to deliver?',
  Food: 'Your food preferences',
  Login: 'Welcome back',
};

export function Onboarding({ save, previous }: {
  save: (token: string, user: UserProfile) => void;
  previous?: { token: string; user: UserProfile };
}) {
  const profile = previous?.user;
  const [step, setStep] = useState<Step>(profile ? 'Delivery' : 'Account');
  const [guest, setGuest] = useState(!!profile);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [city, setCity] = useState(profile?.city ?? '');
  const [address, setAddress] = useState(profile?.address ?? '');
  const [diet, setDiet] = useState<string>(profile?.diet ?? '');
  const [allergens, setAllergens] = useState<string[]>(profile?.allergens ?? []);
  const [none, setNone] = useState(!!profile && profile.allergens.length === 0);
  const [budget, setBudget] = useState(String(profile?.default_budget ?? 500));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const login = step === 'Login';
  const index = steps.findIndex((item) => item === step);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest('main')?.scrollTo(0, 0);
    heading.current?.closest('.setup-panel')?.scrollTo(0, 0);
  }, [step]);

  useEffect(() => {
    // Preload and decode workspace assets during onboarding so images appear immediately after redirect.
    for (const src of [
      '/genie.webp',
      '/cuisines/biryani.webp',
      '/cuisines/south-indian.webp',
      '/cuisines/chinese.webp',
      '/cuisines/desserts.webp',
      '/payments/upi.webp',
      '/payments/bank.webp',
      '/payments/card.webp',
      '/payments/cod.webp',
    ]) {
      const img = new window.Image();
      img.src = src;
      void img.decode?.().catch(() => {});
    }
  }, []);

  function go(next: Step) {
    if (next === 'Login' || login) setPassword('');
    setVisible(false);
    setError('');
    setStep(next);
  }

  function changeCity(value: string) {
    setCity(value);
    setAddress('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (step === 'Account') {
      if (!name.trim()) return setError('Enter your full name.');
      setGuest(false);
      return go('Delivery');
    }
    if (step === 'Delivery') {
      if (!city) return setError('Select your city.');
      if (address.trim().length < 3) return setError('Enter your delivery address.');
      return go('Food');
    }
    if (!login && !allergens.length && !none)
      return setError('Select allergens to exclude or choose None.');
    const parsedBudget = Math.round(Number(budget));
    if (!login && (!Number.isFinite(parsedBudget) || parsedBudget < 1))
      return setError('Enter a valid order budget.');
    setBusy(true);
    setError('');
    try {
      const credentials = { email: email.trim(), password };
      const center = getCityCentroid(city);
      const keepProfileCoords = profile && profile.city === city;
      const details = {
        city,
        address: address.trim(),
        lat: keepProfileCoords ? profile.lat : center.lat,
        lng: keepProfileCoords ? profile.lng : center.lng,
        diet,
        allergens,
      };
      let result;
      if (login) {
        result = await request('auth/login', undefined, credentials);
      } else if (guest && previous) {
        result = await request('profile', previous.token, {
          ...details, default_budget: parsedBudget,
        }, 'PATCH');
      } else if (guest) {
        result = await request('eval/token', undefined, { ...details, budget: parsedBudget });
      } else {
        result = await request('auth/signup', undefined, {
          ...credentials, ...details, name: name.trim(), default_budget: parsedBudget,
        });
      }
      save(result.token ?? previous?.token, result.user);
    } catch (err) {
      const message = (err as Error).message;
      if (!login && !guest && message.includes('already exists')) go('Account');
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  const subtitle = {
    Account: 'Create your account to start ordering with Genie.',
    Login: 'Log in to see your saved preferences and orders.',
    Delivery: guest && previous
      ? 'Check your guest details before continuing with your cart.'
      : 'Genie uses your location to find nearby restaurants.',
    Food: 'Choose what Genie should include and avoid.',
  };
  const action = login ? 'Log in' : step !== 'Food' ? 'Continue'
    : guest ? 'Start ordering' : 'Create account';

  return (
    <main className="setup" lang="en" dir="ltr">
      <div className="setup-art">
        <div className="brand"><span className="sprite logo" />Twiggy&nbsp;<em>Genie</em></div>
        <p>Your food,<br /><em>your way.</em></p>
      </div>
      <section className="setup-panel" aria-labelledby="setup-title">
        <div className="setup-switch">
          {login ? 'New to Twiggy?' : 'Already a member?'}{' '}
          <button type="button" disabled={busy} onClick={() => go(login ? 'Account' : 'Login')}>
            {login ? 'Sign up' : 'Log in'}
          </button>
        </div>
        <form className={'setup-form setup-' + step} onSubmit={submit}>
          {!login && (
            <ol aria-label="Profile setup">
              {steps.map((label, i) => (
                <li key={label} aria-current={i === index ? 'step' : undefined}
                  className={i <= index ? 'reached' : ''}>
                  <span>{i < index ? <Check aria-label="Completed" /> : i + 1}</span>
                  {label}
                </li>
              ))}
            </ol>
          )}
          <h1 id="setup-title" ref={heading} tabIndex={-1}>{titles[step]}</h1>
          <p>{subtitle[step]}</p>
          <fieldset className="setup-fields" disabled={busy} key={step}>
            {step === 'Account' && (
              <label>Full name
                <span className="setup-input">
                  <User /><input autoComplete="name" placeholder="Your name" maxLength={80}
                    required value={name} onChange={e => setName(e.target.value)} />
                </span>
              </label>
            )}
            {(step === 'Account' || login) && (
              <>
                <label>Email
                  <span className="setup-input">
                    <Mail /><input type="email" autoComplete="email" placeholder="you@example.com"
                      required value={email} onChange={e => setEmail(e.target.value)} />
                  </span>
                </label>
                <div>
                  <label htmlFor="setup-password">Password</label>
                  <span className="setup-input">
                    <LockKeyhole />
                    <input id="setup-password" type={visible ? 'text' : 'password'}
                      autoComplete={login ? 'current-password' : 'new-password'}
                      placeholder={login ? 'Your password' : 'At least 6 characters'}
                      minLength={login ? 1 : 6} required value={password}
                      onChange={e => setPassword(e.target.value)} />
                    <button type="button" aria-label={visible ? 'Hide password' : 'Show password'}
                      onClick={() => setVisible(!visible)}>{visible ? <EyeOff /> : <Eye />}</button>
                  </span>
                </div>
              </>
            )}
            {step === 'Delivery' && (
              <>
                <div className="setup-field">
                  <label htmlFor="setup-city">City</label>
                  <ModernSelect
                    id="setup-city"
                    icon={<MapPin />}
                    value={city}
                    placeholder="Select your city"
                    required
                    disabled={busy}
                    options={CITIES.map((c) => ({ value: c, label: c }))}
                    onChange={changeCity}
                  />
                </div>
                <label>Delivery address
                  <span className="setup-input">
                    <House /><input required minLength={3} maxLength={300} autoComplete="street-address"
                      placeholder="House number, street, locality" value={address}
                      onChange={e => setAddress(e.target.value)} />
                  </span>
                </label>
              </>
            )}
            {step === 'Food' && (
              <>
                <fieldset>
                  <legend>Diet</legend>
                  <div className="setup-pair">
                    {Object.entries(diets).map(([value, label]) => (
                      <label key={value} className="setup-choice">
                        <input type="radio" name="diet" value={value} required checked={diet === value}
                          onChange={() => setDiet(value)} />
                        {label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Allergens to exclude</legend>
                  <div className="setup-allergens">
                    {[...ALLERGENS, 'none'].map(a => {
                      const active = a === 'none' ? none : allergens.includes(a);
                      return (
                        <button key={a} type="button" aria-pressed={active} onClick={() => {
                          setError('');
                          setNone(a === 'none' && !none);
                          setAllergens(a === 'none' ? [] : active
                            ? allergens.filter(item => item !== a) : [...allergens, a]);
                        }}>
                          {active && <Check size={15} />}{a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <label>Default budget per order
                  <span className="setup-input">
                    <IndianRupee /><input required type="number" step={1} min={1} max={2147483647}
                      value={budget} onChange={e => setBudget(e.target.value)} />
                  </span>
                </label>
              </>
            )}
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <button className="setup-next" disabled={busy} type="submit">
            {busy ? 'Please wait…' : action}<ArrowRight />
          </button>
          {step === 'Account' ? (
            <button type="button" className="setup-link" onClick={() => {
              setGuest(true);
              setPassword('');
              go('Delivery');
            }}>{previous ? 'Resume guest setup' : 'Continue as guest'}</button>
          ) : (
            <button className="setup-link" type="button" disabled={busy}
              onClick={() => go(step === 'Food' ? 'Delivery' : 'Account')}>
              <ArrowLeft size={18} /> Back
            </button>
          )}
        </form>
      </section>
    </main>
  );
}
