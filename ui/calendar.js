"use strict";

const $ = (id) => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
function action(label, callback, className) {
  const button = el("button", label, className);
  button.type = "button";
  button.addEventListener("click", callback);
  return button;
}

const notePreview = $("order-note-preview");
let noteTarget, noteTimer;

function hideOrderNote() {
  clearTimeout(noteTimer);
  noteTarget?.removeAttribute("aria-describedby");
  noteTarget = null;
  notePreview.hidden = true;
}

function bindOrderPreview(target, order, { phase, label } = {}) {
  target.dataset.orderPreview = "";
  if (label && order.note?.trim()) {
    const dot = el("span", undefined, "order-note-dot");
    dot.setAttribute("aria-hidden", "true");
    label.prepend(dot);
  }

  function preview(x) {
    hideOrderNote();
    noteTarget = target;
    noteTimer = setTimeout(() => {
      if (!target.isConnected) return;
      const orderPanel = el("div", undefined, "hover-card order-hover");
      orderPanel.append(el("div", order.title, "hover-title"),
        el("div", "正式截稿日期：" + (zhDate(order.deadline) || "未填写"), "hover-detail"));
      if (order.note?.trim()) orderPanel.append(el("div", order.note, "hover-note"));
      notePreview.replaceChildren(orderPanel);
      let nodePanel;
      if (phase) {
        nodePanel = el("div", undefined, "hover-card phase-hover");
        nodePanel.append(el("div", phaseCountdown(phase), "hover-title"),
          el("div", phaseDates(phase), "hover-detail"));
        notePreview.append(nodePanel);
      }
      notePreview.hidden = false;
      placeHoverCards(target, x, orderPanel, nodePanel);
      target.setAttribute("aria-describedby", notePreview.id);
    }, 350);
  }
  function dismiss() {
    if (noteTarget === target) hideOrderNote();
  }
  const owner = (element) => element?.closest?.("[data-order-preview]");
  target.addEventListener("pointerover", (event) => {
    if (event.pointerType === "mouse" && owner(event.target) === target && owner(event.relatedTarget) !== target) {
      preview(event.clientX);
    }
  });
  target.addEventListener("pointerout", (event) => {
    if (owner(event.relatedTarget) !== target) dismiss();
  });
  target.addEventListener("focus", () => {
    if (!target.matches(":focus-visible")) return;
    const { left, width } = target.getBoundingClientRect();
    preview(left + width / 2);
  });
  target.addEventListener("blur", dismiss);
}

function placeHoverCards(target, x, orderPanel, nodePanel) {
  const gap = 6, margin = 8;
  const viewport = document.documentElement;
  const { top, bottom } = target.getBoundingClientRect();
  const orderHeight = orderPanel.offsetHeight, nodeHeight = nodePanel?.offsetHeight || 0;
  const total = orderHeight + (nodePanel ? gap + nodeHeight : 0);
  const bottomLimit = viewport.clientHeight - margin;
  let orderTop = top - gap - orderHeight;
  let nodeTop = bottom + gap;
  if (orderTop < margin || (nodePanel && nodeTop + nodeHeight > bottomLimit)) {
    orderTop = bottom + gap + total <= bottomLimit ? bottom + gap : Math.max(margin, Math.min(top - gap, bottomLimit) - total);
    nodeTop = orderTop + orderHeight + gap;
  }
  const place = (panel, y) => {
    const width = panel.offsetWidth;
    panel.style.left = Math.max(margin, Math.min(x - width / 2, viewport.clientWidth - width - margin)) + "px";
    panel.style.top = y + "px";
  };
  place(orderPanel, orderTop);
  if (nodePanel) place(nodePanel, nodeTop);
}

window.addEventListener("resize", hideOrderNote);
window.addEventListener("scroll", hideOrderNote, true);
document.addEventListener("pointerdown", hideOrderNote, true);
document.addEventListener("contextmenu", hideOrderNote, true);
document.addEventListener("keydown", (event) => { if (event.key === "Escape") hideOrderNote(); });

const iso = (date) => date.toISOString().slice(0, 10);
const dateAt = (value) => new Date(value + "T00:00:00Z");
const days = (value, count) => iso(new Date(dateAt(value).getTime() + count * 86400000));
const firstOfMonth = (value) => value.slice(0, 7) + "-01";
const monthAt = (value, step) => {
  const d = dateAt(firstOfMonth(value));
  d.setUTCMonth(d.getUTCMonth() + step);
  return iso(d);
};
const zhDate = (value) => value ? value.slice(0, 4) + "年" + Number(value.slice(5, 7)) + "月" + Number(value.slice(8, 10)) + "日" : "";
const zhMonth = (value) => value.slice(0, 4) + "年 " + Number(value.slice(5, 7)) + "月";
const palette = ["#cfe1f0", "#d1e8de", "#f1dbe0", "#f2e4cd", "#dfdaed", "#d8e9ef"];
const phaseDefaults = ["草稿", "线稿", "细化"];
const defaultPhaseColors = { 草稿: "#efcb62", 线稿: "#8bbf99", 细化: "#b2a3df", "@custom": "#a9cadd" };
const phaseKey = (name) => name.trim().normalize("NFKC").toLowerCase();
const expense = (value) => value == null || value === "" ? "—" : "¥" + Number(value).toFixed(2);
const validColor = (value) => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);
const byId = (id) => state.orders.find((order) => order.id === Number(id));
const spanOf = ({ start, end, deadline }) => start || end
  ? [start || end, end || (deadline >= start ? deadline : start)]
  : null;
const phaseEnd = (phase) => phase.end || phase.date;
const phaseOn = (phase, day) => phase.date <= day && day <= phaseEnd(phase);
const phaseDates = (phase) => phase.end ? zhDate(phase.date) + " 至 " + zhDate(phase.end) : zhDate(phase.date);
const dayDistance = (from, to) => Math.round((dateAt(to) - dateAt(from)) / 86400000);
const orderBarHeight = 22;
const phaseOverflowStep = 18;
let state, month, selected, currentOrder, draftColor, draftDateConfirmed, gesture, pickerInput, pickerMonth, noticeTimer;
let appearance, progress, themeQueue = Promise.resolve(), customTarget, trashView = false;
let phaseSettingsSignature = "";
let blockClick = 0;
let messageAction = null;
let updating = false;
let dockLayout = { mode: "full", edge: null, revision: -1 }, dockPreviousDay;
let orderClickTimer, startOrderId;
let rangeStart = null;
const unnamedTitle = "未命名订单";
const shownReminders = new Set();

async function rpc(action, payload) {
  const { error, value } = await window.pywebview.api.request(action, payload);
  if (error) throw new Error(error);
  return value;
}

function notify(text) {
  const box = $("notice");
  box.textContent = text;
  box.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { box.hidden = true; }, 2800);
}

let completionAudio;

async function playCompletionSound() {
  try {
    completionAudio ||= new AudioContext();
    const audio = completionAudio;
    await audio.resume();
    const time = audio.currentTime;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = "sine";
    tone.frequency.setValueAtTime(680, time);
    tone.frequency.exponentialRampToValueAtTime(1080, time + .09);
    volume.gain.setValueAtTime(.001, time);
    volume.gain.exponentialRampToValueAtTime(.15, time + .015);
    volume.gain.exponentialRampToValueAtTime(.001, time + .24);
    tone.connect(volume).connect(audio.destination);
    tone.onended = () => volume.disconnect();
    tone.start(time);
    tone.stop(time + .25);
  } catch {
    // Audio availability should not affect saving an order.
  }
}

function celebrateCompletion({ x, y, color }) {
  void playCompletionSound();
  if (state.settings.completion_fireworks === false || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const burst = el("div", undefined, "completion-burst");
  burst.setAttribute("aria-hidden", "true");
  burst.style.left = Math.max(38, Math.min(x, innerWidth - 38)) + "px";
  burst.style.top = Math.max(38, Math.min(y, innerHeight - 38)) + "px";
  document.body.append(burst);
  const colors = [color || "#829ce0", "#efb54d", "#dc779b", "#71b5a0"];
  const sparks = Array.from({ length: 12 }, (_, index) => {
    const angle = index * Math.PI / 6;
    const distance = index % 2 ? 23 : 34;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance;
    const spark = el("i");
    spark.style.backgroundColor = colors[index % colors.length];
    burst.append(spark);
    return spark.animate([
      { transform: "scale(.4)", opacity: .7 },
      { transform: `translate(${dx * .7}px, ${dy * .7}px)`, opacity: 1, offset: .36 },
      { transform: `translate(${dx}px, ${dy + 6}px) scale(.2)`, opacity: 0 },
    ], { duration: 520, easing: "ease-out" }).finished;
  });
  Promise.allSettled(sparks).then(() => burst.remove());
}

function completionOrigin(event, color) {
  const bounds = (event.submitter || event.currentTarget).getBoundingClientRect();
  return { x: event.clientX || bounds.left + bounds.width / 2,
    y: event.clientY || bounds.top + bounds.height / 2, color };
}

let rangeFrame, rangeColor, rangeTip, rangeX, rangeY;

function stopRangeMotion() {
  cancelAnimationFrame(rangeFrame);
  rangeFrame = 0;
  rangeTip = null;
}

function moveRangeTip(x, y) {
  const { bar, bounds, left, right, backwards, single } = rangeTip;
  // Keep the pointer on the bar while the free end moves in both axes.
  const width = single ? right - left : Math.max(22, backwards ? right - x : x - left);
  const from = single ? x - width / 2 : backwards ? right - width : left;
  const top = y - bounds.top - orderBarHeight / 2;
  bar.style.transform = `translate3d(${from - bounds.left}px,${top}px,0)`;
  bar.style.width = width + "px";
}

function drawRangePreview(day, x, y) {
  rangeColor ||= state.next_order_color || palette[0];
  const [start, end] = [rangeStart, day].sort();
  const backwards = day < rangeStart;
  rangeTip = null;
  for (const week of board.children) {
    const cells = [...week.querySelectorAll(".day")];
    const first = cells.find(cell => cell.dataset.day >= start);
    const last = cells.findLast(cell => cell.dataset.day <= end);
    let bar = week.querySelector(".range-draft");
    const active = Boolean(first && last && (backwards ? first : last).dataset.day === day);
    week.classList.toggle("range-active", active);
    if (!first || !last) {
      bar?.remove();
      continue;
    }
    const bounds = week.getBoundingClientRect();
    const left = first.getBoundingClientRect().left + 2;
    const right = last.getBoundingClientRect().right - 2;
    if (!bar) {
      bar = el("div", undefined, "bar range-draft");
      bar.setAttribute("aria-hidden", "true");
      bar.append(el("span", undefined, "handle"), el("span", unnamedTitle, "bar-label"),
        el("span", undefined, "handle"));
      bar.style.setProperty("--work-color", rangeColor);
      week.append(bar);
    }
    if (active) {
      rangeTip = { bar, day, bounds, left, right, backwards, single: day === rangeStart };
      moveRangeTip(x, y);
    } else {
      const top = (bounds.height - orderBarHeight) / 2;
      bar.style.transform = `translate3d(${left - bounds.left}px,${top}px,0)`;
      bar.style.width = (right - left) + "px";
    }
  }
}

function settleRange(id, origins) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const bar of board.querySelectorAll(`.bar[data-order="${id}"]`)) {
    const week = bar.closest(".week");
    const from = origins.get(week.querySelector(".day").dataset.day);
    const to = bar.getBoundingClientRect();
    if (!from || !to.width) continue;
    const dx = from.left - to.left, dy = from.top - to.top;
    bar.animate([
      { transform: `translate3d(${dx}px,${dy}px,0) scaleX(${from.width / to.width})`, transformOrigin: "left center" },
      { transform: "translate3d(0,0,0) scaleX(1)", transformOrigin: "left center" },
    ], { duration: 290, easing: "cubic-bezier(.2,1.38,.35,1)" });
  }
}

