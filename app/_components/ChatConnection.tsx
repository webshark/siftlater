import { botUsername, chatSetup, preferredChat, SOURCE_URL, whatsAppNumber, whatsAppSetup } from '@/lib/config.ts';
import type { User } from '@/lib/users.ts';
import { canConnectWhatsApp } from '@/lib/wa-storage.ts';
import { disconnectTelegram, disconnectWhatsApp } from '@/app/actions.ts';
import { AutoRefresh } from './AutoRefresh.tsx';
import { ConnectWhatsApp, WhatsAppIcon } from './ConnectWhatsApp.tsx';
import { FirstLinkGuide } from './FirstLinkGuide.tsx';
import { TelegramConnect, TelegramIcon } from './TelegramConnect.tsx';
import { Icon } from './Icon.tsx';
import styles from './ChatConnection.module.css';
import { uiText } from '@/lib/session.ts';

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

export async function ChatConnection({ user, telegramLink, inbox, firstVisit, showGuideLink, refreshOnConnect = true, settings }: Props) {
  const whatsapp = canConnectWhatsApp(user);
  const waLinked = Boolean(user.wa_chat_id && user.wa_instance === whatsAppSetup()?.instance);
  const tgLinked = Boolean(user.chat_id);
  const linked = chatLinked(user);
  const t = (await uiText()).chat;
  // The admin of a SiftLater with no chat app configured: say so, rather than ask for a first link it cannot get.
  if (!settings && !linked && user.is_admin && !chatSetup()) {
    const Title = firstVisit ? 'h1' : 'h2';
    return (
      <section id="chat-apps" className={firstVisit ? styles.welcome : 'panel panel--sm'} aria-labelledby="chat-heading">
        <Title id="chat-heading">{t.noChatTitle}</Title>
        <p className={styles.intro}>{t.noChatText}</p>
        <p><a href={`${SOURCE_URL}#setup`} target="_blank" rel="noopener noreferrer">{t.noChatHow}</a> · <a href="/settings#save">{t.browserLink}</a></p>
      </section>
    );
  }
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
          <h2 id="chat-heading">{t.apps}</h2>
        </div>
        <p className="muted">{t.intro}</p>
        {showGuideLink && <a href="/">{t.guideLink}</a>}
        <div className="prefs-apps">
          {waLinked ? (
            <div className="prefs-app prefs-app__row">
              <span className="prefs-app__icon prefs-app__icon--wa"><WhatsAppIcon /></span>
              <span className="prefs-app__name">WhatsApp</span>
              <span className="prefs-badge"><Icon name="check" size={14} />{t.connected}</span>
              <form action={disconnectWhatsApp}><button type="submit" className="linklike">{t.disconnect}</button></form>
            </div>
          ) : whatsapp && (
            <details className="prefs-app">
              <summary className="prefs-app__row">
                <span className="prefs-app__icon prefs-app__icon--wa"><WhatsAppIcon /></span>
                <span className="prefs-app__name">WhatsApp</span>
                <span className="btn btn--whatsapp btn--sm">{t.connect}</span>
              </summary>
              <ConnectWhatsApp number={whatsAppNumber()} refreshOnSend={refreshOnConnect && !telegramLink} />
            </details>
          )}
          {tgLinked ? (
            <div className="prefs-app prefs-app__row">
              <span className="prefs-app__icon"><TelegramIcon /></span>
              <span className="prefs-app__name">Telegram</span>
              <span className="prefs-badge"><Icon name="check" size={14} />{t.connected}</span>
              <form action={disconnectTelegram}><button type="submit" className="linklike">{t.disconnect}</button></form>
            </div>
          ) : telegramLink && (
            <div className="prefs-app prefs-app__row">
              <span className="prefs-app__icon"><TelegramIcon /></span>
              <span className="prefs-app__name">Telegram<small>{t.tgHint}</small></span>
              <a className="btn btn--telegram btn--sm" href={telegramLink} target="_blank" rel="noopener noreferrer">{t.connect}</a>
            </div>
          )}
        </div>
        {telegramLink && refreshOnConnect && <AutoRefresh />}
      </section>
    );
  }

  const Heading = firstVisit ? 'h1' : 'h2';
  const both = Boolean(whatsapp && telegramLink);
  let heading = t.connectChat;
  if (linked) heading = t.apps;
  else if (!whatsapp && !telegramLink) heading = t.firstLink;
  else if (!both) heading = t.connectApp(whatsapp ? 'WhatsApp' : 'Telegram');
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
        <a href="/settings#save">{t.browserLink}</a>
      ) : (
        <>
          <p className={styles.intro}>{t.intro}</p>
          {waLinked && (
            <form action={disconnectWhatsApp}>
              <p><strong>WhatsApp</strong> · {t.connected} <button type="submit" className="linklike">{t.disconnect}</button></p>
            </form>
          )}
          {tgLinked && <p><strong>Telegram</strong> · {t.connected}</p>}
          {linked && showGuideLink && <a href="/">{t.guideLink}</a>}
          <div className={`${styles.options} ${both ? styles.choices : ''}`}>
            {whatsapp && (
              <details className={styles.whatsapp}>
                <summary className={`btn btn--whatsapp ${styles.button}`}><WhatsAppIcon />{t.connectWhatsApp}</summary>
                <ConnectWhatsApp number={whatsAppNumber()} refreshOnSend={refreshOnConnect && !telegramLink} />
              </details>
            )}
            {both && <span className={styles.or}>{t.or}</span>}
            {telegramLink && <TelegramConnect href={telegramLink} />}
          </div>
          {telegramLink && refreshOnConnect && <AutoRefresh />}
        </>
      )}
    </section>
  );
}
