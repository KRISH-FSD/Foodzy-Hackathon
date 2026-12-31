import { useState } from 'react';
import {
  AudioLines,
  Check,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Settings2,
  Volume2,
} from 'lucide-react';
import { LanguagePicker, useLanguage } from './Language';
import { KOKORO_VOICES } from '@/lib/kokoroSpeech';
import { ModernSelect } from './Select';
import type { useConversation } from './useConversation';
import './voice-room.css';

type Voice = ReturnType<typeof useConversation>;

export function VoiceRoom({
  voice: v,
  busy,
  name,
  review,
  submit,
}: {
  voice: Voice;
  busy: boolean;
  name: string;
  review: boolean;
  submit: (text: string) => void;
}) {
  const { t } = useLanguage();
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');

  const state = v.talking
    ? 'speaking'
    : busy || v.transcribing
      ? 'thinking'
      : v.muted
        ? 'paused'
        : v.listening
          ? 'listening'
          : 'connecting';

  const title = {
    speaking: 'Speaking…',
    thinking: 'Thinking…',
    paused: 'Microphone paused',
    listening: 'I’m listening',
    connecting: 'Connecting…',
  }[state];

  const action = v.talking
    ? 'Interrupt'
    : v.cloud && v.listening
      ? 'Send'
      : v.muted
        ? 'Resume microphone'
        : 'Pause microphone';

  function control() {
    if (v.talking) {
      v.interrupt();
      return;
    }
    if (v.cloud && v.listening) {
      v.finish();
      return;
    }
    setTyping(false);
    if (v.muted) v.resume();
    else v.mute(true);
  }

  function toggleKeyboard() {
    if (typing) {
      setTyping(false);
      v.resume();
      return;
    }
    v.interrupt();
    v.mute(true);
    setTyping(true);
  }

  const caption = v.partial
    ? t(v.partial)
    : typing
      ? t('Type a message')
      : review
        ? t('Review before ordering')
        : state === 'paused'
          ? t('Tap the orb to speak again')
          : t('What would you like to eat?');

  return (
    <section
      className={'voice-dock-panel ' + state}
      aria-label={t('Voice chat')}
      aria-live="polite"
    >
      {v.settings && (
        <div className="voice-settings-popover" role="region" aria-label={t('Voice settings')}>
          <h3>{t('Voice settings')}</h3>
          <div>
            <span className="voice-field-label">{t('Language')}</span>
            <LanguagePicker />
          </div>
          {!v.cloud && v.kokoroSupported && (
            <div>
              <span className="voice-field-label">{t('Speaking voice')}</span>
              <ModernSelect
                variant="field"
                ariaLabel={t('Speaking voice')}
                value={v.ttsEngine}
                options={[
                  { value: 'kokoro', label: `Human AI · Kokoro (${t('Free')})` },
                  { value: 'browser', label: t('Browser voice') },
                ]}
                onChange={(val) => v.chooseTtsEngine(val as 'kokoro' | 'browser')}
              />
              {v.ttsEngine === 'kokoro' && v.ttsProgress !== null && !v.kokoroReady && (
                <small>{t('Loading Human AI voice')} · {v.ttsProgress}%</small>
              )}
            </div>
          )}
          {!v.cloud && v.ttsEngine === 'kokoro' && v.kokoroSupported ? (
            <div>
              <span className="voice-field-label">{t('Choose a voice')}</span>
              <ModernSelect
                variant="field"
                ariaLabel={t('Choose a voice')}
                value={v.kokoroVoice}
                options={KOKORO_VOICES.map((x) => {
                  const [name, trait] = x.label.split(' · ');
                  return { value: x.id, label: name, hint: trait };
                })}
                onChange={(val) => v.chooseKokoroVoice(val)}
              />
            </div>
          ) : (
            <div>
              <span className="voice-field-label">{t('Choose a voice')}</span>
              <ModernSelect
                variant="field"
                ariaLabel={t('Choose a voice')}
                value={v.voice}
                disabled={v.cloud}
                options={[
                  { value: '', label: t('Automatic') },
                  ...v.voices.map((x) => ({ value: x.voiceURI, label: x.name, hint: x.lang })),
                ]}
                onChange={(val) => v.choose(val)}
              />
            </div>
          )}
          <label>
            {t('Speed')} · {v.speed.toFixed(1)}×
            <input
              type="range"
              min=".7"
              max="1.3"
              step=".1"
              value={v.speed}
              onChange={(e) => v.rate(Number(e.target.value))}
            />
          </label>
          {v.available && (
            <label className="font-normal">
              <span className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={v.cloud}
                  onChange={(e) => v.enable(e.target.checked)}
                />
                Sarvam AI
              </span>
              <small>
                Send voice clips and spoken replies to Sarvam. Tap Send to finish each recording.
              </small>
            </label>
          )}
          <div className="voice-settings-row">
            <button
              type="button"
              className="outline"
              onClick={() =>
                v.talking
                  ? v.interrupt()
                  : v.reply(t('I can help you find your next meal.'), true, true)
              }
            >
              <Volume2 size={16} />
              {t(v.talking ? 'Stop audio' : 'Test voice')}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                v.interrupt();
                v.configure(false);
              }}
            >
              <Check size={16} />
              {t('Close settings')}
            </button>
          </div>
        </div>
      )}

      {v.error && (
        <p className="voice-dock-error" role="alert">
          {t(v.error)}
        </p>
      )}

      <div className="voice-dock-row">
        <button
          type="button"
          className="voice-orb-btn"
          disabled={busy || v.transcribing}
          aria-label={t(action)}
          title={t(action)}
          onClick={control}
        >
          <span className="voice-orb-ring" aria-hidden="true" />
          <span className="voice-orb">
            {v.talking ? (
              <AudioLines size={24} />
            ) : state === 'thinking' ? (
              <Loader2 size={24} />
            ) : v.muted ? (
              <MicOff size={22} />
            ) : v.cloud ? (
              <Send size={21} />
            ) : (
              <Mic size={23} />
            )}
          </span>
        </button>

        <div className="voice-dock-meta">
          <div className="voice-dock-status">
            <span>
              {t(title)}
              {name && state === 'listening' ? ', ' + name : ''}
            </span>
            <span className="voice-bars" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="voice-dock-caption" dir="auto">
            {caption}
          </div>
        </div>

        <div className="voice-dock-actions">
          <button
            type="button"
            className="voice-icon-btn"
            aria-label={t('Type instead')}
            title={t('Type instead')}
            aria-pressed={typing}
            onClick={toggleKeyboard}
          >
            <Keyboard size={18} />
          </button>
          <button
            type="button"
            className="voice-icon-btn"
            aria-label={t('Voice settings')}
            title={t('Voice settings')}
            aria-pressed={v.settings}
            onClick={() => {
              v.interrupt();
              v.configure(!v.settings);
            }}
          >
            <Settings2 size={18} />
          </button>
          <button
            type="button"
            className="voice-end-btn"
            aria-label={t('End voice')}
            title={t('End voice')}
            onClick={v.stop}
          >
            <PhoneOff size={16} />
            <span>{t('End voice')}</span>
          </button>
        </div>
      </div>

      {typing && (
        <form
          className="voice-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim() && !busy) {
              submit(draft);
              setDraft('');
            }
          }}
        >
          <input
            autoFocus
            maxLength={1500}
            aria-label={t('Type a message')}
            placeholder={t('Type a message')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button disabled={busy || !draft.trim()} aria-label={t('Send')}>
            <Send size={16} />
          </button>
        </form>
      )}
    </section>
  );
}