function markStartOrder() {
  for (const button of $("board").querySelectorAll("[data-order]")) {
    button.classList.toggle("start-order", Number(button.dataset.order) === startOrderId);
  }
  const order = startOrderId == null ? null : byId(startOrderId);
  stopRangeMotion();
  board.querySelectorAll(".range-draft").forEach(trail => trail.remove());
  board.querySelector(".range-active")?.classList.remove("range-active");
  board.classList.toggle("choosing-range", Boolean(rangeStart));
  if (!rangeStart) rangeColor = null;
  else if (hitDay(rangeX, rangeY)?.dataset.day === rangeStart) drawRangePreview(rangeStart, rangeX, rangeY);
  $("start-prompt").hidden = !order && !rangeStart;
  $("start-prompt").classList.toggle("range-hint", Boolean(rangeStart));
  if (rangeStart) $("start-prompt").textContent = "已选 " + zhDate(rangeStart) + " · 再双击日期建单 · Esc 取消";
  if (order) $("start-prompt").textContent = "「" + order.title + "」双击日历日期设为制作开始日 · Esc 取消";
}

function pickStartFor(order) {
  if (order.done) return;
  hideOrderNote();
  startOrderId = order.id;
  rangeStart = null;
  if ($("page-calendar").hidden) document.querySelector('[data-tab="calendar"]').click();
  markStartOrder();
}

function bindOrderClick(button, order, focusField = "title") {
  button.addEventListener("click", (event) => {
    if (performance.now() < blockClick || event.target.closest(".phase-chip")) return;
    clearTimeout(orderClickTimer);
    if (event.detail === 0 || order.done) {
      editOrder(order, {}, focusField);
    } else if (event.detail === 1) {
      orderClickTimer = setTimeout(() => {
        if (button.isConnected && !button.closest("[hidden]")) editOrder(order, {}, focusField);
      }, 500);
    }
  });
  button.addEventListener("dblclick", (event) => {
    if (performance.now() < blockClick || event.target.closest(".phase-chip")) return;
    clearTimeout(orderClickTimer);
    pickStartFor(order);
  });
}

async function refresh({ recalc = true } = {}) {
  state = await rpc("state");
  if (!appearance) {
    appearance = structuredClone(state.settings.appearance);
    applyAppearance();
    renderAppearance();
  }
  progress ||= { ...state.settings.progress };
  selected ||= state.today;
  month ||= firstOfMonth(selected);
  if (state.dock) window.applyCalendarDock(state.dock);
  if (recalc) {
    renderMonth();
    renderTables();
  }
  renderPhaseColors();
  $("pin").setAttribute("aria-pressed", String(state.settings.pin));
  const count = $("alert-count");
  count.textContent = String(state.reminders.length + state.warnings.length);
  count.hidden = count.textContent === "0";
  updateAlerts();
}

function phaseColor(name) {
  const key = phaseKey(name);
  const saved = state.phase_colors?.[key];
  const generic = state.phase_colors?.["@custom"];
  return validColor(saved) ? saved : defaultPhaseColors[key] ||
    (validColor(generic) ? generic : defaultPhaseColors["@custom"]);
}

function phaseCountdown(phase) {
  const remaining = dayDistance(state.today, phaseEnd(phase));
  const time = remaining > 0 ? remaining + "天" : remaining === 0 ? "今天" : "已过 " + -remaining + " 天";
  const status = phase.done ? " · 已完成 ✓" : "";
  return phase.name + " · " + time + status;
}

function weeksFor(value) {
  const start = firstOfMonth(value);
  const weekday = dateAt(start).getUTCDay();
  const first = days(start, -((weekday + 6) % 7));
  const edge = monthAt(start, 1);
  const weeks = [];
  for (let day = first; day < edge; day = days(day, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => days(day, index)));
  }
  return weeks;
}

function eventsOn(day) {
  const reminders = [], nodes = [], schedules = [];
  for (const order of state.orders) {
    if (order.deadline === day) reminders.push({ order, kind: "正式截稿", mark: "due", key: order.id + ":due" });
    const phaseOccurrences = new Map();
    let hasNode = false;
    for (const phase of order.phases) {
      const name = phaseKey(phase.name);
      const occurrence = (phaseOccurrences.get(name) || 0) + 1;
      phaseOccurrences.set(name, occurrence);
      if (!phaseOn(phase, day)) continue;
      hasNode = true;
      nodes.push({ order, kind: phase.name + (phase.done ? " · 已完成 ✓" : ""), mark: "phase", phase,
        key: JSON.stringify([order.id, name, occurrence]) });
    }
    const span = spanOf(order);
    if (!hasNode && span && span[0] <= day && day <= span[1]) {
      schedules.push({ order, kind: "制作排期", mark: "work", key: order.id + ":work" });
    }
  }
  const ranks = new Map((state.agenda_order?.[day] || []).map((key, index) => [key, index]));
  return [...reminders, ...nodes, ...schedules]
    .sort((a, b) => (ranks.get(a.key) ?? ranks.size) - (ranks.get(b.key) ?? ranks.size));
}

function stackRanges(entries) {
  const lanes = [];
  return entries.sort((a, b) => a.left - b.left || b.right - a.right).map((entry) => {
    let lane = lanes.findIndex((end) => end < entry.left);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = entry.right;
    return { ...entry, lane };
  });
}

function layoutWeek(week) {
  const clip = (from, to) => {
    const left = week.findIndex((day) => day >= from && day <= to);
    return left === -1 ? null : { left, right: week.findLastIndex((day) => day <= to) };
  };
  const entries = state.orders.flatMap((order) => {
    const span = spanOf(order);
    const work = span && clip(...span);
    const phases = [], detached = [];
    // Keep portions outside the production bar visible without changing the order's own dates.
    for (const phase of order.phases) {
      const from = phase.date, to = phaseEnd(phase);
      const within = span && clip(from < span[0] ? span[0] : from, to > span[1] ? span[1] : to);
      if (within) phases.push({ ...within, phase });
      const portions = span
        ? [[from, to < span[0] ? to : days(span[0], -1)], [from > span[1] ? from : days(span[1], 1), to]]
        : [[from, to]];
      for (const dates of portions) {
        const outside = clip(...dates);
        if (outside) detached.push({ order, ...outside, span: null, phases: [{ ...outside, phase, lane: 0 }] });
      }
    }
    if (work) detached.unshift({ order, ...work, span, phases: stackRanges(phases) });
    return detached;
  });
  return stackRanges(entries);
}

function drawOrderBar(week, { order, left, right, lane, span, phases }, deadlineRows) {
  const bar = el("button", undefined, "bar");
  bar.classList.toggle("order-done", order.done);
  bar.dataset.order = order.id;
  bindOrderClick(bar, order);
  if (!span) bar.classList.add("detached-node");
  bar.style.gridColumn = (left + 1) + " / " + (right + 2);
  bar.style.gridRow = String(lane + 2 + deadlineRows);
  bar.style.setProperty("--work-color", order.color);
  bar.setAttribute("aria-label", [order.title, span?.map(zhDate).join(" 至 "),
    order.deadline && "正式截稿 " + zhDate(order.deadline), order.done && "已完稿"].filter(Boolean).join(" · "));
  const start = el("span", undefined, "handle");
  const end = el("span", undefined, "handle");
  if (span?.[0] === week[left]) start.dataset.edge = "start"; else start.classList.add("inactive");
  if (span?.[1] === week[right]) end.dataset.edge = "end"; else end.classList.add("inactive");
  const label = el("span", order.title, "bar-label");
  bindOrderPreview(bar, order, { label });
  bar.append(start, label, end);
  const daysWide = right - left + 1;
  const firstPhase = phases.find((entry) => entry.lane === 0);
  if (firstPhase) {
    const chipEnd = (firstPhase.right - left + 1) * 100 / daysWide;
    const reserve = firstPhase.phase.done ? 52 : 38;
    label.style.maxWidth = "clamp(0px, calc(" + chipEnd + "% - " + reserve + "px), 100%)";
  }
  if (phases.some((entry) => entry.lane === 0 && entry.left === left)) start.classList.add("beside-phase");
  if (phases.some((entry) => entry.lane === 0 && entry.right === right)) end.classList.add("beside-phase");
  for (const { phase, left: phaseLeft, right: phaseRight, lane: phaseLane } of phases) {
    const mark = el("span", undefined, "phase-on-bar");
    mark.style.left = (phaseLeft - left) * 100 / daysWide + "%";
    mark.style.width = (phaseRight - phaseLeft + 1) * 100 / daysWide + "%";
    mark.style.top = (2 + phaseLane * phaseOverflowStep + (phaseLane ? 4 : 0)) + "px";
    const chip = el("span", undefined, "phase-chip");
    chip.classList.toggle("phase-done", Boolean(phase.done));
    chip.append(el("span", phase.name, "phase-chip-label"));
    if (phase.done) chip.append(el("span", "✓", "phase-check"));
    const color = phaseColor(phase.name);
    chip.dataset.phase = phase.name;
    chip.dataset.phaseIndex = order.phases.indexOf(phase);
    bindOrderPreview(chip, order, { phase });
    chip.style.setProperty("--phase-color", color);
    for (const [edge, index, date] of [["start", phaseLeft, phase.date], ["end", phaseRight, phaseEnd(phase)]]) {
      if (week[index] !== date) continue;
      const handle = el("span", undefined, "phase-handle");
      handle.dataset.phaseEdge = edge;
      handle.setAttribute("aria-hidden", "true");
      chip.append(handle);
    }
    mark.append(chip);
    bar.append(mark);
  }
  return bar;
}

function monthRows(page, activeDay) {
  const collection = document.createDocumentFragment();
  for (const week of weeksFor(page)) {
    const row = el("div", undefined, "week");
    const layout = layoutWeek(week);
    const deadlines = week.map((day) => state.orders.filter((order) => order.deadline === day));
    const standalone = deadlines.map((orders) => orders.filter((order) => !spanOf(order)));
    const deadlineRows = Math.max(...standalone.map((orders) => orders.length));
    if (deadlineRows) {
      row.classList.add("with-deadlines");
      row.style.setProperty("--deadline-rows", deadlineRows);
    }
    const rowHeights = [orderBarHeight, orderBarHeight];
    const bars = layout.map((entry) => {
      const height = entry.phases.reduce((pixels, phase) => Math.max(pixels, orderBarHeight + phase.lane * phaseOverflowStep),
        orderBarHeight);
      rowHeights[entry.lane] = Math.max(rowHeights[entry.lane] || orderBarHeight, height);
      return drawOrderBar(week, entry, deadlineRows);
    });
    row.style.setProperty("--work-rows", rowHeights.map((height) => height + "px").join(" "));
    week.forEach((day, index) => {
      const cell = el("button", undefined, "day");
      cell.dataset.day = day;
      cell.style.gridColumn = String(index + 1);
      cell.setAttribute("aria-label", zhDate(day));
      cell.setAttribute("aria-pressed", String(day === activeDay));
      if (day === state.today) cell.classList.add("current");
      if (firstOfMonth(day) !== page) cell.classList.add("outside");
      const marks = el("span", undefined, "marks");
      const scheduledDue = deadlines[index].filter((order) => spanOf(order));
      if (scheduledDue.length) {
        const due = el("span", "•", "due");
        const allDone = scheduledDue.every((order) => order.done);
        due.classList.toggle("order-done", allDone);
        due.title = allDone ? "正式截稿 · 已完稿" : "正式截稿";
        marks.append(due);
        cell.setAttribute("aria-label", zhDate(day) + "，" + due.title);
      }
      cell.append(el("span", String(Number(day.slice(8))), "day-label"), marks);
      row.append(cell);
      for (const [position, order] of standalone[index].entries()) {
        const chip = el("button", "截稿 · " + (order.client || order.title), "cutoff-chip");
        chip.classList.toggle("order-done", order.done);
        chip.dataset.order = order.id;
        bindOrderClick(chip, order, "start");
        chip.setAttribute("aria-label", [zhDate(day) + "正式截稿", order.title,
          order.done && "已完稿", "编辑订单"].filter(Boolean).join(" · "));
        bindOrderPreview(chip, order, { label: chip });
        chip.style.gridColumn = String(index + 1);
        chip.style.gridRow = String(position + 2);
        chip.addEventListener("contextmenu", (event) => {
          event.stopPropagation();
          openMenu(event, day, order);
        });
        row.append(chip);
      }
    });
    row.append(...bars);
    collection.append(row);
  }
  return collection;
}

