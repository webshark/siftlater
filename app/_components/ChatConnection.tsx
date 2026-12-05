import { botUsername, preferredChat, whatsAppNumber, whatsAppSetup } from '@/lib/config.ts';
import type { User } from '@/lib/users.ts';
import { canConnectWhatsApp } from '@/lib/wa-storage.ts';
import { disconnectWhatsApp } from '@/app/actions.ts';
import { AutoRefresh } from './AutoRefresh.tsx';
import { ConnectWhatsApp, WhatsAppIcon } from './ConnectWhatsApp.tsx';
import { FirstLinkGuide } from './FirstLinkGuide.tsx';
import { TelegramConnect, TelegramIcon } from './TelegramConnect.tsx';
import { Icon } from './Icon.tsx';
import styles from './ChatConnection.module.css';

type Props = {
  user: User;
  telegramLink: string | null;
  inbox?: boolean;
  firstVisit?: boolean;
  showGuideLink?: boolean;
  refreshOnConnect?: boolean;
  /** On the Settings page: a heading with its colour tile, and once a chat is linked, one row per app. */
  settings?: boolean;
};

/** Whether this user has a chat linked that this SiftLater can reach. */
export function chatLinked(user: User): boolean {
  return Boolean(user.chat_id) || Boolean(user.wa_chat_id && user.wa_instance === whatsAppSetup()?.instance);
}

const INTRO = 'Send SiftLater the articles and videos you want to come back to. It organizes them by topic and helps you decide what’s worth reading or watching.';

export function ChatConnection({ user, telegramLink, inbox, firstVisit, showGuideLink, refreshOnConnect = true, settings }: Props) {
  const whatsapp = canConnectWhatsApp(user);
  const waLinked = Boolean(user.wa_chat_id && user.wa_instance === whatsAppSetup()?.instance);
  const tgLinked = Boolean(user.chat_id);
  const linked = chatLinked(user);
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

  if (settings && linked) {
    return (
      <section id="chat-apps" className="panel panel--sm" aria-labelledby="chat-heading">
        <div className="prefs-head">
          <span className="prefs-tile prefs-tile--coral"><Icon name="chat" /></span>
          <h2 id="chat-heading">Your chat apps</h2>
        </div>
        <p className="muted">{INTRO}</p>
        {showGuideLink && <a href="/">See how to send your first link</a>}
        <div className="prefs-apps">
          {waLinked ? (
            <div className="prefs-app prefs-app__row">
              <span className="prefs-app__icon prefs-app__icon--wa"><WhatsAppIcon /></span>
              <span className="prefs-app__name">WhatsApp</span>
              <span className="prefs-badge"><Icon name="check" size={14} />Connected</span>
              <form action={disconnectWhatsApp}><button type="submit" className="linklike">Disconnect</button></form>
            </div>
          ) : whatsapp && (
            <details className="prefs-app">
              <summary className="prefs-app__row">
                <span className="prefs-app__icon prefs-app__icon--wa"><WhatsAppIcon /></span>
                <span className="prefs-app__name">WhatsApp</span>
                <span className="btn btn--whatsapp btn--sm">Connect</span>
              </summary>
              <ConnectWhatsApp number={whatsAppNumber()} refreshOnSend={refreshOnConnect && !telegramLink} />
            </details>
          )}
          {tgLinked ? (
            <div className="prefs-app prefs-app__row">
              <span className="prefs-app__icon"><TelegramIcon /></span>
              <span className="prefs-app__name">Telegram</span>
              <span className="prefs-badge"><Icon name="check" size={14} />Connected</span>
            </div>
          ) : telegramLink && (
            <div className="prefs-app prefs-app__row">
              <span className="prefs-app__icon"><TelegramIcon /></span>
              <span className="prefs-app__name">Telegram<small>Tap Start in Telegram to connect.</small></span>
              <a className="btn btn--telegram btn--sm" href={telegramLink} target="_blank" rel="noopener noreferrer">Connect</a>
            </div>
          )}
        </div>
        {telegramLink && refreshOnConnect && <AutoRefresh />}
      </section>
    );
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
      {settings ? (
        <div className="prefs-head">
          <span className="prefs-tile prefs-tile--coral"><Icon name="chat" /></span>
          <h2 id="chat-heading">{heading}</h2>
        </div>
      ) : <Heading id="chat-heading">{heading}</Heading>}
      {!linked && !whatsapp && !telegramLink ? (
        <a href="/settings#save">See how to save from your browser</a>
      ) : (
        <>
          <p className={styles.intro}>{INTRO}</p>
          {waLinked && (
            <form action={disconnectWhatsApp}>
              <p><strong>WhatsApp</strong> · Connected <button type="submit" className="linklike">Disconnect</button></p>
            </form>
          )}
          {tgLinked && <p><strong>Telegram</strong> · Connected</p>}
          {linked && showGuideLink && <a href="/">See how to send your first link</a>}
          <div className={`${styles.options} ${both ? styles.choices : ''}`}>
            {whatsapp && (
              <details className={styles.whatsapp}>
                <summary className={`btn btn--whatsapp ${styles.button}`}><WhatsAppIcon />Connect WhatsApp</summary>
                <ConnectWhatsApp number={whatsAppNumber()} refreshOnSend={refreshOnConnect && !telegramLink} />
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
