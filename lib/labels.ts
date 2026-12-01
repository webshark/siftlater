// The few headings that sit around an item's content, in the item's own language.
// Controls (buttons, panels like Details and Share) stay in English; only what frames the content follows it.
// ponytail: a fixed list of nine languages. Any other language falls back to English headings.
type Labels = { summary: string; takeaways: string; connects: string; matters: (n: number) => string };

const L: Record<string, Labels> = {
  en: { summary: 'Summary', takeaways: 'Takeaways', connects: 'How this connects to your goals', matters: (n) => `Matters to your goals: ${n} of 5` },
  he: { summary: 'סיכום', takeaways: 'נקודות עיקריות', connects: 'איך זה מתחבר למטרות שלך', matters: (n) => `רלוונטיות למטרות שלך: ${n} מתוך 5` },
  ar: { summary: 'الملخص', takeaways: 'أهم النقاط', connects: 'كيف يرتبط هذا بأهدافك', matters: (n) => `الأهمية لأهدافك: ${n} من 5` },
  es: { summary: 'Resumen', takeaways: 'Puntos clave', connects: 'Cómo se relaciona con tus objetivos', matters: (n) => `Relevancia para tus objetivos: ${n} de 5` },
  fr: { summary: 'Résumé', takeaways: 'Points clés', connects: 'Le lien avec vos objectifs', matters: (n) => `Pertinence pour vos objectifs : ${n} sur 5` },
  de: { summary: 'Zusammenfassung', takeaways: 'Kernpunkte', connects: 'Bezug zu deinen Zielen', matters: (n) => `Relevanz für deine Ziele: ${n} von 5` },
  it: { summary: 'Riepilogo', takeaways: 'Punti chiave', connects: 'Come si collega ai tuoi obiettivi', matters: (n) => `Rilevanza per i tuoi obiettivi: ${n} su 5` },
  pt: { summary: 'Resumo', takeaways: 'Pontos principais', connects: 'Como isto se liga aos seus objetivos', matters: (n) => `Relevância para os seus objetivos: ${n} de 5` },
  ru: { summary: 'Кратко', takeaways: 'Главное', connects: 'Как это связано с вашими целями', matters: (n) => `Важность для ваших целей: ${n} из 5` },
};

export const labels = (lang: string | null | undefined): Labels => L[lang ?? 'en'] ?? L.en;