function renderMonth() {
  hideOrderNote();
  $("month").textContent = zhMonth(month);
  board.replaceChildren(monthRows(month, selected));
  markStartOrder();
  renderAgenda();
}

function selectDay(value) {
  selected = value;
  for (const cell of $("board").querySelectorAll(".day")) {
    const active = String(cell.dataset.day === selected);
    if (cell.getAttribute("aria-pressed") !== active) cell.setAttribute("aria-pressed", active);
  }
  renderAgenda();
}

function renderAgenda() {
  $("agenda-date").textContent = zhDate(selected);
  $("weekday").textContent = new Intl.DateTimeFormat("zh-CN", { weekday: "long", timeZone: "UTC" }).format(dateAt(selected));
  const agenda = $("agenda-items");
  agenda.replaceChildren();
  const shownChecks = new Set();
  const day = selected;
  for (const { order, kind, phase, mark, key } of eventsOn(selected)) {
    const card = el("button", undefined, "agenda-item");
    card.classList.toggle("order-done", order.done);
    card.dataset.agendaKey = key;
    const node = phase ? { order, phase, index: order.phases.indexOf(phase) } : null;
    if (mark === "due") bindOrderClick(card, order);
    else bindAgendaClick(card, order, day, node);
    const detail = el("small", [kind, order.client, order.done && "已完稿"].filter(Boolean).join(" · "));
    if (phase) {
      const dot = el("i", undefined, "agenda-phase-dot");
      dot.style.background = phaseColor(phase.name);
      detail.prepend(dot);
      detail.append(el("span", "节点操作 ›", "agenda-phase-action"));
    }
    const label = el("b", order.title);
    bindOrderPreview(card, order, { phase, label });
    card.append(label, detail);
    card.addEventListener("contextmenu", (event) => {
      if (node) openPhaseMenu(event, node);
      else openMenu(event, selected, order);
    });
    if (mark !== "due" && order.daily_progress?.includes(day) && !shownChecks.has(order.id)) {
      shownChecks.add(order.id);
      card.classList.add("daily-marked");
      const check = el("span", "✓", "daily-check");
      check.setAttribute("role", "img");
      check.setAttribute("aria-label", "当天有推进");
      card.append(check);
    }
    agenda.append(card);
  }
  if (!agenda.children.length) agenda.append(el("p", "这天没有排单", "empty"));
  const active = state.orders.filter(({ done }) => !done);
  $("open-count").textContent = active.length;
  $("soon-count").textContent = active.filter((order) => order.deadline >= state.today && order.deadline <= days(state.today, 7)).length;
  $("overdue-count").textContent = active.filter((order) => order.deadline && order.deadline < state.today).length;
  renderProgress();
}

function bindAgendaClick(card, order, day, node) {
  card.setAttribute("aria-keyshortcuts", "Shift+Enter");
  card.addEventListener("click", (event) => {
    if (performance.now() < blockClick) return;
    clearTimeout(orderClickTimer);
    const open = () => {
      if (!card.isConnected || selected !== day) return;
      if (node) openPhaseMenu(event, node, card);
      else editOrder(order);
    };
    if (!event.detail) open();
    else if (event.detail === 1) orderClickTimer = setTimeout(open, 500);
  });
  card.addEventListener("dblclick", toggle);
  card.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !event.shiftKey) return;
    event.preventDefault();
    if (!event.repeat) toggle();
  });
  async function toggle() {
    if (performance.now() < blockClick) return;
    clearTimeout(orderClickTimer);
    closePopup("menu");
    if (updating || selected !== day) return;
    const done = order.daily_progress?.includes(day) || false;
    updating = true;
    try {
      await rpc("daily_progress", { id: order.id, day, done: !done });
      await refresh();
      notify(done ? "已取消当天推进" : "已记录当天推进");
    } catch (error) { notify(error.message); }
    finally { updating = false; }
  }
}

const agendaList = $("agenda-items");
let agendaDrag;

agendaList.addEventListener("selectstart", (event) => event.preventDefault());
agendaList.addEventListener("dragstart", (event) => event.preventDefault());
agendaList.addEventListener("pointerdown", (event) => {
  blockClick = 0;
  const card = event.target.closest(".agenda-item");
  if (!card || event.button !== 0 || updating || agendaDrag || agendaList.children.length < 2) return;
  agendaDrag = { card, id: event.pointerId, day: selected, x: event.clientX, y: event.clientY,
    original: [...agendaList.children] };
});

window.addEventListener("pointermove", (event) => {
  const drag = agendaDrag;
  if (!drag || event.pointerId !== drag.id) return;
  if (!drag.visual) {
    if (Math.abs(event.clientY - drag.y) < 6) return;
    clearTimeout(orderClickTimer);
    hideOrderNote();
    closePopup("menu");
    drag.visual = createDragVisual(drag.card);
    agendaList.setPointerCapture(drag.id);
  }
  drag.visual.x = event.clientX;
  drag.visual.y = event.clientY;
  drag.visual.frame ||= requestAnimationFrame(() => paintAgendaDrag(drag));
});

function paintAgendaDrag(drag) {
  const { visual, card } = drag;
  visual.frame = 0;
  const { bounds, x, y } = visual;
  placeDragVisual(visual, bounds.left + x - drag.x, bounds.top + y - drag.y, bounds.width);
  const scrollArea = dockLayout.mode === "agenda" ? $("dock-agenda") : document.scrollingElement;
  const viewport = dockLayout.mode === "agenda" ? scrollArea.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const nearTop = y < viewport.top + 34, nearBottom = y > viewport.bottom - 34;
  if (nearTop || nearBottom) {
    const before = scrollArea.scrollTop;
    scrollArea.scrollTop += nearTop ? -10 : 10;
    if (scrollArea.scrollTop !== before) visual.frame = requestAnimationFrame(() => paintAgendaDrag(drag));
  }
  const peers = [...agendaList.children].filter((item) => item !== card);
  const center = bounds.top + y - drag.y + bounds.height / 2 - agendaList.getBoundingClientRect().top;
  const next = peers.find((item) => center < item.offsetTop + item.offsetHeight / 2) || null;
  if (card.nextElementSibling === next) return;
  const positions = peers.map((item) => item.getBoundingClientRect().top);
  agendaList.insertBefore(card, next);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  peers.forEach((item, index) => {
    item.getAnimations().forEach((animation) => animation.cancel());
    const shift = positions[index] - item.getBoundingClientRect().top;
    if (shift) item.animate([{ transform: "translateY(" + shift + "px)" }, { transform: "none" }],
      { duration: 150, easing: "ease-out" });
  });
}

function finishAgendaDrag(canceled) {
  const drag = agendaDrag;
  agendaDrag = null;
  if (!drag?.visual) return;
  const { visual, day, original } = drag;
  blockClick = performance.now() + 160;
  cancelAnimationFrame(visual.frame);
  visual.preview.remove();
  visual.source.classList.remove("drag-source");
  if (agendaList.hasPointerCapture(drag.id)) agendaList.releasePointerCapture(drag.id);
  if (selected !== day) return;
  if (canceled) { agendaList.replaceChildren(...original); return; }
  const keys = [...agendaList.children].map((card) => card.dataset.agendaKey);
  if (keys.every((key, index) => key === original[index].dataset.agendaKey)) return;
  state.agenda_order ||= {};
  const previous = state.agenda_order[day];
  state.agenda_order[day] = keys;
  updating = true;
  rpc("agenda_order", { day, keys }).then(() => {
    if (selected === day) renderAgenda();
  }).catch((error) => {
    if (previous) state.agenda_order[day] = previous;
    else delete state.agenda_order[day];
    if (selected === day) agendaList.replaceChildren(...original);
    notify(error.message);
  }).finally(() => { updating = false; });
}

window.addEventListener("pointerup", (event) => {
  if (event.pointerId !== agendaDrag?.id) return;
  if (agendaDrag.visual) {
    const visual = agendaDrag.visual;
    cancelAnimationFrame(visual.frame);
    visual.x = event.clientX;
    visual.y = event.clientY;
    paintAgendaDrag(agendaDrag);
  }
  finishAgendaDrag(false);
});
for (const type of ["pointercancel", "lostpointercapture"]) {
  window.addEventListener(type, (event) => {
    if (event.pointerId === agendaDrag?.id) finishAgendaDrag(true);
  });
}

function progressCard(label, completed, total, description) {
  const percent = total ? Math.round(completed / total * 100) : 0;
  const card = el("div", undefined, "progress-card");
  const ring = el("div", undefined, "ring");
  ring.style.setProperty("--ratio", percent + "%");
  ring.setAttribute("aria-label", label + " " + percent + "%");
  ring.append(el("b", percent + "%"));
  const caption = el("div");
  caption.append(el("strong", label), el("small", description));
  card.append(ring, caption);
  return card;
}

