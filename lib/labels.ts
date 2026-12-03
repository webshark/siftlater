// The few headings that sit around an item's content, in the item's own language.
// Controls (buttons, panels like Details and Share) stay in English; only what frames the content follows it.
// ponytail: a fixed list of nine languages. Any other language falls back to English headings.
type Labels = {
  summary: string; takeaways: string; connects: string; matters: (n: number) => string;
  ingredients: string; method: string; places: string; serves: string; time: string; checklist: string;
};

const L: Record<string, Labels> = {
  en: { summary: 'Summary', takeaways: 'Takeaways', connects: 'How this connects to your goals', matters: (n) => `Matters to your goals: ${n} of 5`, ingredients: 'Ingredients', method: 'Method', places: 'Places', serves: 'Serves', time: 'Time', checklist: 'Checklist' },
  he: { summary: 'סיכום', takeaways: 'נקודות עיקריות', connects: 'איך זה מתחבר למטרות שלך', matters: (n) => `רלוונטיות למטרות שלך: ${n} מתוך 5`, ingredients: 'מצרכים', method: 'אופן ההכנה', places: 'מקומות', serves: 'מנות', time: 'זמן', checklist: "צ'קליסט" },
  ar: { summary: 'الملخص', takeaways: 'أهم النقاط', connects: 'كيف يرتبط هذا بأهدافك', matters: (n) => `الأهمية لأهدافك: ${n} من 5`, ingredients: 'المكونات', method: 'طريقة التحضير', places: 'أماكن', serves: 'الحصص', time: 'الوقت', checklist: 'قائمة التحقق' },
  es: { summary: 'Resumen', takeaways: 'Puntos clave', connects: 'Cómo se relaciona con tus objetivos', matters: (n) => `Relevancia para tus objetivos: ${n} de 5`, ingredients: 'Ingredientes', method: 'Preparación', places: 'Lugares', serves: 'Raciones', time: 'Tiempo', checklist: 'Lista de comprobación' },
  fr: { summary: 'Résumé', takeaways: 'Points clés', connects: 'Le lien avec vos objectifs', matters: (n) => `Pertinence pour vos objectifs : ${n} sur 5`, ingredients: 'Ingrédients', method: 'Préparation', places: 'Adresses', serves: 'Portions', time: 'Temps', checklist: 'Check-list' },
  de: { summary: 'Zusammenfassung', takeaways: 'Kernpunkte', connects: 'Bezug zu deinen Zielen', matters: (n) => `Relevanz für deine Ziele: ${n} von 5`, ingredients: 'Zutaten', method: 'Zubereitung', places: 'Orte', serves: 'Portionen', time: 'Zeit', checklist: 'Checkliste' },
  it: { summary: 'Riepilogo', takeaways: 'Punti chiave', connects: 'Come si collega ai tuoi obiettivi', matters: (n) => `Rilevanza per i tuoi obiettivi: ${n} su 5`, ingredients: 'Ingredienti', method: 'Preparazione', places: 'Luoghi', serves: 'Porzioni', time: 'Tempo', checklist: 'Checklist' },
  pt: { summary: 'Resumo', takeaways: 'Pontos principais', connects: 'Como isto se liga aos seus objetivos', matters: (n) => `Relevância para os seus objetivos: ${n} de 5`, ingredients: 'Ingredientes', method: 'Modo de preparo', places: 'Lugares', serves: 'Porções', time: 'Tempo', checklist: 'Lista de verificação' },
  ru: { summary: 'Кратко', takeaways: 'Главное', connects: 'Как это связано с вашими целями', matters: (n) => `Важность для ваших целей: ${n} из 5`, ingredients: 'Ингредиенты', method: 'Приготовление', places: 'Места', serves: 'Порции', time: 'Время', checklist: 'Чек-лист' },
};

export const labels = (lang: string | null | undefined): Labels => L[lang ?? 'en'] ?? L.en;
