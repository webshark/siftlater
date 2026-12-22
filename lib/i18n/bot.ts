// What the Telegram bot and the WhatsApp number say, in each interface language. Kept apart from en.ts and its
// copies because only the server uses it: the site's dictionaries go to the browser, these do not. Text from
// outside (titles, topics, error messages, an email address) arrives here already escaped by the caller, so
// nothing in this file escapes anything. Commands (/next, /disconnect) stay as they are in every language.
import type { Lang } from './index.ts';
import { language } from '../config.ts';
import { workLanguage } from '../usage.ts';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const en = {
  // Replies and buttons
  open: 'Open in SiftLater',
  openShort: 'Open',
  openApp: 'Open SiftLater',
  openItem: 'Open item',
  untitled: 'Untitled',
  imageSource: 'Image you sent',
  saved: 'Saved.',
  /** The instant reply while a save runs; one is picked at random. */
  sifting: [
    'Got it. Sifting through it now…',
    'In the sifter. Back in under a minute.',
    'Sifting the gold from the gravel…',
    'Shaking it through the sieve…',
    'Got it. Separating the signal from the noise…',
  ],
  alreadySaved: (title: string) => `Already saved: ${title}`,
  interrupted: 'The save was interrupted. Open this item to check its status and retry.',
  wentWrongWith: (what: string, why: string) => `Something went wrong with ${what}: ${why}`,
  wentWrong: (why: string) => `Something went wrong: ${why}`,
  help:
    'Send me a link and I will save, summarize and sort it. Add a few words next to the link and I keep them as your note.\n' +
    'Send a screenshot and I read it.\nAsk a question in plain words and I answer from what you saved.\n' +
    '/digest sends what is still waiting. /next goes through it here, one at a time.\n' +
    'Reply to any of my cards with a few words to add them as your note.',
  helpWhatsApp: 'Tap a button on a card, or react to it with 👍 for done. /listen reads the top five.',
  /** The last line of the help in both chats. Telegram shows the command as a link, so it is one tap. */
  helpDisconnect: '/disconnect unlinks this chat.',
  youAreConnected: 'You are connected.',
  audioUnavailable: 'Audio messages are unavailable.',
  tooManyLinks: (n: number, max: number) => `That message had ${n} links. I saved the first ${max}; send the others again.`,
  itemGone: 'That item is no longer in SiftLater.',
  noteFull: (title: string) => `The note on "${title}" is full (2,000 characters). Edit it in SiftLater to make room.`,
  noteAdded: (title: string) => `Note added to: ${title}`,
  cannotDo: 'I can save links and images, and answer questions about what you saved. Send me a link to start.',

  // Linking a Telegram chat
  connected: 'Connected. Send me any link and I will save it to SiftLater.',
  /** `account` is already escaped and marked up, and in Hebrew carries its own "to" prefix. */
  connectAsk: (account: string) =>
    `Connect this chat to ${account}?\n\nOnly do this if that is your own address and you pressed Connect Telegram in SiftLater.`,
  theAccount: (email: string) => `the SiftLater account ${email}`,
  thisSiftLater: 'this SiftLater',
  connect: 'Connect',
  cancel: 'Cancel',
  linkFailed: 'Something went wrong. Press Connect Telegram in SiftLater again.',
  alreadyConnected: 'This chat is already connected.',
  notConnected: 'Not connected.',
  linkExpired: 'This link no longer works. Press Connect Telegram in SiftLater again.',

  // Digest
  week: 'Your week in SiftLater',
  unopened: (n: number) => `${plural(n, 'thing', 'things')} you saved and have not opened`,
  unsorted: 'Unsorted',
  andMore: (n: number) => `and ${n} more`,
  nothingWaiting: 'Nothing is waiting. Everything you saved has been opened.',
  sendNext: 'Send /next to open a card.',
  goThrough: 'Go through them here',
  listenTop: '🔊 Listen to the top five',
  openNew: 'Open New in SiftLater',
  waiting: (n: number) => `${n} waiting`,
  nothingWaitingShort: 'Nothing is waiting.',
  andMoreDot: (n: number) => `And ${n} more.`,
  fromFavorites: 'From your Favorites',
  remember: 'Remember this? You added it to Favorites a while ago',

  // Cards
  favorite: '★ Favorite',
  later: '⏰ Later',
  done: '✓ Done',
  drop: '✕ Drop',
  listen: '🔊 Listen',
  share: '🔗 Share',
  back: '← Back',
  laterChoice: { tomorrow: 'Tomorrow', saturday: 'Saturday', week: 'Next week' },
  decided: { keep: '★ Favorited', done: '✓ Done', drop: '✕ Dropped to Archive', later: '⏰ Later' },
  backOn: (date: string) => `⏰ Back ${date}`,
  allDone: 'That is everything waiting. Nothing left in New.',
  nothingToRead: 'Nothing is waiting, so there is nothing to read.',
  noSummaryToRead: 'That item has no summary to read yet.',
  topFive: 'Your top five in SiftLater',
  listenOff: 'Listen is turned off.',
  makingAudio: 'Making the audio. It takes a few seconds.',
  reviewShare: 'Check the summary before sharing. It may contain text from your screenshot or an older caption.',
  reviewButton: 'Review and share',
  sharingOff: 'Sharing is turned off.',
  linkReady: 'Public link ready',
  stopSharing: 'Stop sharing in SiftLater',
  notWaitingApproval: 'This video is no longer waiting for approval.',
  watching: 'Watching the video…',
  watchingLong: 'Watching the video. This takes up to a minute…',

  // After a save
  filed: (topic: string, withNote: boolean) => `Filed under ${topic}${withNote ? ', with your note' : ''}`,
  savedNoTopic: 'Saved without a topic.',
  noTopic: 'No topic',
  savedTick: 'Saved ✓',
  noSubtitles: 'Saved, but this video has no subtitles. I can watch it instead, reading its speech and the text on screen, for about 1 cent.',
  watchVideo: '🎬 Watch the video',
  couldNotRead: (why: string) => `Saved the link, but I could not read it: ${why}\nYou can retry it in SiftLater.`,
  errors: {
    images: 'The current AI model cannot read images. Switch SIFT_MODEL to a Claude model, then press Retry.',
    slow: 'That took too long. Press Retry to try again.',
    plan: 'The AI model is not available on the current plan.',
    unreadable: 'The AI model gave an answer that could not be read. Try again.',
    monthly: (limit: number) => `You’ve used all ${limit} reads this month. Failed attempts and retries count. Your item is saved. Try again next month.`,
  },

  // Morning run
  backFromLater: 'Back from Later',
  moreBack: (n: number) => `And ${n} more are back in New.`,
  archivedShort: (n: number) => `Moved ${n} unopened items to Archive. You can still find them in SiftLater.`,
  archived: (n: number, days: number) =>
    `Moved ${plural(n, 'item', 'items')} you did not open in ${days} days to Archive. Search still finds ${n === 1 ? 'it' : 'them'}.`,
  openArchive: 'Open Archive',
  lastCall: 'Last call',
  lastCallShort: (days: number) => `These items move to Archive in ${days} days unless you open, favorite or snooze them.`,
  lastCallSendNext: 'Send /next to go through them.',
  lastCallLong: (waited: number, left: number) =>
    `These have waited ${waited} days. They move to Archive in ${plural(left, 'day', 'days')} unless you open them, add them to Favorites or snooze them.`,
  pick: "Today's pick",
  pickOf: (i: number, n: number) => `Today's pick, ${i} of ${n}`,

  // WhatsApp
  welcome:
    'You’re connected to SiftLater! Send your first link here.\n\n' +
    'Each link comes back as a card with three buttons. Tapping one is optional:\n' +
    '• Favorite keeps it for good.\n• Later hides it until Saturday.\n• Summary sends its summary here.\n' +
    'Tap nothing and it waits in your New list.\n\n' +
    'Save this number as SiftLater, so its messages show SiftLater instead of a number.\n\n' +
    'Connected by mistake? Send /disconnect.',
  hint: 'Tap a button on the card you want to change. For other actions, open the item link or reply directly to its card.',
  noSummaryYet: 'That item has no summary yet.',
  publicLinkTo: 'Public link to this item',
  shareButton: 'Share',
  processingInterrupted: 'Processing was interrupted. Check the item in SiftLater before trying again.',
  disconnected: 'Disconnected. This chat no longer saves to SiftLater. To connect it again, open Settings in SiftLater.',
  alreadyConnectedSend: 'This chat is already connected. Send a link to save it.',
  /** WhatsApp button labels: keep them short (WhatsApp cuts long ones). */
  buttons: { keep: '⭐ Favorite', later: '⏰ Later', summary: '📝 Summary', drop: '❌ Drop', done: '✅ Done', connect: 'Connect', audio: 'Watch for about 1 cent' },
  /** `account` is already escaped, or null for the self-hosted owner. */
  connectWhatsApp: (account: string | null) =>
    `Connect WhatsApp to SiftLater?\n\n${account ? `Tap Connect to link this chat to ${account}.` : 'Tap Connect to link your account.'} ` +
    'Then send articles or videos here whenever you want to come back to them.\n\nThis request expires in 10 minutes.',
  accountNumber: (id: number) => `SiftLater account #${id}`,
  numberTaken: 'Someone asked to connect this number to another SiftLater account. Nothing changed. To move this chat, send /disconnect here first.',
  whatsAppDown: '⚠️ WhatsApp is disconnected or restricted. Links people send it may not be saved, and replies may not go out. Check the linked number in Green-API.',
};