function renderProgress() {
  const panel = $("progress-panel");
  panel.hidden = !progress.expanded;
  $("page-calendar").classList.toggle("has-progress", progress.expanded);
  $("progress-toggle").setAttribute("aria-expanded", String(progress.expanded));
  $("progress-toggle").textContent = progress.expanded ? "收起进度" : "展开进度";
  const content = $("progress-content");
  content.replaceChildren();
  $("progress-title").textContent = progress.tab === "income" ? "收入统计" : "工作进度";
  for (const button of panel.querySelectorAll("[data-progress-view]")) {
    if (button.dataset.progressView === progress.tab) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (!progress.expanded) return;
  if (progress.tab === "income") {
    const priced = state.orders.filter((order) => order.price != null);
    const total = priced.reduce((sum, order) => sum + Math.round(Number(order.price) * 100), 0);
    const received = priced.filter((order) => order.paid).reduce((sum, order) => sum + Math.round(Number(order.price) * 100), 0);
    content.append(progressCard("已收款占比", received, total, "按已填写单价"));
    for (const [label, amount] of [["已收款", received], ["未标记收款", total - received], ["总单价", total]]) {
      const line = el("div", undefined, "income-line");
      line.append(el("span", label), el("b", expense(amount / 100)));
      content.append(line);
    }
    return;
  }
  const daily = [], overall = [];
  for (const order of state.orders) {
    const phases = order.phases;
    const dayPhases = phases.filter((phase) => phaseOn(phase, selected));
    const span = spanOf(order);
    if (dayPhases.length) daily.push(...dayPhases.map((phase) => order.done || phase.done));
    else if (order.deadline === selected || span && span[0] <= selected && selected <= span[1]) daily.push(order.done);
    if (phases.length) overall.push(...phases.map((phase) => order.done || phase.done));
    else overall.push(order.done);
  }
  const todayLabel = selected === state.today ? "今日" : "所选日期";
  const selectedDone = daily.filter(Boolean).length;
  const overallDone = overall.filter(Boolean).length;
  content.append(progressCard(todayLabel, selectedDone, daily.length, selectedDone + " / " + daily.length + " 项已完成"),
                 progressCard("总览", overallDone, overall.length, overallDone + " / " + overall.length + " 项已完成"));
}

async function setProgress(changes) {
  const prior = progress;
  progress = { ...progress, ...changes };
  renderProgress();
  try { await rpc("progress", progress); }
  catch (error) { progress = prior; renderProgress(); notify(error.message); }
}

function renderTables() {
  const orders = [...state.orders].sort((a, b) => Number(a.done) - Number(b.done) || (a.deadline || "9999").localeCompare(b.deadline || "9999"));
  const orderRows = $("order-rows"), hourlyRows = $("hourly-rows");
  orderRows.replaceChildren();
  hourlyRows.replaceChildren();
  let income = 0, time = 0;
  for (const order of orders) {
    if (!trashView && (!order.done || $("include-done").checked)) {
      const row = orderRows.insertRow();
      row.classList.toggle("order-done", order.done);
      const title = el("button", order.title);
      bindOrderClick(title, order);
      bindOrderPreview(title, order, { label: title });
      row.insertCell().append(title);
      const span = spanOf(order);
      for (const value of [order.client, zhDate(order.deadline), span?.map(zhDate).join(" 至 "), expense(order.price), order.done ? "已完稿" : "待交付"]) {
        row.insertCell().textContent = value || "—";
      }
      row.addEventListener("contextmenu", (event) => openMenu(event, null, order));
    }
    if (order.price != null && order.hours > 0 && (order.done || !$("only-done").checked)) {
      const row = hourlyRows.insertRow();
      row.insertCell().append(action(order.title, () => editOrder(order)));
      const cost = Number(order.price), hours = Number(order.hours);
      for (const value of [order.client, expense(cost), hours.toFixed(2), expense(cost / hours)]) row.insertCell().textContent = value || "—";
      income += cost;
      time += hours;
    }
  }
  if (trashView) {
    for (const order of [...state.deleted].sort((a, b) => b.deleted_at.localeCompare(a.deleted_at))) {
      const row = orderRows.insertRow();
      for (const field of [order.title, order.client, zhDate(order.deadline), "—", expense(order.price)]) {
        row.insertCell().textContent = field || "—";
      }
      row.insertCell().append(action("恢复", () => deleteOrder(order, false), "small"));
    }
  }
  if (!orderRows.children.length) orderRows.insertRow().insertCell().textContent = trashView ? "没有已删除的订单" : "没有符合条件的订单";
  $("hourly-total").textContent = time ? "综合时薪 " + expense(income / time) + " / 小时，合计 " + time.toFixed(2) + " 小时" : "还没有可计算时薪的订单";
}

const monthWindow = $("month-window"), monthTrack = $("month-track");
let settlingTurn;

// Keep the live board in place for pointer capture. The neighbouring page is inert.
function previewMonth(drag, direction) {
  if (drag.direction === direction) return;
  drag.direction = direction;
  drag.page = monthAt(month, direction);
  if (!drag.preview) {
    drag.stride = board.getBoundingClientRect().width + 16;
    drag.preview = el("div", undefined, "month-grid month-preview");
    drag.preview.inert = true;
    monthWindow.classList.add("turning");
    monthTrack.append(drag.preview);
  }
  drag.preview.style.left = direction * drag.stride + "px";
  drag.preview.replaceChildren(monthRows(drag.page, drag.page));
  drag.ready = undefined;
  showTurnHint(drag, false);
}

function showTurnHint(drag, ready) {
  if (drag.ready === ready) return;
  drag.ready = ready;
  const hint = $("turn-hint");
  hint.hidden = false;
  hint.classList.toggle("ready", ready);
  hint.textContent = ready ? "松开翻到 " + zhMonth(drag.page) :
    (drag.direction < 0 ? "上月 · " : "下月 · ") + zhMonth(drag.page);
}

function dragMonth(drag, x, time) {
  const dx = x - drag.x;
  previewMonth(drag, dx < 0 ? 1 : -1);
  drag.offset = Math.max(-drag.stride, Math.min(drag.stride, dx));
  monthTrack.style.transform = "translate3d(" + drag.offset + "px,0,0)";
  showTurnHint(drag, Math.abs(drag.offset) >= Math.min(200, drag.stride * .25));
  // Only recent movement counts as a flick. Holding a short drag should spring back.
  drag.samples.push({ x, time });
  while (drag.samples.length > 1 && time - drag.samples[0].time > 110) drag.samples.shift();
}

function settleMonth(drag, commit) {
  if (!commit) $("turn-hint").hidden = true;
  else showTurnHint(drag, false);
  const end = commit ? -drag.direction * drag.stride : 0;
  const distance = Math.abs(end - drag.offset) / drag.stride;
  const finish = () => {
    settlingTurn = null;
    slide?.cancel();
    height?.cancel();
    monthTrack.style.transform = "";
    monthWindow.classList.remove("turning");
    $("turn-hint").hidden = true;
    drag.preview.remove();
    if (commit) {
      month = selected = drag.page;
      renderMonth();
    }
  };
  let slide, height;
  if (distance < .005 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    finish();
    return;
  }
  const timing = { duration: 140 + 165 * distance, easing: "cubic-bezier(.2,.78,.25,1)", fill: "forwards" };
  const shift = x => ({ transform: "translate3d(" + x + "px,0,0)" });
  slide = monthTrack.animate([shift(drag.offset), shift(end)], timing);
  if (commit) {
    height = monthWindow.animate([{ height: board.offsetHeight + "px" },
      { height: drag.preview.offsetHeight + "px" }], timing);
  }
  settlingTurn = finish;
  slide.onfinish = () => { if (settlingTurn === finish) finish(); };
}

function moveMonth(direction) {
  if (!state || gesture || updating) return;
  settlingTurn?.();
  hideOrderNote();
  const drag = { offset: 0 };
  previewMonth(drag, direction);
  settleMonth(drag, true);
}

function hitDay(x, y) {
  const bounds = board.getBoundingClientRect();
  if (x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) return null;
  const week = Array.from(board.children).find((row) => {
    const next = row.nextElementSibling;
    return !next || y < (row.getBoundingClientRect().bottom + next.getBoundingClientRect().top) / 2;
  });
  if (!week) return null;
  const cells = Array.from(week.querySelectorAll(".day"));
  return cells.find((cell, index) => {
    if (index === cells.length - 1) return true;
    const next = cells[index + 1].getBoundingClientRect();
    return x < (cell.getBoundingClientRect().right + next.left) / 2;
  }) || null;
}

const board = $("board");

function startMonthDrag(event) {
  if (event.button !== 0 || !state || updating || gesture) return;
  settlingTurn?.();
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY,
    samples: [{ x: event.clientX, time: event.timeStamp }], paging: true, moved: false };
}
$("month").addEventListener("pointerdown", startMonthDrag);
window.addEventListener("blur", () => {
  if (gesture?.paging || gesture?.creating) endDrag({ pointerId: gesture.id }, true);
});

function phaseAt(element) {
  const chip = element.closest(".phase-chip");
  if (!chip) return null;
  const order = byId(chip.closest(".bar").dataset.order);
  const index = Number(chip.dataset.phaseIndex);
  return order?.phases[index] ? { order, index, phase: order.phases[index], chip } : null;
}

function matchesPhaseShortcut(event) {
  if (event.button === 0 && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) return true;
  const { button, modifiers } = state.settings.phase_shortcut;
  return event.button === button && !event.metaKey &&
    ["ctrl", "alt", "shift"].every((key) => event[key + "Key"] === modifiers.includes(key));
}

board.addEventListener("pointerdown", (event) => {
  if (settlingTurn) return;
  blockClick = 0;
  if (!state || updating || gesture || event.target.closest(".cutoff-chip, .bar.order-done")) return;
  const node = phaseAt(event.target);
  if (node) {
    if (matchesPhaseShortcut(event)) {
      if (event.button !== 0) event.preventDefault();
      const edge = event.target.closest(".phase-handle")?.dataset.phaseEdge;
      const anchor = edge === "start" ? node.phase.date : edge === "end" ? phaseEnd(node.phase)
        : hitDay(event.clientX, event.clientY)?.dataset.day;
      if (anchor) gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, anchor,
        edge, node, moved: false };
    }
    return;
  }
  if (event.button !== 0) return;
  const bar = event.target.closest(".bar");
  if (!bar) {
    const cell = event.target.closest(".day");
    if (cell && startOrderId == null) {
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY,
        anchor: rangeStart || cell.dataset.day, creating: true, moved: false };
    }
    return;
  }
  if (bar.classList.contains("detached-node")) return;
  const order = byId(bar.dataset.order);
  const edge = event.target.closest(".handle")?.dataset.edge;
  const anchor = edge ? spanOf(order)[edge === "start" ? 0 : 1] : hitDay(event.clientX, event.clientY)?.dataset.day;
  if (!anchor) return;
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, anchor, bar,
    order, edge, moved: false };
});
board.addEventListener("dragstart", (event) => {
  if (event.target.closest(".bar")) event.preventDefault();
});
board.addEventListener("selectstart", (event) => event.preventDefault());
for (const type of ["mousedown", "auxclick"]) {
  board.addEventListener(type, (event) => {
    if (event.button === 1 && event.target.closest(".phase-chip")) event.preventDefault();
  });
}

function createDragVisual(source) {
  const preview = source.cloneNode(true);
  preview.classList.add("drag-preview");
  preview.inert = true;
  const bounds = source.getBoundingClientRect();
  source.classList.add("drag-source");
  document.body.append(preview);
  return { source, preview, bounds };
}

function placeDragVisual({ preview, bounds }, left, top, width) {
  preview.style.width = width + "px";
  preview.style.height = bounds.height + "px";
  preview.style.transform = "translate3d(" + left + "px," + top + "px,0)";
  preview.style.visibility = "visible";
}

window.addEventListener("pointermove", (event) => {
  if (!gesture || gesture.id !== event.pointerId) return;
  const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
  if (!gesture.moved && Math.hypot(dx, dy) < 6) return;
  if (!gesture.moved) {
    if (gesture.paging && Math.abs(dx) < Math.abs(dy) * 1.25) return;
    hideOrderNote();
    gesture.moved = true;
    board.setPointerCapture(event.pointerId);
    const source = gesture.node?.chip || gesture.bar;
    if (source) gesture.visual = createDragVisual(source);
  }
  if (gesture.paging) {
    dragMonth(gesture, event.clientX, event.timeStamp);
    return;
  }
  if (gesture.creating) {
    rangeStart = gesture.anchor;
    followRange(event.clientX, event.clientY);
    return;
  }
  if (!gesture.visual) return;
  const drag = gesture;
  drag.visual.x = event.clientX;
  drag.visual.y = event.clientY;
  drag.visual.frame ||= requestAnimationFrame(() => paintDrag(drag));
});

