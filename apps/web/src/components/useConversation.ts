import { useEffect, useRef, useState } from 'react';
import { speechCode } from '@/lib/language';
import { localSpeech } from '@/lib/localSpeech';
import { spoken } from './spoken';
import { useLanguage } from './Language';

type Recognition = {
  lang: string;
  interimResults: boolean;
  start(): void;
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
  const [voice, choose] = useState('');
  const [speed, rate] = useState(1);
  const [browserMode, setBrowserMode] = useState(false);
  const [automatic, detect] = useState(false);
  const supported = ['en','ta','hi','ta-Latn','hi-Latn'].includes(lang);
  const local = supported && !browserMode;
  useEffect(() => {
    setBrowserMode(localStorage.getItem('genie.speech') === 'browser');
  }, []);
  function browserSpeech(value: boolean) {
    localStorage.setItem('genie.speech', value ? 'browser' : 'local');
    setBrowserMode(value);
    warn('');
    caption('');
    mute(false);
  }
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
    if (mode === 'live')
      void fetch('/api/speech')
        .then((r) => r.json())
        .then((d) => offer(!!d.enabled))
        .catch(() => offer(false));
  }, [mode]);

  useEffect(() => {
    choose('');
    interrupt();
    caption('');
    warn('');
  }, [lang]);

  async function reply(message: string, read: boolean) {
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
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      done();
      problem('Voice unavailable');
      return;
    }
    const line = new SpeechSynthesisUtterance(text);
    line.lang = locale;
    const best =
      matching.find((v) => v.voiceURI === voice) ||
      matching.find((v) => /natural|neural|enhanced|premium/i.test(v.name)) ||
      matching.find((v) => v.lang === locale) ||
      matching[0];
    if (best) line.voice = best;
    line.rate = speed * 0.97;
    line.pitch = 1;
    line.onend = done;
    line.onerror = () => {
      if (!signal.aborted) {
        done();
        problem('Voice unavailable');
      }
    };
    window.speechSynthesis.speak(line);
  }

  useEffect(() => {
    if (mode === 'off' || paused || talking || muted || settings) return;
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
        current.current.draft(text);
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
    if (local) {
      const release = localSpeech(automatic ? 'auto' : lang, {
        status: caption, listening: listen, processing: wait,
        result(text, review) {
          if (signal.aborted || current.current.mode !== mode || document.hidden) return;
          if (review && text) {
            stop();
            current.current.draft(text);
            current.current.fail('Please check the dish and quantity before sending.');
          } else accept(text);
        },
        error(reason) {
          caption('');
          end(reason);
        },
      });
      return () => {
        ctl.abort();
        release();
        caption('');
      };
    }
    const browser = window as unknown as Record<string, new () => Recognition>;
    const Voice = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Voice) {
      stop();
      current.current.fail('Voice requires speech recognition and audio support. Try Chrome or Edge, or type here.');
      return;
    }

    let active: Recognition | undefined;
    let retry: number | undefined;
    let retries = 0;
    function begin() {
      if (signal.aborted || closed || document.hidden) return;
      const mic = new Voice();
      active = mic;
      mic.lang = locale;
      mic.interimResults = true;
      let partialText = '';
      let silent = false;
      const valid = () => active === mic && !closed && !signal.aborted &&
        current.current.mode === mode && !document.hidden;

      mic.onresult = (event) => {
        if (!valid()) return;
        const results = Array.from(event.results);
        const text = results.map(r => r[0]?.transcript?.trim()).filter(Boolean).join(' ');
        if (!text) return;
        if (results.some(r => r.isFinal === false)) {
          partialText = text;
          caption(text);
        } else accept(text);
      };
      mic.onerror = ({ error }) => {
        if (!valid()) return;
        // The browser dispatches end after error. Retry only once per session.
        if (error === 'no-speech') {
          silent = true;
          return;
        }
        if (error === 'not-allowed' || error === 'service-not-allowed')
          end('Allow microphone access to talk to Genie.');
        else if (error === 'audio-capture') end('Microphone unavailable');
        else if (error === 'network') end('Speech recognition lost its connection. Check your network or type instead.');
        else if (error === 'language-not-supported') end('Speech recognition is unavailable for this language. Choose another language or type instead.');
        else end('Voice stopped. Check your microphone or type here.');
      };
      mic.onend = () => {
        if (!valid()) return;
        active = undefined;
        if (partialText) {
          // An interim result may still change. Never send it as an order or approval.
          end();
          stop();
          current.current.draft(partialText);
          current.current.fail('Speech ended early. Review the text before sending.');
          return;
        }
        if (retries >= 2) {
          end('No speech detected. Check the selected microphone and try again.');
          return;
        }
        retries++;
        listen(false);
        caption('');
        retry = window.setTimeout(begin, (silent ? 300 : 500) * retries);
      };
      try {
        mic.start();
        listen(true);
      } catch {
        end('Microphone unavailable');
      }
    }
    begin();
    return () => {
      ctl.abort();
      window.clearTimeout(retry);
      listen(false);
      active?.abort();
    };
  }, [mode, paused, talking, muted, settings, lang, cloud, token, local, automatic]);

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
    cloud,
    enable,
    available,
    local,
    supported,
    browserSpeech,
    automatic,
    detect,
    finish: () => finish.current(),
    transcribing,
  };
}
