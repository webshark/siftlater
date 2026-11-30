// The few headings that sit around an item's content, in the item's own language.
// Controls (buttons, panels like Details and Share) stay in English; only what frames the content follows it.
// ponytail: a fixed list of nine languages. Any other language falls back to English headings.
type Labels = { summary: string; takeaways: string; connects: string; matters: (n: number) => string };

const L: Record<string, Labels> = {
  en: { summary: 'Summary', takeaways: 'Takeaways', connects: 'How this connects to your work', matters: (n) => `Matters to your work: ${n} of 5` },
  he: { summary: 'סיכום', takeaways: 'נקודות עיקריות', connects: 'איך זה מתחבר לעבודה שלך', matters: (n) => `רלוונטיות לעבודה שלך: ${n} מתוך 5` },
  ar: { summary: 'الملخص', takeaways: 'أهم النقاط', connects: 'كيف يرتبط هذا بعملك', matters: (n) => `الأهمية لعملك: ${n} من 5` },
  es: { summary: 'Resumen', takeaways: 'Puntos clave', connects: 'Cómo se relaciona con tu trabajo', matters: (n) => `Relevancia para tu trabajo: ${n} de 5` },
  fr: { summary: 'Résumé', takeaways: 'Points clés', connects: 'Le lien avec votre travail', matters: (n) => `Pertinence pour votre travail : ${n} sur 5` },
  de: { summary: 'Zusammenfassung', takeaways: 'Kernpunkte', connects: 'Bezug zu deiner Arbeit', matters: (n) => `Relevanz für deine Arbeit: ${n} von 5` },
  it: { summary: 'Riepilogo', takeaways: 'Punti chiave', connects: 'Come si collega al tuo lavoro', matters: (n) => `Rilevanza per il tuo lavoro: ${n} su 5` },
  pt: { summary: 'Resumo', takeaways: 'Pontos principais', connects: 'Como isto se liga ao seu trabalho', matters: (n) => `Relevância para o seu trabalho: ${n} de 5` },
  ru: { summary: 'Кратко', takeaways: 'Главное', connects: 'Как это связано с вашей работой', matters: (n) => `Важность для вашей работы: ${n} из 5` },
};

export const labels = (lang: string | null | undefined): Labels => L[lang ?? 'en'] ?? L.en;