function trackPhasePointer(drag) {
  const { x, y } = drag.visual;
  const box = board.getBoundingClientRect();
  const side = y < box.top || y >= box.bottom || x < box.left - 16 || x > box.right + 16
    ? 0 : x <= box.left + 24 ? -1 : x >= box.right - 24 ? 1 : 0;
  if (side !== drag.side) {
    clearTimeout(drag.turnTimer);
    drag.side = side;
    drag.turned = false;
    if (side) drag.turnTimer = setTimeout(() => {
      if (gesture !== drag) return;
      drag.originMonth ||= month;
      month = monthAt(month, side);
      drag.turned = true;
      renderMonth();
      drag.visual.frame ||= requestAnimationFrame(() => paintDrag(drag));
    }, 650);
  }
  if (!drag.tip) {
    drag.tip = el("div", "", "phase-pointer");
    drag.tip.style.setProperty("--phase-color", drag.node.chip.style.getPropertyValue("--phase-color"));
    document.body.append(drag.tip);
  }
  const cell = hitDay(x, y);
  if (drag.focusDay !== cell) {
    drag.focusDay?.classList.remove("phase-focus");
    cell?.classList.add("phase-focus");
    drag.focusDay = cell;
  }
  let label = "移回日期格";
  if (cell) {
    const { date, end } = phaseDragDates(drag, cell.dataset.day);
    const short = value => value.slice(5).replace("-", "/");
    label = end < date ? "结束日早于开始日" :
      short(date) + " – " + short(end) + " · " + (dayDistance(date, end) + 1) + " 天";
  }
  const hint = !side ? "" : drag.turned ? "已翻月 · 移入日期格" :
    side < 0 ? "停留翻到上月" : "停留翻到下月";
  const text = drag.node.phase.name + "  " + label + (hint ? "  ·  " + hint : "");
  if (drag.tip.textContent !== text) drag.tip.textContent = text;
  drag.tip.classList.toggle("turning", Boolean(side && !drag.turned));
  const left = Math.max(4, Math.min(x + 12, innerWidth - drag.tip.offsetWidth - 6));
  drag.tip.style.transform = "translate3d(" + left + "px," + (y < 52 ? y + 18 : y - 45) + "px,0)";
  return cell;
}

function paintDrag(drag) {
  const { bounds, x, y } = drag.visual;
  drag.visual.frame = 0;
  if (drag.node) {
    const scroll = document.scrollingElement;
    const before = scroll.scrollTop;
    if (y < 32 || y > innerHeight - 32) scroll.scrollTop += y < 32 ? -9 : 9;
    if (scroll.scrollTop !== before) drag.visual.frame = requestAnimationFrame(() => paintDrag(drag));
    const cell = trackPhasePointer(drag);
    if (drag.edge) {
      paintPhaseResize(drag, cell);
      return;
    }
  }
  const dx = x - drag.x, dy = y - drag.y;
  const left = drag.edge === "end" ? Math.min(bounds.left, bounds.right + dx - 10) : bounds.left + dx;
  const right = drag.edge === "start" ? Math.max(bounds.right, left + 10) : bounds.right + dx;
  placeDragVisual(drag.visual, left, bounds.top + dy, right - left);

  const cell = hitDay(x, y);
  if (drag.target === cell) return;
  drag.target = cell;
  for (const highlighted of board.querySelectorAll(".drop-target")) highlighted.classList.remove("drop-target");
  if (!cell) return;
  const target = cell.dataset.day;
  let range;
  if (drag.node) {
    const { date, end } = phaseDragDates(drag, target);
    range = [date, end];
  } else {
    range = spanOf({ ...drag.order, ...orderDragDates(drag, target) });
  }
  if (!range) return;
  for (const day of board.querySelectorAll(".day")) {
    if (range[0] <= day.dataset.day && day.dataset.day <= range[1]) day.classList.add("drop-target");
  }
}

function phasePreviewTop(week, drag, first, last) {
  const { order, index } = drag.node;
  const bars = [...week.querySelectorAll('.bar[data-order="' + order.id + '"]')];
  // A node may occupy a secondary lane, or be detached from the work period.
  const chip = bars.map(bar => bar.querySelector('.phase-chip[data-phase-index="' + index + '"]')).find(Boolean);
  if (chip) return chip.getBoundingClientRect().top;
  const bar = bars.find(item => !item.classList.contains("detached-node"));
  if (bar) return bar.getBoundingClientRect().top + bar.clientTop + 2;
  // Outside the work period, use a free lane instead of covering another order.
  const rows = getComputedStyle(week).gridTemplateRows.split(" ").map(parseFloat);
  const start = 1 + Number(week.style.getPropertyValue("--deadline-rows"));
  const occupied = new Set([...week.querySelectorAll(".bar")]
    .filter(item => Number(item.style.gridColumnStart) <= Number(last.style.gridColumn) &&
      Number(item.style.gridColumnEnd) > Number(first.style.gridColumn))
    .map(item => Number(item.style.gridRowStart) - 1));
  let lane = start;
  while (lane < rows.length - 1 && occupied.has(lane)) lane++;
  const gap = parseFloat(getComputedStyle(week).rowGap);
  const top = rows.slice(0, lane).reduce((sum, height) => sum + height + gap, 0);
  return week.getBoundingClientRect().top + Math.min(top + 3, week.clientHeight - drag.visual.bounds.height);
}

function stretchPhaseEdge(drag) {
  const segment = drag.liveSegment;
  if (!segment) return;
  const { preview, left, right, top } = segment;
  const { bounds, x } = drag.visual;
  const start = drag.edge === "start";
  const grip = bounds[start ? "left" : "right"] - drag.x;
  const from = start ? Math.min(x + grip, right - 22) : left;
  const to = start ? right : Math.max(x + grip, left + 22);
  placeDragVisual({ preview, bounds }, from, top, to - from);
  segment.width = to - from;
}

