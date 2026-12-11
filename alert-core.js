// AMIR Alert prototype — pure alert logic (no DOM, no storage).
// Every function returns new objects; inputs are never mutated.

const HOUR = 3600_000;

export const REGIONS = Object.freeze([
  { id: "bishkek", label: "г. Бишкек" },
  { id: "osh_city", label: "г. Ош" },
  { id: "chui", label: "Чуйская область" },
  { id: "issyk_kul", label: "Иссык-Кульская область" },
  { id: "naryn", label: "Нарынская область" },
  { id: "talas", label: "Таласская область" },
  { id: "jalal_abad", label: "Джалал-Абадская область" },
  { id: "osh", label: "Ошская область" },
  { id: "batken", label: "Баткенская область" },
]);

export const SITUATIONS = Object.freeze([
  { id: "lost_nature", label: "Заблудился в горах или на природе", danger: true },
  { id: "abduction", label: "Похищение или увезли силой", danger: true },
  { id: "medical", label: "Нужна срочная медпомощь", danger: true },
  { id: "left_home", label: "Ушёл из дома, не выходит на связь", danger: false },
]);

export const CONFIRMERS = Object.freeze([
  { id: "mvd", label: "МВД (102)" },
  { id: "mchs", label: "МЧС (112)" },
  { id: "partner", label: "Партнёрская поисковая группа" },
]);

export const LEVELS = Object.freeze({
  critical: { label: "Критическая тревога", ttlHours: 12 },
  notice: { label: "Розыск ребёнка", ttlHours: 72 },
});

const FOUND_VISIBLE_HOURS = 24;
const MAX_LAST_SEEN_DAYS = 30;
const FUTURE_TOLERANCE_MS = 5 * 60_000;

const clean = (value) => (typeof value === "string" ? value.trim() : "");
const findById = (list, id) => list.find((item) => item.id === id);
const toMs = (iso) => new Date(iso).getTime();

const textRule = (field, min, max, message) => (draft) => {
  const value = clean(draft[field]);
  return value.length < min || value.length > max ? { field, message } : null;
};

const RULES = [
  textRule("firstName", 1, 40, "Укажите только имя ребёнка (до 40 символов)."),
  (d) => {
    // Number("") and Number(null) are 0, so an empty age field would
    // otherwise pass as a newborn. Require a real number or numeric string.
    const raw = typeof d.age === "string" ? d.age.trim() : d.age;
    const age = raw === "" || raw === null || typeof raw === "boolean" ? NaN : Number(raw);
    return Number.isInteger(age) && age >= 0 && age <= 17
      ? null
      : { field: "age", message: "Система только для детей: возраст от 0 до 17 лет." };
  },
  (d) => (findById(REGIONS, d.region) ? null : { field: "region", message: "Выберите регион." }),
  (d) =>
    findById(SITUATIONS, d.situation) ? null : { field: "situation", message: "Выберите тип ситуации." },
  textRule("lastSeenPlace", 3, 160, "Опишите, где ребёнка видели в последний раз."),
  textRule("description", 10, 400, "Добавьте приметы: рост, одежда, что было с собой."),
  textRule("caseNumber", 1, 40, "Нужен номер обращения в 102 или 112: без него тревогу не выпускаем."),
  (d) =>
    findById(CONFIRMERS, d.confirmedBy)
      ? null
      : { field: "confirmedBy", message: "Укажите, кто подтвердил пропажу." },
];

const lastSeenRule = (draft, now) => {
  const ms = toMs(draft.lastSeenAt);
  if (Number.isNaN(ms)) return { field: "lastSeenAt", message: "Укажите дату и время." };
  if (ms > now + FUTURE_TOLERANCE_MS) return { field: "lastSeenAt", message: "Время не может быть в будущем." };
  if (now - ms > MAX_LAST_SEEN_DAYS * 24 * HOUR)
    return { field: "lastSeenAt", message: "Прошло больше 30 дней — это долгий розыск, не тревога." };
  return null;
};

export function validateDraft(draft, now) {
  const errors = [...RULES.map((rule) => rule(draft)), lastSeenRule(draft, now)].filter(Boolean);
  return { ok: errors.length === 0, errors };
}

export function classifyLevel(draft, now) {
  const situation = findById(SITUATIONS, draft.situation);
  const recent = now - toMs(draft.lastSeenAt) <= 24 * HOUR;
  return situation?.danger && recent ? "critical" : "notice";
}

export function buildAlert(draft, now) {
  const validation = validateDraft(draft, now);
  if (!validation.ok) return { ok: false, errors: validation.errors };
  const level = classifyLevel(draft, now);
  const alert = {
    firstName: clean(draft.firstName),
    age: Number(draft.age),
    region: draft.region,
    situation: draft.situation,
    lastSeenPlace: clean(draft.lastSeenPlace),
    lastSeenAt: new Date(toMs(draft.lastSeenAt)).toISOString(),
    description: clean(draft.description),
    caseNumber: clean(draft.caseNumber),
    confirmedBy: draft.confirmedBy,
    level,
    status: "active",
    demo: true,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + LEVELS[level].ttlHours * HOUR).toISOString(),
  };
  return { ok: true, alert };
}

export function alertState(alert, now) {
  if (alert.status === "found") return "found";
  return now >= toMs(alert.expiresAt) ? "expired" : "active";
}

export function markFound(alert, now) {
  return {
    ...alert,
    status: "found",
    description: null,
    lastSeenPlace: null,
    foundAt: new Date(now).toISOString(),
    purgeAt: new Date(now + FOUND_VISIBLE_HOURS * HOUR).toISOString(),
  };
}

export function isVisible(alert, now) {
  const state = alertState(alert, now);
  if (state === "active") return true;
  if (state === "found") return now < toMs(alert.purgeAt);
  return false;
}

export function matchesRegions(alert, regions) {
  return regions.length === 0 || regions.includes(alert.region);
}

export function timeLeftMs(alert, now) {
  return Math.max(0, toMs(alert.expiresAt) - now);
}

const labelOf = (list, id) => findById(list, id)?.label ?? "—";

const formatTime = (iso) =>
  new Date(iso).toLocaleString("ru-RU", {
    timeZone: "Asia/Bishkek",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

export function formatMessage(alert) {
  const header = alert.level === "critical" ? "AMIR Alert. КРИТИЧЕСКАЯ ТРЕВОГА" : "AMIR Alert. Розыск ребёнка";
  return [
    `${header} [ДЕМО]`,
    `${alert.firstName}, ${alert.age} лет · ${labelOf(REGIONS, alert.region)}`,
    `Ситуация: ${labelOf(SITUATIONS, alert.situation)}`,
    `Последний раз видели: ${alert.lastSeenPlace ?? "—"}, ${formatTime(alert.lastSeenAt)}`,
    `Приметы: ${alert.description ?? "—"}`,
    `Видели? Звоните 102 или 112, номер обращения ${alert.caseNumber}.`,
    `Подтвердил: ${labelOf(CONFIRMERS, alert.confirmedBy)}`,
  ].join("\n");
}

export const labels = Object.freeze({
  region: (id) => labelOf(REGIONS, id),
  situation: (id) => labelOf(SITUATIONS, id),
  confirmer: (id) => labelOf(CONFIRMERS, id),
  formatTime,
});
