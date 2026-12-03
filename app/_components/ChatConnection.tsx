import { botUsername, preferredChat, whatsAppNumber, whatsAppSetup } from '@/lib/config.ts';
import type { User } from '@/lib/users.ts';
import { canConnectWhatsApp } from '@/lib/wa-storage.ts';
import { AutoRefresh } from './AutoRefresh.tsx';
import { ConnectWhatsApp, WhatsAppIcon } from './ConnectWhatsApp.tsx';
import { FirstLinkGuide } from './FirstLinkGuide.tsx';
import { TelegramConnect } from './TelegramConnect.tsx';
import styles from './ChatConnection.module.css';

type Props = {
  user: User;
  telegramLink: string | null;
  inbox?: boolean;
  firstVisit?: boolean;
  showGuideLink?: boolean;
  refreshOnConnect?: boolean;
};

export function ChatConnection({ user, telegramLink, inbox, firstVisit, showGuideLink, refreshOnConnect = true }: Props) {
  const whatsapp = canConnectWhatsApp(user);
  const waLinked = Boolean(user.wa_chat_id && user.wa_instance === whatsAppSetup()?.instance);
  const tgLinked = Boolean(user.chat_id);
  const linked = waLinked || tgLinked;
  if (inbox && !firstVisit && (linked || (!whatsapp && !telegramLink))) return null;
  if (!linked && !whatsapp && !telegramLink && !firstVisit) return null;

  if (firstVisit && linked) {
    const number = waLinked && whatsAppNumber();
    const bot = tgLinked && botUsername();
    if (waLinked && (!tgLinked || (number && (!bot || preferredChat() === 'whatsapp')))) {
      return <FirstLinkGuide chat="WhatsApp" href={number ? `https://wa.me/${number}` : undefined} />;
    }
    return <FirstLinkGuide chat="Telegram" href={bot ? `https://t.me/${bot}` : undefined} />;
  }

  const Heading = firstVisit ? 'h1' : 'h2';
  const both = Boolean(whatsapp && telegramLink);
  let heading = 'Connect your chat to SiftLater';
  if (linked) heading = 'Your chat apps';
  else if (!whatsapp && !telegramLink) heading = 'Save your first link';
  else if (!both) heading = whatsapp ? 'Connect WhatsApp to SiftLater' : 'Connect Telegram to SiftLater';
  const sectionClass = firstVisit ? styles.welcome : 'panel panel--sm';

  return (
    <section id="chat-apps" className={sectionClass} aria-labelledby="chat-heading">
      <Heading id="chat-heading">{heading}</Heading>
      {!linked && !whatsapp && !telegramLink ? (
        <a href="/settings#save">See how to save from your browser</a>
      ) : (
        <>
          <p className={styles.intro}>Send SiftLater the articles and videos you want to come back to. It organizes them by topic and helps you decide what’s worth reading or watching.</p>
          {waLinked && <p><strong>WhatsApp</strong> · Connected</p>}
          {tgLinked && <p><strong>Telegram</strong> · Connected</p>}
          {linked && showGuideLink && <a href="/">See how to send your first link</a>}
          <div className={`${styles.options} ${both ? styles.choices : ''}`}>
            {whatsapp && (
              <details className={styles.whatsapp}>
                <summary className={`btn btn--whatsapp ${styles.button}`}><WhatsAppIcon />Connect WhatsApp</summary>
                <ConnectWhatsApp refreshOnSend={refreshOnConnect && !telegramLink} />
              </details>
            )}
            {both && <span className={styles.or}>or</span>}
            {telegramLink && <TelegramConnect href={telegramLink} />}
          </div>
          {telegramLink && refreshOnConnect && <AutoRefresh />}
        </>
      )}
    </section>
  );
}