function settlePhaseEdge(drag) {
  if (!drag.liveSegment || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const { order, index } = drag.node;
  const handle = board.querySelector('.bar[data-order="' + order.id + '"] .phase-chip[data-phase-index="' +
    index + '"] [data-phase-edge="' + drag.edge + '"]');
  const chip = handle?.closest(".phase-chip");
  if (!chip) return;
  const width = chip.getBoundingClientRect().width;
  if (!width) return;
  const origin = drag.edge === "start" ? "right center" : "left center";
  const initial = Math.max(.3, Math.min(1.7, drag.liveSegment.width / width));
  chip.animate([{ transform: "scaleX(" + initial + ")", transformOrigin: origin },
    { transform: "scaleX(1)", transformOrigin: origin }],
    { duration: 270, easing: "cubic-bezier(.2, 1.55, .38, 1)" });
}

function paintPhaseResize(drag, cell) {
  const visual = drag.visual;
  if (drag.target === cell && drag.scrollY === window.scrollY) return stretchPhaseEdge(drag);
  drag.liveSegment = null;
  drag.target = cell;
  drag.scrollY = window.scrollY;
  visual.parts ||= [visual.preview];
  const range = cell && phaseDragDates(drag, cell.dataset.day);
  let count = 0;
  for (const week of board.children) {
    const cells = [...week.querySelectorAll(".day")].filter((day) => {
      const active = Boolean(range && range.date <= day.dataset.day && day.dataset.day <= range.end);
      day.classList.toggle("drop-target", active);
      return active;
    });
    if (!cells.length) continue;
    if (!visual.parts[count]) {
      const part = visual.preview.cloneNode(true);
      document.body.append(part);
      visual.parts.push(part);
    }
    const preview = visual.parts[count++];
    const first = cells[0], last = cells.at(-1);
    const left = first.getBoundingClientRect(), right = last.getBoundingClientRect();
    for (const handle of preview.querySelectorAll(".phase-handle")) {
      const start = handle.dataset.phaseEdge === "start";
      handle.style.display = (start ? first.dataset.day === range.date : last.dataset.day === range.end) ? "" : "none";
    }
    preview.classList.add("phase-segment");
    const top = phasePreviewTop(week, drag, first, last);
    if (cells.includes(cell)) {
      drag.liveSegment = { preview, left: left.left + 3, right: right.right - 3, top };
      stretchPhaseEdge(drag);
    } else {
      placeDragVisual({ preview, bounds: visual.bounds }, left.left + 3, top, right.right - left.left - 6);
    }
  }
  for (const part of visual.parts.slice(count)) part.style.visibility = "hidden";
}

function phaseDragDates(drag, target) {
  const { phase } = drag.node;
  const delta = dayDistance(drag.anchor, target);
  return {
    date: drag.edge === "end" ? phase.date : days(phase.date, delta),
    end: drag.edge === "start" ? phaseEnd(phase) : days(phaseEnd(phase), delta),
  };
}

function orderDragDates(drag, target) {
  const delta = dayDistance(drag.anchor, target);
  const [from, to] = spanOf(drag.order);
  return {
    start: drag.edge === "end" ? drag.order.start : days(from, delta),
    end: drag.edge === "start" ? drag.order.end : days(to, delta),
  };
}

function clearDrag(drag) {
  drag.tip?.remove();
  drag.focusDay?.classList.remove("phase-focus");
  if (drag.originMonth && !drag.committed) {
    month = drag.originMonth;
    renderMonth();
  }
  for (const highlighted of board.querySelectorAll(".drop-target")) highlighted.classList.remove("drop-target");
  for (const part of drag.visual?.parts || []) part.remove();
  drag.visual?.preview.remove();
  drag.visual?.source.classList.remove("drag-source");
}

function endDrag(event, canceled) {
  if (!gesture || gesture.id !== event.pointerId) return;
  const drag = gesture;
  gesture = null;
  if (!drag.moved) return;
  clearTimeout(drag.turnTimer);
  blockClick = performance.now() + 160;
  if (drag.visual?.frame) cancelAnimationFrame(drag.visual.frame);
  if (board.hasPointerCapture(drag.id)) board.releasePointerCapture(drag.id);
  if (drag.creating) {
    const day = !canceled && hitDay(event.clientX, event.clientY)?.dataset.day;
    if (day) saveRange(day, event);
    else {
      rangeStart = null;
      markStartOrder();
    }
    return;
  }
  if (drag.paging) {
    if (canceled) { settleMonth(drag, false); return; }
    dragMonth(drag, event.clientX, event.timeStamp);
    const first = drag.samples[0];
    const speed = (event.clientX - first.x) / Math.max(1, event.timeStamp - first.time);
    const flick = Math.abs(drag.offset) >= 42 && speed * -drag.direction > .65;
    settleMonth(drag, drag.ready || flick);
    return;
  }
  if (canceled) { clearDrag(drag); return; }
  const finish = () => { clearDrag(drag); updating = false; };
  if (drag.node) {
    const target = hitDay(event.clientX, event.clientY)?.dataset.day;
    if (target && target !== drag.anchor) {
      const { date, end } = phaseDragDates(drag, target);
      if (end < date) { clearDrag(drag); notify("节点结束日不能早于开始日。"); return; }
      updating = true;
      updatePhase(drag.node, { date, end }, { select: target, feedback: drag.edge ? "节点区间已更新" : "节点已移动" })
        .then(saved => { drag.committed = saved; if (saved) settlePhaseEdge(drag); })
        .finally(finish);
    } else {
      clearDrag(drag);
      if (target === drag.anchor) settlePhaseEdge(drag);
    }
    return;
  }
  const target = hitDay(event.clientX, event.clientY)?.dataset.day;
  if (!target || target === drag.anchor) { clearDrag(drag); return; }
  const { start, end } = orderDragDates(drag, target);
  if (start && end && start > end) { clearDrag(drag); notify("制作结束不能早于开始。"); return; }
  updating = true;
  rpc("schedule", { id: drag.order.id, previous: [drag.order.start, drag.order.end], start, end })
    .then(() => refresh()).then(() => notify("制作区间已更新"))
    .catch((error) => notify(error.message)).finally(finish);
}
window.addEventListener("pointerup", (event) => endDrag(event, false));
window.addEventListener("pointercancel", (event) => endDrag(event, true));
board.addEventListener("lostpointercapture", (event) => endDrag(event, true));
board.addEventListener("click", (event) => {
  if (performance.now() < blockClick) return;
  const node = phaseAt(event.target);
  if (node) {
    selectDay(node.phase.date);
    openPhaseMenu(event, node);
    return;
  }
  const cell = event.target.closest(".day");
  if (cell) selectDay(cell.dataset.day);
});
board.addEventListener("pointermove", ({ clientX, clientY }) => {
  if (rangeStart && !gesture && !updating && !settlingTurn) followRange(clientX, clientY);
});

function followRange(clientX, clientY) {
  rangeX = clientX;
  rangeY = clientY;
  rangeFrame ||= requestAnimationFrame(() => {
    rangeFrame = 0;
    const cell = hitDay(rangeX, rangeY);
    if (!cell || !rangeStart || settlingTurn) return;
    const day = cell.dataset.day;
    if (rangeTip?.day === day) {
      const bounds = cell.parentElement.getBoundingClientRect();
      if (bounds.left === rangeTip.bounds.left && bounds.top === rangeTip.bounds.top && bounds.width === rangeTip.bounds.width) {
        moveRangeTip(rangeX, rangeY);
        return;
      }
    }
    drawRangePreview(day, rangeX, rangeY);
  });
}

async function saveRange(day, event) {
  updating = true;
  stopRangeMotion();
  try {
    const [start, end] = [rangeStart, day].sort();
    drawRangePreview(day, event.clientX, event.clientY);
    const origins = new Map();
    for (const bar of board.querySelectorAll(".range-draft")) {
      const firstDay = bar.closest(".week").querySelector(".day").dataset.day;
      origins.set(firstDay, bar.getBoundingClientRect());
    }
    const saved = await rpc("save", { title: unnamedTitle, start, end, color: rangeColor });
    rangeStart = null;
    selected = day;
    await refresh();
    settleRange(saved.id, origins);
    notify("已建单 · 点击色条补填名称 · Ctrl+Z 撤销");
  } catch (error) {
    rangeStart = null;
    markStartOrder();
    notify(error.message);
  } finally { updating = false; }
}

board.addEventListener("dblclick", async (event) => {
  const cell = event.target.closest(".day");
  if (!cell || updating || settlingTurn || performance.now() < blockClick) return;
  const day = cell.dataset.day;
  if (startOrderId == null && !rangeStart) {
    rangeStart = day;
    rangeX = event.clientX;
    rangeY = event.clientY;
    markStartOrder();
    return;
  }
  if (rangeStart) return saveRange(day, event);
  updating = true;
  try {
    await rpc("set_start", { id: startOrderId, start: day });
    startOrderId = null;
    markStartOrder();
    await refresh();
    notify("制作开始日已设置为" + zhDate(day) + " · Ctrl+Z 撤销");
  } catch (error) { notify(error.message); }
  finally { updating = false; }
});
board.addEventListener("contextmenu", (event) => {
  const node = phaseAt(event.target);
  if (node) { openPhaseMenu(event, node); return; }
  const bar = event.target.closest(".bar");
  const cell = hitDay(event.clientX, event.clientY);
  if (cell) openMenu(event, cell.dataset.day, bar ? byId(bar.dataset.order) : null);
});

function placePopup(popup, owner, x, y) {
  (owner || document.body).append(popup);
  popup.hidden = false;
  const bounds = owner?.getBoundingClientRect();
  const left = bounds?.left ?? 0, top = bounds?.top ?? 0;
  const right = bounds?.right ?? window.innerWidth, bottom = bounds?.bottom ?? window.innerHeight;
  popup.style.left = Math.max(left + 6, Math.min(x, right - popup.offsetWidth - 6)) + "px";
  popup.style.top = Math.max(top + 6, Math.min(y, bottom - popup.offsetHeight - 6)) + "px";
}

function closePopup(name) { $(name).hidden = true; }

function orderDoneItem(order) {
  return action(order.done ? "订单标为未完成" : "订单标为已完成", async (event) => {
    if (updating) return;
    const origin = completionOrigin(event, order.color);
    closePopup("menu");
    updating = true;
    try {
      await rpc("order_done", { id: order.id, done: !order.done, expected_revision: order.revision });
      if (startOrderId === order.id) startOrderId = null;
      await refresh();
      notify((order.done ? "订单已恢复待交付" : "订单已完成") + " · Ctrl+Z 撤销");
      if (!order.done) celebrateCompletion(origin);
    } catch (error) { notify(error.message); }
    finally { updating = false; }
  });
}

function openPhaseMenu(event, target, anchor = event.currentTarget) {
  event.preventDefault();
  clearTimeout(orderClickTimer);
  const { order, phase } = target;
  const menu = $("menu");
  const item = (label, callback, style) => action(label, () => {
    closePopup("menu");
    callback();
  }, style);
  menu.replaceChildren(el("p", order.title + " · " + phase.name + " · " + phaseDates(phase), "menu-title"),
    item(phase.done ? "节点标为未完成" : "节点标为已完成", () => updatePhase(target, { done: !phase.done }, {
      feedback: phase.done ? "已标为未完成" : "节点已完成",
    })),
    orderDoneItem(order),
    item("编辑节点…", () => openCustomPhase(order, phase.date, target)),
    item("删除节点…", () => showMessage("删除节点", [
      [order.title + " · " + phase.name + " · " + zhDate(phase.date)]
    ], () => updatePhase(target, {}, { remove: true, feedback: "节点已删除" }), "删除节点"), "delete-action"),
    el("p", "拖两端调整区间，拖中间移动", "menu-title")
  );
  const { left, bottom } = anchor.getBoundingClientRect();
  placePopup(menu, null, event.clientX || left, event.clientY || bottom);
}

async function updatePhase({ order, index, phase }, changes, options = {}) {
  const { select, feedback, dialog = false, remove = false } = options;
  try {
    const expected = { name: phase.name, date: phase.date, end: phase.end || "",
      done: Boolean(phase.done) };
    const saved = await rpc("phase_update", { id: order.id, index, expected, changes, remove });
    if (dialog) $("custom-phase").close();
    if (select) {
      selected = typeof select === "string" ? select : saved.date;
      if (!weeksFor(month).some((week) => week.includes(selected))) month = firstOfMonth(selected);
    }
    await refresh();
    notify(feedback || "节点已保存");
    return true;
  } catch (error) {
    if (dialog) phaseFormError(error.message);
    else notify(error.message);
  }
}

function openMenu(event, day, order) {
  event.preventDefault();
  clearTimeout(orderClickTimer);
  const menu = $("menu");
  menu.replaceChildren();
  const option = (label, callback, style, color) => {
    const item = action(label, () => {
      closePopup("menu");
      callback();
    }, style);
    if (color) {
      const dot = el("i", undefined, "menu-node-dot");
      dot.style.background = color;
      dot.setAttribute("aria-hidden", "true");
      item.prepend(dot);
    }
    menu.append(item);
  };
  if (order) {
    menu.append(orderDoneItem(order));
    option("编辑订单", () => editOrder(order));
    if (!order.done) option("选择制作开始日", () => pickStartFor(order));
    if (day) {
      menu.append(el("p", zhDate(day) + "的制作节点", "menu-title"));
      for (const name of [...phaseDefaults, ...state.recent_phases]) {
        option("设为" + name, () => savePhase(order, day, name), undefined, phaseColor(name));
      }
      option("设置自定义节点…", () => openCustomPhase(order, day), undefined, phaseColor("@custom"));
    }
    option("设置订单颜色…", () => colorPopup(order, event.clientX, event.clientY));
    if (order.link) option("打开订单链接", () => rpc("open_order", { id: order.id }).catch((error) => notify(error.message)));
    option("删除订单…", () => {
      showMessage("删除订单", [[order.title + " 将移到「订单 → 已删除」，可随时恢复。"]],
                  () => deleteOrder(order, true), "删除订单");
    }, "delete-action");
  }
  if (day) {
    option("新建订单 · 截稿为这天", () => editOrder(null, { deadline: day }));
    option("新建订单 · 从这天开始制作", () => editOrder(null, { start: day }));
  } else if (!order) option("新建订单", () => editOrder());
  placePopup(menu, null, event.clientX, event.clientY);
}

async function deleteOrder(order, enabled) {
  try {
    await rpc("deleted", { id: order.id, enabled });
    await refresh();
    notify(enabled ? "已移到「已删除」" : "订单已恢复");
  } catch (error) { notify(error.message); }
}

async function savePhase(order, day, name, dialog = false, end) {
  try {
    await rpc("phase", { id: order.id, date: day, name, end });
    if (dialog) $("custom-phase").close();
    selected = day;
    await refresh();
    notify("已设置 " + name + " · " + zhDate(day));
  } catch (error) {
    if (dialog) phaseFormError(error.message);
    else notify(error.message);
  }
}

function phaseFormError(message) {
  $("custom-phase-error").hidden = false;
  $("custom-phase-error").textContent = message;
}

function openCustomPhase(order, day, existing = null) {
  expandDockForEditor();
  customTarget = { order, existing };
  $("custom-phase-title").textContent = existing ? "编辑节点" : "自定义节点";
  $("custom-phase-submit").textContent = existing ? "保存节点" : "设置节点";
  $("custom-phase-context").textContent = order.title;
  $("custom-phase-name").value = existing?.phase.name || "";
  $("custom-phase-date").value = zhDate(day);
  $("custom-phase-end").value = zhDate(existing?.phase.end);
  $("custom-phase-error").hidden = true;
  $("custom-phase").showModal();
  $("custom-phase-name").focus();
}

function colorPopup(order, x, y) {
  const owner = order ? null : $("editor");
  const popup = $("menu");
  popup.replaceChildren(el("p", "订单颜色", "menu-title"));
  const options = el("div", undefined, "color-choice");
  const choose = (color) => {
    closePopup("menu");
    if (order) rpc("color", { id: order.id, color }).then(() => refresh()).catch((error) => notify(error.message));
    else {
      draftColor = color;
      updateSwatch();
    }
  };
  palette.forEach((color, index) => {
    const choice = action("", () => choose(color));
    choice.setAttribute("aria-label", ["雾蓝", "浅苔绿", "烟粉", "麦芽", "灰紫", "浅青"][index]);
    choice.style.setProperty("--swatch", color);
    options.append(choice);
  });
  const custom = el("input");
  custom.type = "color";
  custom.value = order?.color || draftColor || currentOrder?.color || palette[0];
  custom.addEventListener("change", () => choose(custom.value));
  const label = el("label", "自选颜色", "color-label");
  label.append(custom);
  popup.append(options, label, el("p", !order && !currentOrder ? "新建订单保存时自动分配颜色" : "色条随日夜主题调整明暗", "menu-title"));
  placePopup(popup, owner, x, y);
}

function updateSwatch() {
  $("editor-colors").querySelector(".swatch")
    .style.setProperty("--swatch", draftColor || currentOrder?.color || "var(--line)");
}

function dateEntry(input) {
  const raw = input.value.trim().normalize("NFKC");
  const parts = raw.match(/^(\d{4})(?:年|[-/.])(\d{1,2})(?:月|[-/.])(\d{1,2})日?$/u);
  if (!parts) return null;
  const value = [parts[1], parts[2].padStart(2, "0"), parts[3].padStart(2, "0")].join("-");
  const candidate = dateAt(value);
  return Number.isFinite(candidate.valueOf()) && iso(candidate) === value ? value : null;
}

function openPicker(input) {
  if (pickerInput === input && !$("date-picker").hidden) { closePopup("date-picker"); return; }
  pickerInput = input;
  pickerMonth = firstOfMonth(dateEntry(input) || selected || state.today);
  drawPicker();
}

function drawPicker() {
  const owner = pickerInput.closest("dialog");
  const popup = $("date-picker");
  const nav = el("div", undefined, "picker-head");
  const previous = action("‹", () => { pickerMonth = monthAt(pickerMonth, -1); drawPicker(); }, "small");
  previous.setAttribute("aria-label", "日期选择器上个月");
  const next = action("›", () => { pickerMonth = monthAt(pickerMonth, 1); drawPicker(); }, "small");
  next.setAttribute("aria-label", "日期选择器下个月");
  nav.append(previous, el("strong", zhMonth(pickerMonth)), next);
  const grid = el("div", undefined, "picker-grid");
  for (const week of "一二三四五六日") grid.append(el("span", week));
  const chosen = dateEntry(pickerInput);
  const pick = (value) => {
    pickerInput.value = zhDate(value);
    pickerInput.focus();
    closePopup("date-picker");
  };
  for (const week of weeksFor(pickerMonth)) {
    for (const value of week) {
      const day = action(String(Number(value.slice(8))), () => pick(value));
      day.setAttribute("aria-label", "选 " + zhDate(value));
      if (value === chosen) day.classList.add("selected");
      if (firstOfMonth(value) !== pickerMonth) day.classList.add("outside");
      grid.append(day);
    }
  }
  const footer = el("div", undefined, "picker-footer");
  footer.append(action("今天", () => pick(state.today), "small"), action("清空", () => pick(""), "small"));
  popup.replaceChildren(nav, grid, footer);
  const target = pickerInput.getBoundingClientRect();
  placePopup(popup, owner, target.left, target.bottom + 4);
  if (popup.getBoundingClientRect().top < target.bottom && target.top - popup.offsetHeight > owner.getBoundingClientRect().top) {
    placePopup(popup, owner, target.left, target.top - popup.offsetHeight - 4);
  }
}

function addPhase(phase, fixed = false) {
  const row = el("div", undefined, "phase-row");
  const name = el("input");
  name.placeholder = "节点名称";
  name.value = phase.name || "";
  name.setAttribute("aria-label", "节点名称");
  name.readOnly = fixed;
  const wrapper = el("span", undefined, "date-field");
  const date = el("input");
  date.placeholder = "年/月/日";
  date.value = zhDate(phase.date);
  date.setAttribute("aria-label", (phase.name || "自定义节点") + "日期");
  wrapper.append(date, action("选日期", () => openPicker(date), "small date-open"));
  const status = el("label", undefined, "check");
  const done = el("input");
  done.type = "checkbox";
  done.checked = Boolean(phase.done);
  status.append(done, document.createTextNode("完成"));
  const dates = el("div", undefined, "phase-form-dates");
  dates.append(wrapper);
  if (phase.end) {
    const end = el("input");
    end.className = "phase-form-end";
    end.value = zhDate(phase.end);
    end.placeholder = "结束日（可留空）";
    end.setAttribute("aria-label", phase.name + "结束日");
    dates.append(end);
  }
  row.append(name, dates, status);
  if (!fixed) row.append(action("移除", () => row.remove(), "quiet small remove-phase"));
  $("phase-rows").append(row);
}

function showFormError(message) {
  const error = $("form-error");
  error.textContent = message;
  error.hidden = !message;
}

function editOrder(order = null, defaults = {}, focusField = "title") {
  if ($("editor").open) return;
  expandDockForEditor();
  clearTimeout(orderClickTimer);
  startOrderId = null;
  rangeStart = null;
  markStartOrder();
  hideOrderNote();
  currentOrder = order;
  draftColor = null;
  draftDateConfirmed = null;
  $("editor-title").textContent = order ? "编辑订单" : "新建订单";
  $("history").hidden = !order;
  $("deadline-change").hidden = true;
  $("save-order").textContent = "保存排单";
  showFormError("");
  const form = $("order-form");
  form.reset();
  for (const input of form.querySelectorAll("input[name], textarea[name]")) {
    const value = order?.[input.name] ?? defaults[input.name] ?? "";
    if (input.type === "checkbox") input.checked = Boolean(value);
    else input.value = ["deadline", "start", "end"].includes(input.name) ? zhDate(value) : value;
  }
  const phases = [...(order?.phases || [])];
  $("phase-rows").replaceChildren();
  for (const name of phaseDefaults) {
    const index = phases.findIndex((phase) => phase.name === name);
    addPhase(index < 0 ? { name } : phases.splice(index, 1)[0], true);
  }
  phases.forEach((phase) => addPhase(phase));
  updateSwatch();
  $("editor").showModal();
  form.elements[focusField].focus();
  if (focusField === "title" && order?.title === unnamedTitle) form.elements.title.select();
}

$("order-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showFormError("");
  const form = $("order-form");
  const values = Object.fromEntries(new FormData(form));
  values.done = form.elements.done.checked;
  values.paid = form.elements.paid.checked;
  if (currentOrder) {
    values.id = currentOrder.id;
    values.expected_revision = currentOrder.revision;
  }
  values.color = draftColor;
  values.phases = Array.from($("phase-rows").children).map((row) => {
    const name = row.querySelector("input");
    const date = row.querySelector(".date-field input");
    const end = row.querySelector(".phase-form-end");
    const done = row.querySelector("input[type=checkbox]");
    return { name: name.value, date: date.value, end: end?.value || "", done: done.checked };
  });
  values.confirm_deadline = draftDateConfirmed === values.deadline;
  const completion = values.done && !currentOrder?.done ? completionOrigin(event, draftColor) : null;
  $("save-order").disabled = true;
  try {
    const result = await rpc("save", values);
    if (result.confirm) {
      draftDateConfirmed = values.deadline;
      const box = $("deadline-change");
      box.textContent = "正式截稿 " + (zhDate(result.before) || "未填写") + " → " + (zhDate(result.after) || "未填写") + "。请确认这次改动。";
      box.hidden = false;
      box.scrollIntoView({ block: "nearest" });
      $("save-order").textContent = "确认并保存";
    } else {
      $("editor").close();
      await refresh();
      notify("排单已保存");
      if (completion) celebrateCompletion(completion);
    }
  } catch (error) { showFormError(error.message); }
  finally { $("save-order").disabled = false; }
});
$("order-form").elements.deadline.addEventListener("input", () => {
  draftDateConfirmed = null;
  $("deadline-change").hidden = true;
  $("save-order").textContent = "保存排单";
});
for (const button of document.querySelectorAll(".form-grid .date-open")) {
  button.addEventListener("click", () => openPicker(button.parentElement.querySelector("input")));
}
$("editor-colors").addEventListener("click", () => {
  const box = $("editor-colors").getBoundingClientRect();
  colorPopup(null, box.left, box.bottom + 4);
});
$("editor").addEventListener("close", () => {
  for (const id of ["menu", "date-picker"]) {
    closePopup(id);
    document.body.append($(id));
  }
  updateAlerts();
});
$("add-phase").addEventListener("click", () => addPhase({}));
$("history").addEventListener("click", async () => {
  try {
    const history = await rpc("history", { id: currentOrder.id });
    showMessage("正式截稿历史", history.length ? history.map(([stamp, from, to]) => [
      stamp.slice(0, 16).replace("T", " ") + "　" + (zhDate(from) || "未填写") + " → " + (zhDate(to) || "未填写")
    ]) : [["暂无记录"]]);
  } catch (error) { showFormError(error.message); }
});

