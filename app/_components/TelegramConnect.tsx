'use client';

import { useId, useState } from 'react';
import styles from './ChatConnection.module.css';
import { useText } from './Lang.tsx';

export function TelegramIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M21.5 3.5 18.3 20c-.2 1.1-.9 1.4-1.8.8l-5-3.7-2.4 2.3c-.3.3-.5.5-1 .5l.4-5.2 9.5-8.6c.4-.4-.1-.6-.6-.3L5.6 13.2.5 11.6c-1-.3-1-1 .2-1.5l19.7-7.6c.9-.3 1.4.2 1.1 1Z" />
    </svg>
  );
}

export function TelegramConnect({ href }: { href: string }) {
  const hint = useId();
  const [show, setShow] = useState(false);
  const t = useText().chat;
  return (
    <span className={styles.telegramOption}
      onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}
      onFocus={() => setShow(true)} onBlur={() => setShow(false)}
      onKeyDown={e => { if (e.key === 'Escape') setShow(false); }}>
      <a className={`btn ${styles.button} ${styles.telegram}`} href={href} target="_blank" rel="noopener noreferrer" aria-describedby={hint}>
        <TelegramIcon />
        {t.connectTelegram}
      </a>
      <span role="tooltip" id={hint} className={styles.tooltip} hidden={!show}>{t.tgHint}</span>
    </span>
  );
}
