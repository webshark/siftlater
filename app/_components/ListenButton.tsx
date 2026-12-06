'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@/app/_components/Icon.tsx';
import { useText } from '@/app/_components/Lang.tsx';

// Reads the summary aloud with the phone's or computer's own voice: free, nothing is sent anywhere.
// ponytail: voice quality depends on the device. The Telegram button uses a paid voice instead.
export function ListenButton({ text, lang, className = 'btn btn--soft' }: { text: string; lang?: string | null; className?: string }) {
  const [speaking, setSpeaking] = useState(false);
  const t = useText().controls;
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported('speechSynthesis' in window);
    return () => window.speechSynthesis?.cancel();
  }, []);
  if (!supported) return null;

  const toggle = () => {
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      return setSpeaking(false);
    }
    const u = new SpeechSynthesisUtterance(text);
    // The device picks a voice for this language. Without one for it, most devices fall back to their default voice.
    u.lang = lang === 'he' ? 'he-IL' : lang || 'en-US';
    u.onend = u.onerror = () => setSpeaking(false);
    synth.cancel();
    synth.speak(u);
    setSpeaking(true);
  };

  return (
    <button type="button" className={className} onClick={toggle} aria-pressed={speaking}>
      <Icon name={speaking ? 'stop' : 'speaker'} />
      <span>{speaking ? t.stop : t.listen}</span>
    </button>
  );
}