function fillSettings() {
  $("offsets").replaceChildren();
  state.settings.reminders.forEach(addOffset);
  $("pref-popup").checked = state.settings.popup;
  $("pref-completion-fireworks").checked = state.settings.completion_fireworks !== false;
  $("pref-startup").checked = state.settings.startup;
  $("pref-capacity").value = state.settings.capacity;
  fillPhaseShortcut();
}

function fillPhaseShortcut() {
  const { button, modifiers } = state.settings.phase_shortcut;
  $("phase-pointer-button").value = String(button);
  for (const input of $("phase-shortcut-form").querySelectorAll("input[type=checkbox]")) {
    input.checked = modifiers.includes(input.value);
  }
}

function activeThemeKey() { return appearance.mode + ":" + appearance.preset; }

function applyAppearance() {
  const root = document.documentElement;
  const fallback = themeColors(appearance.preset, appearance.mode);
  const selectedColors = appearance.overrides[activeThemeKey()] || {};
  root.dataset.mode = appearance.mode;
  root.dataset.preset = appearance.preset;
  for (const [name, value] of Object.entries(fallback)) {
    root.style.setProperty("--" + name, validColor(selectedColors[name]) ? selectedColors[name] : value);
  }
}

function saveAppearance() {
  const payload = structuredClone(appearance);
  themeQueue = themeQueue.then(() => rpc("appearance", payload)).catch((error) => notify(error.message));
  return themeQueue;
}

function renderAppearance() {
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === appearance.mode));
  }
  const presets = $("theme-presets");
  presets.replaceChildren();
  for (const [key, preset] of Object.entries(themePresets)) {
    const button = action("", () => {
      appearance.preset = key;
      applyAppearance();
      renderAppearance();
      saveAppearance();
    }, "preset-option");
    button.setAttribute("aria-pressed", String(appearance.preset === key));
    const swatches = el("span", undefined, "theme-swatches");
    for (const color of preset.samples) {
      const sample = el("i");
      sample.style.setProperty("--sample", color);
      swatches.append(sample);
    }
    button.append(swatches, document.createTextNode(preset.label));
    presets.append(button);
  }
  const controls = $("theme-colors");
  controls.replaceChildren();
  const key = activeThemeKey();
  const values = { ...themeColors(appearance.preset, appearance.mode), ...appearance.overrides[key] };
  for (const [family, roles] of themeGroups) {
    const group = el("div", undefined, "theme-color-group");
    group.append(el("h3", family));
    const grid = el("div", undefined, "theme-color-grid");
    for (const [name, title] of roles) {
      const label = el("label", title, "theme-color");
      const picker = el("input");
      picker.type = "color";
      picker.value = values[name];
      picker.dataset.colorRole = name;
      picker.addEventListener("input", () => {
        (appearance.overrides[key] ||= {})[name] = picker.value;
        applyAppearance();
      });
      picker.addEventListener("change", () => {
        (appearance.overrides[key] ||= {})[name] = picker.value;
        applyAppearance();
        saveAppearance();
      });
      label.append(picker);
      grid.append(label);
    }
    group.append(grid);
    controls.append(group);
  }
}

function renderPhaseColors() {
  const customNames = new Map();
  for (const name of [...state.recent_phases, ...state.orders.flatMap((order) => order.phases.map((phase) => phase.name))]) {
    const key = phaseKey(name);
    if (!Object.hasOwn(defaultPhaseColors, key)) customNames.set(key, name);
  }
  const roles = [...phaseDefaults.map((name) => [name, name]), ["@custom", "其他自定义节点"], ...customNames];
  const signature = JSON.stringify([roles, state.phase_colors]);
  if (signature === phaseSettingsSignature) return;
  phaseSettingsSignature = signature;
  const list = $("phase-color-list");
  list.replaceChildren();
  for (const [key, name] of roles) {
    const row = el("div", undefined, "phase-color-setting");
    const label = el("label", name, "theme-color");
    const picker = el("input");
    picker.type = "color";
    picker.value = phaseColor(key);
    picker.dataset.phaseColor = key;
    picker.addEventListener("change", () => updatePhaseColor(key, picker.value, picker));
    label.append(picker);
    const reset = action("恢复", () => updatePhaseColor(key, null, picker), "quiet small");
    reset.setAttribute("aria-label", "恢复" + name + "颜色");
    reset.disabled = !state.phase_colors?.[key];
    row.append(label, reset);
    list.append(row);
  }
}

async function updatePhaseColor(key, color, picker) {
  try {
    await rpc("phase_color", { key, color });
    await refresh();
  } catch (error) {
    picker.value = phaseColor(key);
    notify(error.message);
  }
}

function addOffset(value = 7) {
  const row = el("div", undefined, "offset");
  const range = el("input"), number = el("input");
  range.type = "range";
  number.type = "number";
  for (const input of [range, number]) {
    input.min = "0";
    input.max = "365";
    input.value = value;
    input.setAttribute("aria-label", "提前天数");
  }
  range.addEventListener("input", () => { number.value = range.value; });
  number.addEventListener("input", () => { range.value = number.value; });
  row.append(range, number, action("移除", () => row.remove(), "small"));
  $("offsets").append(row);
}