export type BotStrings = typeof en;

const he: BotStrings = {
  open: 'פתיחה ב־SiftLater',
  openShort: 'פתיחה',
  openApp: 'פתיחת SiftLater',
  openItem: 'פתיחת הפריט',
  untitled: 'ללא כותרת',
  imageSource: 'תמונה ששלחת',
  saved: 'נשמר.',
  sifting: [
    'קיבלתי. הניפוי התחיל…',
    'במסננת. אחזור תוך פחות מדקה.',
    'מפרידים את הזהב מהחצץ…',
    'מנערים את זה במסננת…',
    'קיבלתי. מפרידים את העיקר מהרעש…',
  ],
  alreadySaved: (title) => `כבר נשמר: ${title}`,
  interrupted: 'השמירה נקטעה. כדאי לפתוח את הפריט, לבדוק את מצבו ולנסות שוב.',
  wentWrongWith: (what, why) => `משהו השתבש עם ${what}: ${why}`,
  wentWrong: (why) => `משהו השתבש: ${why}`,
  help:
    'שלחו לי קישור ואשמור, אסכם ואמיין אותו. מילים שנכתבות ליד הקישור יישמרו כהערה שלך.\n' +
    'שלחו צילום מסך ואקרא אותו.\nשאלו שאלה במילים פשוטות ואענה ממה ששמרת.\n' +
    '/digest שולח את מה שעדיין מחכה. /next עובר עליו כאן, אחד אחד.\n' +
    'תשובה לאחד הכרטיסים שלי בכמה מילים תוסיף אותן כהערה.',
  helpWhatsApp: 'אפשר להקיש על כפתור בכרטיס, או להגיב עליו ב־👍 כדי לסמן כבוצע. /listen מקריא את חמשת הראשונים.',
  helpDisconnect: '/disconnect מנתק את הצ׳אט הזה.',
  youAreConnected: 'החיבור פעיל.',
  audioUnavailable: 'הודעות קוליות לא זמינות.',
  tooManyLinks: (n, max) => `בהודעה היו ${n} קישורים. שמרתי את ${max} הראשונים; את השאר צריך לשלוח שוב.`,
  itemGone: 'הפריט הזה כבר לא נמצא ב־SiftLater.',
  noteFull: (title) => `ההערה על "${title}" מלאה (2,000 תווים). אפשר לערוך אותה ב־SiftLater כדי לפנות מקום.`,
  noteAdded: (title) => `ההערה נוספה ל: ${title}`,
  cannotDo: 'אפשר לשמור כאן קישורים ותמונות, ולשאול שאלות על מה ששמרת. שלחו קישור כדי להתחיל.',

  connected: 'מחובר. שלחו לי כל קישור ואשמור אותו ב־SiftLater.',
  connectAsk: (account) =>
    `לחבר את הצ׳אט הזה ${account}?\n\nכדאי לעשות זאת רק אם זו הכתובת שלך ולחצת על חיבור Telegram ב־SiftLater.`,
  theAccount: (email) => `לחשבון ה־SiftLater ${email}`,
  thisSiftLater: 'ל־SiftLater הזה',
  connect: 'חיבור',
  cancel: 'ביטול',
  linkFailed: 'משהו השתבש. יש ללחוץ שוב על חיבור Telegram ב־SiftLater.',
  alreadyConnected: 'הצ׳אט הזה כבר מחובר.',
  notConnected: 'לא חובר.',
  linkExpired: 'הקישור הזה כבר לא עובד. יש ללחוץ שוב על חיבור Telegram ב־SiftLater.',

  week: 'השבוע שלך ב־SiftLater',
  unopened: (n) => (n === 1 ? 'פריט אחד ששמרת ועוד לא נפתח' : `${n} פריטים ששמרת ועוד לא נפתחו`),
  unsorted: 'ללא נושא',
  andMore: (n) => `ועוד ${n}`,
  nothingWaiting: 'שום דבר לא מחכה. כל מה ששמרת כבר נפתח.',
  sendNext: 'שלחו /next כדי לפתוח כרטיס.',
  goThrough: 'לעבור עליהם כאן',
  listenTop: '🔊 האזנה לחמשת הראשונים',
  openNew: 'פתיחת חדשים ב־SiftLater',
  waiting: (n) => `${n} מחכים`,
  nothingWaitingShort: 'שום דבר לא מחכה.',
  andMoreDot: (n) => `ועוד ${n}.`,
  fromFavorites: 'מהמועדפים שלך',
  remember: 'זוכרים את זה? הוספת את זה למועדפים לפני זמן מה',

  favorite: '★ מועדף',
  later: '⏰ אחר כך',
  done: '✓ בוצע',
  drop: '✕ הסרה',
  listen: '🔊 האזנה',
  share: '🔗 שיתוף',
  back: '→ חזרה',
  laterChoice: { tomorrow: 'מחר', saturday: 'שבת', week: 'שבוע הבא' },
  decided: { keep: '★ נוסף למועדפים', done: '✓ בוצע', drop: '✕ הועבר לארכיון', later: '⏰ אחר כך' },
  backOn: (date) => `⏰ יחזור ב־${date}`,
  allDone: 'זה כל מה שחיכה. לא נשאר כלום בחדשים.',
  nothingToRead: 'שום דבר לא מחכה, אז אין מה להקריא.',
  noSummaryToRead: 'לפריט הזה עוד אין סיכום להקריא.',
  topFive: 'חמשת הראשונים שלך ב־SiftLater',
  listenOff: 'ההאזנה כבויה.',
  makingAudio: 'ההקלטה בהכנה. זה לוקח כמה שניות.',
  reviewShare: 'לפני השיתוף כדאי לבדוק אם הסיכום כולל טקסט מצילום המסך או מכיתוב ישן.',
  reviewButton: 'בדיקה ושיתוף',
  sharingOff: 'השיתוף כבוי.',
  linkReady: 'הקישור הציבורי מוכן',
  stopSharing: 'הפסקת השיתוף ב־SiftLater',
  notWaitingApproval: 'הסרטון הזה כבר לא מחכה לאישור.',
  watching: 'צפייה בסרטון…',
  watchingLong: 'צפייה בסרטון. זה לוקח עד דקה…',

  filed: (topic, withNote) => `תויק תחת ${topic}${withNote ? ', עם ההערה שלך' : ''}`,
  savedNoTopic: 'נשמר בלי נושא.',
  noTopic: 'ללא נושא',
  savedTick: 'נשמר ✓',
  noSubtitles: 'נשמר, אבל לסרטון הזה אין כתוביות. אפשר שאצפה בו במקום, ואקרא את הדיבור ואת הטקסט שעל המסך, בעלות של בערך סנט אחד.',
  watchVideo: '🎬 צפייה בסרטון',
  couldNotRead: (why) => `הקישור נשמר, אבל לא הצלחתי לקרוא אותו: ${why}\nאפשר לנסות שוב ב־SiftLater.`,
  errors: {
    images: 'מודל ה־AI הנוכחי לא יודע לקרוא תמונות. יש להחליף את SIFT_MODEL למודל Claude, ואז ללחוץ על ניסיון חוזר.',
    slow: 'זה לקח יותר מדי זמן. אפשר ללחוץ על ניסיון חוזר.',
    plan: 'מודל ה־AI לא זמין בתוכנית הנוכחית.',
    unreadable: 'מודל ה־AI החזיר תשובה שאי אפשר לקרוא. אפשר לנסות שוב.',
    monthly: (limit) => `ניצלת את כל ${limit} הקריאות החודשיות, כולל ניסיונות שנכשלו וניסיונות חוזרים. הפריט נשמר. אפשר לנסות שוב בחודש הבא.`,
  },

  backFromLater: 'חזר מ"אחר כך"',
  moreBack: (n) => `ועוד ${n} חזרו לחדשים.`,
  archivedShort: (n) => `${n} פריטים שלא נפתחו הועברו לארכיון. עדיין אפשר למצוא אותם ב־SiftLater.`,
  archived: (n, days) =>
    n === 1
      ? `פריט אחד שלא נפתח ${days} ימים הועבר לארכיון. החיפוש עדיין מוצא אותו.`
      : `${n} פריטים שלא נפתחו ${days} ימים הועברו לארכיון. החיפוש עדיין מוצא אותם.`,
  openArchive: 'פתיחת הארכיון',
  lastCall: 'קריאה אחרונה',
  lastCallShort: (days) => `הפריטים האלה יעברו לארכיון בעוד ${days} ימים, אלא אם ייפתחו, יסומנו כמועדפים או יידחו.`,
  lastCallSendNext: 'שלחו /next כדי לעבור עליהם.',
  lastCallLong: (waited, left) =>
    `אלה מחכים כבר ${waited} ימים. הם יעברו לארכיון בעוד ${left === 1 ? 'יום אחד' : `${left} ימים`}, אלא אם ייפתחו, יתווספו למועדפים או יידחו.`,
  pick: 'הבחירה של היום',
  pickOf: (i, n) => `הבחירה של היום, ${i} מתוך ${n}`,

  welcome:
    'התחברת ל־SiftLater! אפשר לשלוח לכאן את הקישור הראשון.\n\n' +
    'כל קישור חוזר ככרטיס עם שלושה כפתורים. ההקשה עליהם היא לא חובה:\n' +
    '• מועדף שומר אותו לתמיד.\n• אחר כך מסתיר אותו עד שבת.\n• סיכום שולח לכאן את הסיכום שלו.\n' +
    'בלי הקשה, הוא מחכה ברשימת החדשים.\n\n' +
    'כדאי לשמור את המספר הזה בשם SiftLater, כדי שההודעות יופיעו עם השם במקום עם מספר.\n\n' +
    'התחברת בטעות? שלחו /disconnect.',
  hint: 'יש להקיש על כפתור בכרטיס שרוצים לשנות. לפעולות אחרות, אפשר לפתוח את הקישור לפריט או להשיב ישירות לכרטיס שלו.',
  noSummaryYet: 'לפריט הזה עוד אין סיכום.',
  publicLinkTo: 'קישור ציבורי לפריט הזה',
  shareButton: 'שיתוף',
  processingInterrupted: 'העיבוד נקטע. כדאי לבדוק את הפריט ב־SiftLater לפני שמנסים שוב.',
  disconnected: 'נותק. הצ׳אט הזה כבר לא שומר ל־SiftLater. כדי לחבר אותו שוב, יש לפתוח את ההגדרות ב־SiftLater.',
  alreadyConnectedSend: 'הצ׳אט הזה כבר מחובר. שלחו קישור כדי לשמור אותו.',
  buttons: { keep: '⭐ מועדף', later: '⏰ אחר כך', summary: '📝 סיכום', drop: '❌ הסרה', done: '✅ בוצע', connect: 'חיבור', audio: 'צפייה, כסנט אחד' },
  connectWhatsApp: (account) =>
    `לחבר את WhatsApp ל־SiftLater?\n\n${account ? `יש להקיש על חיבור כדי לקשר את הצ׳אט הזה ל־${account}.` : 'יש להקיש על חיבור כדי לקשר את החשבון שלך.'} ` +
    'אחר כך אפשר לשלוח לכאן כתבות או סרטונים בכל פעם שרוצים לחזור אליהם.\n\nהבקשה תפוג בעוד 10 דקות.',
  accountNumber: (id) => `חשבון SiftLater מספר ${id}`,
  numberTaken: 'מישהו ביקש לחבר את המספר הזה לחשבון SiftLater אחר. שום דבר לא השתנה. כדי להעביר את הצ׳אט, יש לשלוח כאן קודם /disconnect.',
  whatsAppDown: '⚠️ WhatsApp מנותק או מוגבל. ייתכן שקישורים שנשלחים אליו לא נשמרים ושתשובות לא יוצאות. צריך לבדוק את המספר המקושר ב־Green-API.',
};

const BOT: Record<Lang, BotStrings> = { en, he };
export const botStrings = (lang: Lang): BotStrings => BOT[lang];

/** The language of the user whose work is running (forUser), else this SiftLater's default. */
export const sayLanguage = (): Lang => workLanguage() ?? language();
/** The bot's words in that language. */
export const say = (): BotStrings => BOT[sayLanguage()];
