// AMIR Alert — public site. Demo alerts live in memory only; nothing is sent anywhere.
import {
  REGIONS, SITUATIONS, CONFIRMERS, LEVELS,
  buildAlert, alertState, markFound, isVisible, formatMessage, timeLeftMs, labels,
} from "./alert-core.js";

const $ = (id) => document.getElementById(id);
const BISHKEK_OFFSET_HOURS = 6;
const REFRESH_MS = 30_000;

let alerts = []; // demo alerts, newest first

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([key, value]) => {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value);
  });
  children.filter(Boolean).forEach((child) => node.append(child));
  return node;
}

const fillSelect = (select, items, first) => {
  select.append(el("option", { value: "", text: first }));
  items.forEach((item) => select.append(el("option", { value: item.id, text: item.label })));
};

const formatLeft = (ms) => {
  const totalMin = Math.round(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `осталось ${h} ч ${m} мин` : `осталось ${m} мин`;
};

const bishkekNowForInput = (shiftMinutes = 0) =>
  new Date(Date.now() + BISHKEK_OFFSET_HOURS * 3600_000 - shiftMinutes * 60_000).toISOString().slice(0, 16);

function fact(term, value) {
  return [el("dt", { text: term }), el("dd", { text: value })];
}

function alertCard(alert, index) {
  const now = Date.now();
  const status = alertState(alert, now);
  const kind = status === "found" ? "found" : alert.level;
  const title = status === "found" ? "Найден" : LEVELS[alert.level].label;

  const facts = status === "found"
    ? fact("Статус", "Ребёнок найден. Приметы и место скрыты.")
    : [
        ...fact("Что случилось", labels.situation(alert.situation)),
        ...fact("Где видели", alert.lastSeenPlace),
        ...fact("Когда", labels.formatTime(alert.lastSeenAt)),
        ...fact("Приметы", alert.description),
        ...fact("Обращение", `${alert.caseNumber}, подтвердил ${labels.confirmer(alert.confirmedBy)}`),
      ];

  const buttons = status === "active"
    ? el("div", { class: "buttons" }, [
        el("button", { type: "button", text: "Отметить: найден", onclick: () => resolve(index) }),
        el("span", { class: "small muted", text: "Видели ребёнка? Звоните 102 или 112." }),
      ])
    : null;

  return el("article", { class: `alert ${kind}` }, [
    el("div", { class: "alert-head" }, [
      el("span", { class: `label ${kind}`, text: title }),
      el("span", { class: "label demo", text: "Демо" }),
      el("span", { class: "alert-name", text: `${alert.firstName}, ${alert.age} лет` }),
      el("span", { class: "muted", text: labels.region(alert.region) }),
      status === "active" ? el("span", { class: "left", text: formatLeft(timeLeftMs(alert, now)) }) : null,
    ]),
    el("dl", {}, facts),
    buttons,
  ]);
}

function renderFeed() {
  const now = Date.now();
  const visible = alerts.map((alert, index) => ({ alert, index })).filter(({ alert }) => isVisible(alert, now));
  const feed = $("feed");
  if (visible.length === 0) {
    feed.replaceChildren(el("div", { class: "empty", text: "Сейчас активных тревог нет." }));
    return;
  }
  feed.replaceChildren(...visible.map(({ alert, index }) => alertCard(alert, index)));
}

function resolve(index) {
  alerts = alerts.map((alert, i) => (i === index ? markFound(alert, Date.now()) : alert));
  renderFeed();
}

function readDraft() {
  const form = $("alert-form");
  const value = (name) => form.elements[name].value;
  const at = value("lastSeenAt");
  return {
    firstName: value("firstName"),
    age: value("age") === "" ? NaN : Number(value("age")),
    region: value("region"),
    situation: value("situation"),
    lastSeenPlace: value("lastSeenPlace"),
    lastSeenAt: at ? `${at}:00+06:00` : "",
    description: value("description"),
    caseNumber: value("caseNumber"),
    confirmedBy: value("confirmedBy"),
  };
}

function submitAlert(event) {
  event.preventDefault();
  const result = buildAlert(readDraft(), Date.now());
  if (!result.ok) {
    $("form-errors").replaceChildren(...result.errors.map((e) => el("div", { text: e.message })));
    $("preview").hidden = true;
    return;
  }
  $("form-errors").replaceChildren();
  alerts = [result.alert, ...alerts];
  $("preview-text").textContent = formatMessage(result.alert);
  $("preview").hidden = false;
  renderFeed();
  $("alerts").scrollIntoView();
}

const exampleFields = () => ({
  firstName: "Айжан",
  age: "9",
  region: "chui",
  situation: "lost_nature",
  lastSeenPlace: "Ущелье Ала-Арча, мост перед альплагерем",
  lastSeenAt: bishkekNowForInput(90),
  confirmedBy: "mchs",
  description: "Рост около 130 см, жёлтая куртка, розовый рюкзак, короткие тёмные волосы",
  caseNumber: "112-0457",
});

function fillExample() {
  const form = $("alert-form");
  Object.entries(exampleFields()).forEach(([name, value]) => { form.elements[name].value = value; });
}

function renderPhoneExample() {
  const fields = exampleFields();
  const draft = { ...fields, age: Number(fields.age), lastSeenAt: `${fields.lastSeenAt}:00+06:00` };
  const result = buildAlert(draft, Date.now());
  $("phone-text").textContent = result.ok ? formatMessage(result.alert) : "";
}

function boot() {
  fillSelect($("f-region"), REGIONS, "Выберите регион");
  fillSelect($("f-situation"), SITUATIONS, "Выберите");
  fillSelect($("f-confirmedBy"), CONFIRMERS, "Выберите");
  $("f-lastSeenAt").value = bishkekNowForInput();
  $("alert-form").addEventListener("submit", submitAlert);
  $("fill-example").addEventListener("click", fillExample);
  renderPhoneExample();
  if (location.hash === "#example") {
    fillExample();
    $("alert-form").requestSubmit();
  }
  renderFeed();
  setInterval(renderFeed, REFRESH_MS);
}

boot();
