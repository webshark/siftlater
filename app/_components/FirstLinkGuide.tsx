import styles from './FirstLinkGuide.module.css';

type Props = {
  chat: 'WhatsApp' | 'Telegram';
  href?: string;
};

export function FirstLinkGuide({ chat, href }: Props) {
  return (
    <section className={styles.guide} aria-labelledby="first-link-title">
      <h1 id="first-link-title">Send your first link</h1>
      <p className={styles.intro}>Found something you want to read or watch later? Copy the link and send it to SiftLater on {chat}. It’ll be here when you come back.</p>
      {href && <a className={`btn ${chat === 'Telegram' ? styles.telegram : 'btn--whatsapp'}`} href={href}>Open {chat}</a>}
    </section>
  );
}