$("settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const reminders = Array.from($("offsets").querySelectorAll('input[type="number"]')).map((input) => input.valueAsNumber);
    if (reminders.some((value) => !Number.isInteger(value))) throw new Error("请填写每一档提醒天数。");
    await rpc("settings", {
      reminders, capacity: $("pref-capacity").value,
      popup: $("pref-popup").checked,
      completion_fireworks: $("pref-completion-fireworks").checked,
    });
    await refresh();
    fillSettings();
    notify("设置已保存");
  } catch (error) { notify(error.message); }
});

function showMessage(title, content, acknowledge = null, label = "已查看") {
  if ($("message").open) return false;
  $("message-title").textContent = title;
  $("message-ok").textContent = label;
  $("message-ok").classList.toggle("critical", label.startsWith("删除"));
  $("message-cancel").hidden = label === "已查看";
  messageAction = acknowledge;
  $("message-body").replaceChildren(...content.map(([text, type]) => el("p", text, "alert-row" + (type ? " warning" : ""))));
  $("message").showModal();
  return true;
}

function updateAlerts() {
  if (!state?.settings.popup || dockLayout.mode === "rail" || $("editor").open || $("message").open || $("custom-phase").open) return;
  const known = new Set([...state.seen, ...shownReminders]);
  const next = state.reminders.filter((entry) => !known.has(entry[1]));
  if (!next.length) return;
  if (showMessage("正式截稿提醒", next.map((entry) => [entry[2]]), () => rememberAlerts(next))) {
    next.forEach((entry) => shownReminders.add(entry[1]));
  }
}

async function rememberAlerts(items) {
  try {
    await rpc("seen", { keys: items.map((entry) => entry[1]) });
    await refresh({ recalc: false });
  } catch (error) { notify(error.message); }
}

$("alerts").addEventListener("click", () => {
  const items = [...state.reminders.map((entry) => [entry[2]]), ...state.warnings.map((entry) => [entry[1], true])];
  showMessage("提醒与预警", items.length ? items : [["目前没有提醒。"]], () => rememberAlerts(state.reminders));
});
$("message-ok").addEventListener("click", () => {
  const done = messageAction;
  $("message").close();
  if (done) done();
  else updateAlerts();
});
$("preview-alert").addEventListener("click", () => {
  const offsets = state.settings.reminders.filter((value) => value > 0);
  const advance = offsets.length ? Math.min(...offsets) : 0;
  showMessage("正式截稿提醒 · 试播", [["演示订单 · " + zhDate(days(state.today, advance)) + (advance ? " · 还剩 " + advance + " 天" : " · 今天到期")]]);
});
$("add-offset").addEventListener("click", () => addOffset());
$("pref-startup").addEventListener("change", async () => {
  const control = $("pref-startup");
  control.disabled = true;
  try {
    state.settings.startup = await rpc("startup", { enabled: control.checked });
    control.checked = state.settings.startup;
    notify(control.checked ? "已开启开机自启" : "已关闭开机自启");
  } catch (error) {
    control.checked = state.settings.startup;
    notify(error.message);
  } finally { control.disabled = false; }
});
for (const button of document.querySelectorAll("[data-mode]")) {
  button.addEventListener("click", () => {
    appearance.mode = button.dataset.mode;
    applyAppearance();
    renderAppearance();
    saveAppearance();
  });
}
$("theme-reset").addEventListener("click", () => {
  delete appearance.overrides[activeThemeKey()];
  applyAppearance();
  renderAppearance();
  saveAppearance();
});
$("trash").addEventListener("click", () => {
  trashView = !trashView;
  $("trash").setAttribute("aria-pressed", String(trashView));
  $("trash").textContent = trashView ? "返回订单" : "已删除";
  $("include-done").disabled = trashView;
  renderTables();
});
$("progress-toggle").addEventListener("click", () => setProgress({ expanded: !progress.expanded }));
$("progress-collapse").addEventListener("click", () => setProgress({ expanded: false }));
for (const button of document.querySelectorAll("[data-progress-view]")) {
  button.addEventListener("click", () => setProgress({ tab: button.dataset.progressView }));
}
$("custom-phase-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = $("custom-phase-form").querySelector('[type=submit]');
  submit.disabled = true;
  $("custom-phase-error").hidden = true;
  try {
    const name = $("custom-phase-name").value;
    const date = $("custom-phase-date").value;
    const end = $("custom-phase-end").value;
    if (customTarget.existing) {
      await updatePhase(customTarget.existing, { name, date, end }, { dialog: true, select: true });
    } else {
      const normalized = dateEntry($("custom-phase-date"));
      if (!normalized) { phaseFormError("请填写正确的完整年月日。"); return; }
      await savePhase(customTarget.order, normalized, name, true, end);
    }
  }
  finally { submit.disabled = false; }
});
$("custom-phase-picker").addEventListener("click", () => openPicker($("custom-phase-date")));
$("custom-phase-end-picker").addEventListener("click", () => openPicker($("custom-phase-end")));
$("custom-phase").addEventListener("close", () => closePopup("date-picker"));
$("phase-shortcut-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = Number($("phase-pointer-button").value);
  const modifiers = Array.from(form.querySelectorAll("input:checked")).map((input) => input.value);
  try {
    const saved = await rpc("phase_shortcut", { button, modifiers });
    state.settings.phase_shortcut = saved;
    renderMonth();
    notify("节点拖动快捷键已保存");
  } catch (error) { notify(error.message); }
});
function windowCommand(mode) {
  return rpc("window", { mode }).catch((error) => notify(error.message));
}

function expandDockForEditor() {
  if (dockLayout.mode !== "full") windowCommand("undock");
}

window.applyCalendarDock = (layout) => {
  if (layout.revision <= dockLayout.revision) return;
  const previous = dockLayout.mode;
  const before = dockLayout;
  dockLayout = layout;
  if (layout.mode === before.mode && layout.edge === before.edge) return;
  const root = document.documentElement;
  root.dataset.dockMode = layout.mode;
  root.dataset.dockEdge = layout.edge || "";
  $("dock-panel").hidden = layout.mode !== "agenda";
  $("dock-rail").hidden = layout.mode !== "rail";
  $("dock-collapse").textContent = layout.edge === "left" ? "‹" : "›";
  $("dock-rail").textContent = layout.edge === "left" ? "›" : "‹";
  const agenda = $("agenda-card");
  if (layout.mode === "full") {
    document.querySelector("#page-calendar .sidebar").prepend(agenda);
    if (state && dockPreviousDay) selectDay(dockPreviousDay);
    dockPreviousDay = null;
  } else if (previous === "full") {
    $("dock-agenda").append(agenda);
    if (state) {
      dockPreviousDay = selected;
      selectDay(state.today);
    }
  }
  hideOrderNote();
};

for (const button of document.querySelectorAll("[data-window]")) {
  button.addEventListener("click", () => windowCommand(button.dataset.window));
}
$("titlebar").addEventListener("dblclick", (event) => {
  if (event.target === $("titlebar")) windowCommand("maximize");
});
let titlePress = null, windowDragged = false;
for (const region of [$("titlebar"), $("dock-grip"), $("dock-rail")]) {
  region.addEventListener("pointerdown", (event) => {
    windowDragged = false;
    if (event.target === region && event.button === 0) {
      titlePress = { id: event.pointerId, x: event.clientX, y: event.clientY };
      region.setPointerCapture(event.pointerId);
    }
  });
}
$("dock-collapse").addEventListener("click", () => windowCommand("toggle_dock"));
$("dock-rail").addEventListener("click", (event) => {
  if (!event.detail || !windowDragged) windowCommand("toggle_dock");
});
window.addEventListener("pointermove", (event) => {
  if (!titlePress || event.pointerId !== titlePress.id || !(event.buttons & 1)) return;
  if (Math.hypot(event.clientX - titlePress.x, event.clientY - titlePress.y) < 4) return;
  titlePress = null;
  windowDragged = true;
  windowCommand("drag");
});
for (const type of ["pointerup", "pointercancel", "blur"]) {
  window.addEventListener(type, () => { titlePress = null; });
}
$("pin").addEventListener("click", async () => {
  try { await rpc("pin", { enabled: !state.settings.pin }); await refresh({ recalc: false }); }
  catch (error) { notify(error.message); }
});
$("new-order").addEventListener("click", () => editOrder());
$("add-on-day").addEventListener("click", () => editOrder(null, { deadline: selected }));
$("prev").addEventListener("click", () => moveMonth(-1));
$("next").addEventListener("click", () => moveMonth(1));
$("today").addEventListener("click", () => {
  if (gesture) return;
  settlingTurn?.();
  month = firstOfMonth(state.today);
  selectDay(state.today);
  renderMonth();
});
$("only-done").addEventListener("change", renderTables);
$("include-done").addEventListener("change", renderTables);
for (const control of document.querySelectorAll("[data-tab]")) {
  control.addEventListener("click", () => {
    for (const tab of document.querySelectorAll("[data-tab]")) {
      const active = tab === control;
      if (active) tab.setAttribute("aria-current", "page"); else tab.removeAttribute("aria-current");
      $("page-" + tab.dataset.tab).hidden = !active;
    }
    $("progress-toggle").hidden = control.dataset.tab !== "calendar";
    if (rangeStart && control.dataset.tab !== "calendar") {
      rangeStart = null;
      markStartOrder();
    }
  });
}
for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => $(button.dataset.close).close());
}
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest("#menu,#editor-colors")) closePopup("menu");
  if (!event.target.closest("#date-picker,.date-open")) closePopup("date-picker");
});
document.addEventListener("keydown", async (event) => {
  const key = event.key.toLowerCase();
  if (event.ctrlKey && !event.altKey && (key === "z" || (key === "y" && !event.shiftKey))) {
    if (event.target.closest?.("input,textarea,select,[contenteditable]") || document.querySelector("dialog[open]")) return;
    event.preventDefault();
    if (event.repeat || updating || gesture || agendaDrag || !state) return;
    clearTimeout(orderClickTimer);
    updating = true;
    try {
      const redo = key === "y" || event.shiftKey;
      const label = redo ? "重做" : "撤销";
      const title = await rpc(redo ? "redo_order" : "undo_order");
      if (title === null) notify("没有可" + label + "的订单编辑");
      else {
        startOrderId = null;
        rangeStart = null;
        await refresh();
        notify("已" + label + "「" + title + "」的编辑");
      }
    } catch (error) { notify(error.message); }
    finally { updating = false; }
    return;
  }
  if (event.key !== "Escape") return;
  if (gesture) endDrag({ pointerId: gesture.id }, true);
  if (agendaDrag) finishAgendaDrag(true);
  clearTimeout(orderClickTimer);
  if (startOrderId != null || rangeStart) {
    startOrderId = null;
    rangeStart = null;
    markStartOrder();
  }
  if (!$("date-picker").hidden || !$("menu").hidden) {
    event.preventDefault();
    closePopup("date-picker");
    closePopup("menu");
  }
});

async function boot() {
  try {
    await refresh();
    fillSettings();
    setInterval(() => {
      if (!gesture && !agendaDrag && !updating) refresh().catch((error) => notify(error.message));
    }, 60000);
    let checkingAgent = false;
    setInterval(async () => {
      if (checkingAgent || gesture || agendaDrag || updating || document.querySelector("dialog[open]")) return;
      checkingAgent = true;
      try {
        const revision = await rpc("agent_revision");
        if (revision !== state.agent_revision && !gesture && !agendaDrag && !updating &&
            !document.querySelector("dialog[open]")) await refresh();
      } catch (error) {
        console.warn("Unable to check external order updates", error);
      } finally { checkingAgent = false; }
    }, 2000);
  } catch (error) { notify(error.message); }
}
if (window.pywebview?.api) boot(); else window.addEventListener("pywebviewready", boot, { once: true });
