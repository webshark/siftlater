import styles from './FirstLinkGuide.module.css';
import { uiText } from '@/lib/session.ts';

type Props = {
  chat: 'WhatsApp' | 'Telegram';
  href?: string;
};

export async function FirstLinkGuide({ chat, href }: Props) {
  const t = (await uiText()).chat;
  return (
    <section className={styles.guide} aria-labelledby="first-link-title">
      <h1 id="first-link-title">{t.firstTitle}</h1>
      <p className={styles.intro}>{t.firstText(chat)}</p>
      {href && <a className={`btn ${chat === 'Telegram' ? styles.telegram : 'btn--whatsapp'}`} href={href}>{t.openApp(chat)}</a>}
      <aside className={styles.example}>
        <strong>{t.example}</strong>
        <h2>{t.sampleTitle}</h2>
        <p>{t.sampleSummary}</p>
      </aside>
    </section>
  );
}
