import { useEffect, useRef, useState } from 'react';
import { speechCode } from '@/lib/language';
import {
  isKokoroReady,
  KOKORO_SUPPORTED_LANGS,
  KOKORO_VOICES,
  preloadKokoro,
  speakWithKokoro,
  subscribeKokoroStatus,
} from '@/lib/kokoroSpeech';
import { spoken } from './spoken';
import { useLanguage } from './Language';

export type TtsEngine = 'kokoro' | 'browser';

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult(event: { results: { isFinal?: boolean; 0: { transcript: string } }[] }): void;
  onerror(event: { error: string }): void;
  onend(): void;
};
type Mode = 'off' | 'dictate' | 'live';

export function useConversation(
  fail: (s: string) => void,
  draft: (s: string) => void,
  send: (s: string) => void,
  paused: boolean,
  token: string,
) {
  const { lang, t } = useLanguage();
  const [mode, start] = useState<Mode>('off');
  const [talking, speaking] = useState(false);
  const [listening, listen] = useState(false);
  const [muted, mute] = useState(false);
  const [settings, configure] = useState(false);
  const [error, warn] = useState('');
  const [partial, caption] = useState('');
  const [voices, list] = useState<SpeechSynthesisVoice[]>([]);
  const [voice, setVoice] = useState('');
  const [speed, setSpeed] = useState(1);
  const [ttsEngine, setTtsEngine] = useState<TtsEngine>('kokoro');
  const [kokoroVoice, setKokoroVoice] = useState<string>(KOKORO_VOICES[0].id);
  const [kokoroReady, setKokoroReady] = useState(false);
  const [ttsProgress, setTtsProgress] = useState<number | null>(null);
  const lastCaption = useRef('');
  useEffect(() => {
    const savedEngine = localStorage.getItem('genie.tts.engine');
    if (savedEngine === 'kokoro' || savedEngine === 'browser') setTtsEngine(savedEngine);
    const savedKokoroVoice = localStorage.getItem('genie.tts.kokoroVoice');
    if (savedKokoroVoice && KOKORO_VOICES.some((v) => v.id === savedKokoroVoice)) {
      setKokoroVoice(savedKokoroVoice);
    }
    const savedBrowserVoice = localStorage.getItem('genie.tts.browserVoice');
    if (savedBrowserVoice) setVoice(savedBrowserVoice);
    const savedSpeed = Number(localStorage.getItem('genie.tts.speed'));
    if (Number.isFinite(savedSpeed) && savedSpeed >= 0.7 && savedSpeed <= 1.3) {
      setSpeed(savedSpeed);
    }
    setKokoroReady(isKokoroReady());
    return subscribeKokoroStatus(({ ready, percent }) => {
      setKokoroReady(ready);
      setTtsProgress(ready ? null : percent);
    });
  }, []);
  function choose(value: string) {
    setVoice(value);
    if (value) localStorage.setItem('genie.tts.browserVoice', value);
    else localStorage.removeItem('genie.tts.browserVoice');
  }
  function rate(value: number) {
    setSpeed(value);
    localStorage.setItem('genie.tts.speed', String(value));
  }
  function chooseTtsEngine(engine: TtsEngine) {
    setTtsEngine(engine);
    localStorage.setItem('genie.tts.engine', engine);
    if (engine === 'kokoro' && KOKORO_SUPPORTED_LANGS.has(lang)) {
      void preloadKokoro().catch(() => {});
    }
  }
  function chooseKokoroVoice(id: string) {
    setKokoroVoice(id);
    localStorage.setItem('genie.tts.kokoroVoice', id);
  }
  function warmKokoro() {
    if (ttsEngine === 'kokoro' && KOKORO_SUPPORTED_LANGS.has(lang)) {
      void preloadKokoro().catch(() => {});
    }
  }
  const waiting = useRef(false);
  const [cloud, enable] = useState(false);
  const [available, offer] = useState(false);
  const [transcribing, wait] = useState(false);
  const finish = useRef<() => void>(() => {});
  const audio = useRef<AbortController | null>(null);
  const current = useRef({ send, mode, fail, draft });
  current.current = { send, mode, fail, draft };
  const locale = speechCode(lang);
  const matching = voices.filter(
    (v) => v.lang.toLowerCase().split(/[-_]/)[0] === locale.split('-')[0],
  );
  const headers = { Authorization: 'Bearer ' + token, 'X-Language': lang };

  function interrupt() {
    audio.current?.abort();
    audio.current = null;
    window.speechSynthesis?.cancel();
    speaking(false);
  }
  function stop() {
    current.current.mode = 'off';
    start('off');
    interrupt();
    mute(false);
    configure(false);
    caption('');
    warn('');
    wait(false);
  }
  function resume() {
    warn('');
    caption('');
    mute(false);
    start('live');
  }
  function problem(reason: string) {
    if (current.current.mode === 'live') {
      warn(reason);
      mute(true);
    } else {
      start('off');
      current.current.fail(reason);
    }
  }

  useEffect(() => {
    const synth = window.speechSynthesis;
    const update = () => list(synth?.getVoices?.() || []);
    update();
    synth?.addEventListener?.('voiceschanged', update);
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      synth?.removeEventListener?.('voiceschanged', update);
      document.removeEventListener('visibilitychange', hide);
      audio.current?.abort();
      synth?.cancel();
    };
  }, []);

  useEffect(() => {
    if (mode === 'live') {
      void fetch('/api/speech')
        .then((r) => r.json())
        .then((d) => offer(!!d.enabled))
        .catch(() => offer(false));
      if (ttsEngine === 'kokoro' && KOKORO_SUPPORTED_LANGS.has(lang)) {
        void preloadKokoro().catch(() => {});
      }
    }
  }, [mode, ttsEngine, lang]);

  useEffect(() => {
    interrupt();
    caption('');
    warn('');
  }, [lang]);

  function pickBrowserVoice() {
    const exact = matching.find((v) => v.voiceURI === voice);
    if (exact) return exact;
    const score = (v: SpeechSynthesisVoice) => {
      let s = 0;
      if (/natural|neural|online/i.test(v.name)) s += 50;
      else if (/google|enhanced|premium/i.test(v.name)) s += 30;
      if (v.lang.toLowerCase() === locale.toLowerCase()) s += 20;
      else if (v.lang.toLowerCase().includes('-in')) s += 12;
      if (!v.localService) s += 8;
      return s;
    };
    return [...matching].sort((a, b) => score(b) - score(a))[0];
  }

  function speakBrowser(text: string, signal: AbortSignal, done: () => void) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      done();
      problem('Voice unavailable');
      return;
    }
    const line = new SpeechSynthesisUtterance(text);
    line.lang = locale;
    const best = pickBrowserVoice();
    if (best) line.voice = best;
    line.rate = speed * 0.98;
    line.pitch = 1.02;
    line.onend = done;
    line.onerror = () => {
      if (!signal.aborted) {
        done();
        problem('Voice unavailable');
      }
    };
    window.speechSynthesis.speak(line);
  }

  async function reply(message: string, read: boolean, forceKokoro = false) {
    if ((!read && current.current.mode !== 'live') || !message) return;
    interrupt();
    const controller = new AbortController();
    audio.current = controller;
    const { signal } = controller;
    const text = spoken(message, lang, t);
    speaking(true);
    const done = () => {
      if (!signal.aborted) speaking(false);
    };
    if (cloud && ['en', 'hi', 'ta', 'bn', 'te', 'kn', 'ml', 'mr', 'gu', 'pa', 'or'].includes(locale.split('-')[0])) {
      try {
        const res = await fetch('/api/speech', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
          signal,
        });
        if (!res.ok) throw Error();
        const blob = await res.blob();
        if (signal.aborted) return;
        const url = URL.createObjectURL(blob),
          player = new Audio(url);
        const release = () => {
          player.pause();
          URL.revokeObjectURL(url);
        };
        signal.addEventListener('abort', release, { once: true });
        player.playbackRate = speed;
        player.onended = () => {
          release();
          done();
        };
        player.onerror = () => {
          release();
          done();
          problem('Voice unavailable');
        };
        await player.play();
        return;
      } catch {
        if (signal.aborted) return;
        warn('Voice unavailable');
      }
    }
    const useKokoro = ttsEngine === 'kokoro' && KOKORO_SUPPORTED_LANGS.has(lang);
    if (useKokoro && (isKokoroReady() || forceKokoro)) {
      try {
        await speakWithKokoro({ text, voice: kokoroVoice, speed, signal });
        done();
        return;
      } catch {
        if (signal.aborted) return;
      }
    } else if (useKokoro) {
      void preloadKokoro().catch(() => {});
    }
    speakBrowser(text, signal, done);
  }

  useEffect(() => {
    if (mode === 'off' || paused || talking || muted || settings) return;
    // Recognition sends full snapshots. Keep the callback bound to the typed
    // draft at session start, including across browser microphone restarts.
    const updateDictation = current.current.draft;
    const ctl = new AbortController();
    const { signal } = ctl;
    let closed = false;
    function end(reason = '') {
      if (closed || signal.aborted) return;
      closed = true;
      listen(false);
      wait(false);
      if (reason) problem(reason);
    }
    function accept(s: string) {
      if (closed || signal.aborted) return;
      const text = s.trim();
      if (!text) return end('No speech detected. Start voice again when ready.');
      end();
      caption('');
      if (mode === 'dictate') {
        updateDictation(text);
        start('off');
      } else current.current.send(text);
    }
    if (cloud && mode === 'live') {
      let media: MediaStream | undefined;
      let timer: number;
      let recorder: MediaRecorder | undefined;
      async function record() {
        try {
          media = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          const release = () => media?.getTracks().forEach((track) => track.stop());
          if (signal.aborted) {
            release();
            return;
          }
          recorder = new MediaRecorder(media, { audioBitsPerSecond: 48000 });
          const chunks: Blob[] = [];
          recorder.ondataavailable = (e) => chunks.push(e.data);
          recorder.onstop = async () => {
            release();
            if (signal.aborted) return;
            listen(false);
            wait(true);
            try {
              const r = await fetch('/api/speech', {
                method: 'POST',
                headers,
                body: new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' }),
                signal,
              });
              if (!r.ok) throw Error();
              accept((await r.json()).transcript);
            } catch {
              end('Voice unavailable');
            }
          };
          recorder.start();
          listen(true);
          finish.current = () => {
            if (recorder?.state === 'recording') recorder.stop();
          };
          timer = window.setTimeout(finish.current, 20000);
        } catch {
          media?.getTracks().forEach((track) => track.stop());
          end('Allow microphone access to talk to Genie.');
        }
      }
      void record();
      return () => {
        ctl.abort();
        clearTimeout(timer);
        finish.current();
        media?.getTracks().forEach((track) => track.stop());
        listen(false);
        wait(false);
      };
    }
    const browser = window as unknown as Record<string, new () => Recognition>;
    const Voice = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Voice) {
      stop();
      current.current.fail('Voice requires speech recognition and audio support. Try Chrome or Edge, or type here.');
      return;
    }

    const SILENCE_COMMIT_MS = 4500;
    const MAX_EMPTY_RETRIES = 3;
    let active: Recognition | undefined;
    let retry: number | undefined;
    let silenceTimer: number | undefined;
    let retries = 0;
    let committed = '';
    let currentFinal = '';
    let currentInterim = '';
    let hadUnfinalized = false;
    let committing = false;

    const fullText = () =>
      [committed, currentFinal, currentInterim]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

    function clearSilence() {
      if (silenceTimer !== undefined) {
        window.clearTimeout(silenceTimer);
        silenceTimer = undefined;
      }
    }

    function finishUtterance() {
      clearSilence();
      window.clearTimeout(retry);
      const text = fullText();
      if (!text) return;
      if (mode === 'dictate') {
        end();
        caption('');
        updateDictation(text);
        start('off');
      } else if (hadUnfinalized || currentInterim) {
        // Keep unfinalized speech editable instead of auto-submitting an incomplete order.
        end();
        stop();
        caption('');
        current.current.draft(text);
      } else {
        accept(text);
      }
    }

    function scheduleCommit() {
      clearSilence();
      silenceTimer = window.setTimeout(() => {
        if (closed || signal.aborted || document.hidden) return;
        committing = true;
        if (active) {
          // Stop gracefully first so the browser can flush any trailing interim transcript.
          try {
            active.stop();
            return;
          } catch {
            /* fall through to immediate commit */
          }
        }
        finishUtterance();
      }, SILENCE_COMMIT_MS);
    }

    finish.current = () => {
      if (closed || signal.aborted) return;
      committing = true;
      clearSilence();
      if (active) {
        try {
          active.stop();
          return;
        } catch {
          /* fall through */
        }
      }
      finishUtterance();
    };

    function begin() {
      if (signal.aborted || closed || document.hidden) return;
      const mic = new Voice();
      active = mic;
      mic.lang = locale;
      mic.continuous = true;
      mic.interimResults = true;
      currentFinal = '';
      currentInterim = '';
      let silent = false;
      const valid = () =>
        active === mic && !closed && !signal.aborted && current.current.mode === mode && !document.hidden;

      mic.onresult = (event) => {
        if (!valid()) return;
        retries = 0;
        const results = Array.from(event.results);
        const finals: string[] = [];
        const interims: string[] = [];
        for (const r of results) {
          const piece = r[0]?.transcript?.trim();
          if (!piece) continue;
          if (r.isFinal === false) interims.push(piece);
          else finals.push(piece);
        }
        currentFinal = finals.join(' ');
        currentInterim = interims.join(' ');
        const combined = fullText();
        caption(combined);
        if (mode === 'dictate') updateDictation(combined);
        if (!combined) return clearSilence();
        if (!committing) scheduleCommit();
      };
      mic.onerror = ({ error }) => {
        if (!valid()) return;
        if (error === 'no-speech') {
          silent = true;
          return;
        }
        if (error === 'aborted') return;
        clearSilence();
        if (error === 'not-allowed' || error === 'service-not-allowed')
          end('Allow microphone access to talk to Genie.');
        else if (error === 'audio-capture') end('Microphone unavailable');
        else if (error === 'network')
          end('Speech recognition lost its connection. Check your network or type instead.');
        else if (error === 'language-not-supported')
          end('Speech recognition is unavailable for this language. Choose another language or type instead.');
        else end('Voice stopped. Check your microphone or type here.');
      };
      mic.onend = () => {
        if (!valid()) return;
        active = undefined;
        if (currentInterim) hadUnfinalized = true;
        const chunk = [currentFinal, currentInterim].filter(Boolean).join(' ').trim();
        if (chunk) {
          committed = [committed, chunk].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
          if (mode === 'dictate') updateDictation(committed);
          caption(committed);
        }
        currentFinal = '';
        currentInterim = '';

        if (committing) {
          finishUtterance();
          return;
        }

        // If the browser closed the session mid-sentence, keep listening seamlessly across pauses.
        if (committed) {
          if (silenceTimer === undefined) scheduleCommit();
          listen(false);
          retry = window.setTimeout(begin, 180);
          return;
        }

        if (retries >= MAX_EMPTY_RETRIES) {
          end('No speech detected. Check the selected microphone and try again.');
          return;
        }
        retries++;
        listen(false);
        caption('');
        retry = window.setTimeout(begin, (silent ? 300 : 450) * retries);
      };
      try {
        mic.start();
        listen(true);
      } catch {
        clearSilence();
        end('Microphone unavailable');
      }
    }
    begin();
    return () => {
      ctl.abort();
      clearSilence();
      window.clearTimeout(retry);
      finish.current = () => {};
      listen(false);
      active?.abort();
    };
  }, [mode, paused, talking, muted, settings, lang, cloud, token]);

  return {
    mode,
    start,
    stop,
    talking,
    listening,
    reply,
    resume,
    interrupt,
    muted,
    mute,
    settings,
    configure,
    error,
    partial,
    voices: matching,
    voice,
    choose,
    speed,
    rate,
    ttsEngine,
    chooseTtsEngine,
    kokoroVoice,
    chooseKokoroVoice,
    kokoroReady,
    ttsProgress,
    warmKokoro,
    kokoroSupported: KOKORO_SUPPORTED_LANGS.has(lang),
    cloud,
    enable,
    available,
    finish: () => finish.current(),
    transcribing,
  };
}
