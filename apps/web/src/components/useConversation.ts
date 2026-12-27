import { useEffect, useRef, useState } from 'react';

type Recognition = {
  lang: string;
  start(): void;
  abort(): void;
  onresult(event: { results: { transcript: string }[][] }): void;
  onerror(event: { error: string }): void;
  onend(): void;
};

export function useConversation(
  fail: (message: string) => void,
  draft: (text: string) => void,
  send: (text: string) => void,
  paused: boolean,
) {
  const [mode, setMode] = useState<'off' | 'dictate' | 'live'>('off');
  const [talking, setTalking] = useState(false);
  const [listening, setListening] = useState(false);
  const dispatch = useRef(send);
  dispatch.current = send;
  const speech = useRef<SpeechSynthesisUtterance | null>(null);
  function stop() {
    setMode('off');
    speech.current = null;
    window.speechSynthesis?.cancel();
    setTalking(false);
  }
  function reply(message: string, read: boolean) {
    if ((!read && mode !== 'live') || !message || !window.speechSynthesis) return;
    const line = new SpeechSynthesisUtterance(message);
    line.lang = 'en-IN';
    speech.current = line;
    setTalking(true);
    line.onend = line.onerror = () => {
      if (speech.current === line) {
        speech.current = null;
        setTalking(false);
      }
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(line);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      speech.current = null;
      window.speechSynthesis?.cancel();
    };
  }, []);
  useEffect(() => {
    if (mode === 'off' || paused || talking) return;
    const browser = window as unknown as Record<string, new () => Recognition>;
    const Voice = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Voice || (mode === 'live' && !window.speechSynthesis)) {
      fail('Voice requires speech recognition and audio support. Try Chrome or Edge, or type here.');
      setMode('off');
      return;
    }
    const mic = new Voice();
    mic.lang = 'en-IN';
    let active = true;
    function end(reason = '') {
      if (!active) return;
      active = false;
      setListening(false);
      if (reason) {
        setMode('off');
        fail(reason);
      }
    }
    mic.onresult = (event) => {
      if (!active) return;
      const text = event.results[0][0].transcript.trim();
      end();
      if (mode === 'dictate' || !text) {
        draft(text);
        setMode('off');
      } else dispatch.current(text);
    };
    mic.onerror = ({ error }) =>
      end(
        error === 'not-allowed'
          ? 'Allow microphone access to talk to Genie.'
          : 'Voice stopped. Check your microphone or type here.',
      );
    mic.onend = () => end('No speech detected. Start voice again when ready.');
    try {
      mic.start();
      setListening(true);
    } catch {
      end('Could not start voice. Check microphone access.');
    }
    return () => {
      active = false;
      setListening(false);
      mic.abort();
    };
  }, [mode, paused, talking, draft, fail]);
  return { mode, talking, listening, stop, reply, start: setMode };
}
