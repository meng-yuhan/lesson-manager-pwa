const STORAGE_KEY = "lesson-manager-pwa-state-v1";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TODAY = new Date();

const defaultState = {
  tab: "schedule",
  scheduleMonth: monthISO(TODAY),
  salesMonth: monthISO(TODAY),
  selectedDate: dateISO(TODAY),
  salesDate: dateISO(TODAY),
  search: "",
  settings: {
    appearance: "system",
    weekStart: 1,
    holidays: true,
    saturdays: false,
    sundays: true,
    lessonUnitFee: 40,
    fee30: 40,
    fee60: 80,
    startHour: 9,
    endHour: 21
  },
  students: [
    {
      id: "s1",
      name: "Lin Mei",
      type: "University student",
      field: "Economics major",
      level: "N3",
      note: "Needs conversation practice before reading tasks."
    },
    {
      id: "s2",
      name: "Chen Yu",
      type: "Working adult",
      field: "IT engineer",
      level: "N2",
      note: "Focus on business email and meeting expressions."
    }
  ],
  reservations: [
    {
      id: "r1",
      date: dateISO(TODAY),
      startMinutes: 18 * 60,
      durationMinutes: 60,
      studentId: "s1",
      memo: "Reading and conversation",
      isUnavailable: false
    },
    {
      id: "r2",
      date: dateISO(addDays(TODAY, 1)),
      startMinutes: 20 * 60,
      durationMinutes: 30,
      studentId: "s2",
      memo: "Business Japanese",
      isUnavailable: false
    }
  ],
  manualSales: [],
  saleOverrides: {}
};

let state = loadState();
const screen = document.querySelector("#screen");

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    state.tab = tab.dataset.tab;
    save();
    render();
  });
});

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

render();

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return mergeState(defaultState, saved || {});
  } catch {
    return structuredClone(defaultState);
  }
}

function mergeState(base, saved) {
  return {
    ...structuredClone(base),
    ...saved,
    settings: { ...base.settings, ...(saved.settings || {}) },
    students: saved.students || base.students,
    reservations: saved.reservations || base.reservations,
    manualSales: saved.manualSales || base.manualSales,
    saleOverrides: saved.saleOverrides || base.saleOverrides
  };
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function render() {
  applyAppearance();
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.tab === state.tab);
  });

  if (state.tab === "schedule") renderSchedule();
  if (state.tab === "students") renderStudents();
  if (state.tab === "sales") renderSales();
  if (state.tab === "settings") renderSettings();
}

function applyAppearance() {
  const wantsDark =
    state.settings.appearance === "dark" ||
    (state.settings.appearance === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", wantsDark);
  document.querySelector("meta[name='theme-color']").content = wantsDark ? "#0d0f13" : "#f7f7f8";
}

function renderSchedule() {
  const selected = parseISO(state.selectedDate);
  screen.innerHTML = `
    <header class="topbar">
      <div>
        <h1 class="title">Schedule</h1>
        <p class="subhead">${formatLong(selected)}</p>
      </div>
      <button class="button" data-today type="button">← Today</button>
    </header>
    ${calendarHTML({
      monthISOValue: state.scheduleMonth,
      selectedISO: state.selectedDate,
      countForDate: (iso) => reservationsOn(iso).filter((item) => !item.isUnavailable).length,
      kind: "schedule"
    })}
    <section class="section-title">
      <h2>${formatLong(selected)}</h2>
      <button class="button primary" data-add-booking type="button">Add</button>
    </section>
    <div class="slot-list">${slotHTML(state.selectedDate)}</div>
  `;

  bindCalendar("schedule");
  screen.querySelector("[data-today]").addEventListener("click", () => {
    state.selectedDate = dateISO(TODAY);
    state.scheduleMonth = monthISO(TODAY);
    save();
    render();
  });
  screen.querySelector("[data-add-booking]").addEventListener("click", () => openBookingModal());
  screen.querySelectorAll("[data-slot]").forEach((button) => {
    button.addEventListener("click", () => openBookingModal(button.dataset.id || null, Number(button.dataset.start)));
  });
}

function slotHTML(iso) {
  const slots = [];
  const items = reservationsOn(iso).sort((a, b) => a.startMinutes - b.startMinutes);
  const start = state.settings.startHour * 60;
  const end = state.settings.endHour * 60;
  const step = unitMinutes();

  for (let minutes = start; minutes < end; minutes += step) {
    const item = items.find((entry) => entry.startMinutes === minutes);
    const covered = items.some(
      (entry) => entry.startMinutes < minutes && minutes < entry.startMinutes + entry.durationMinutes
    );
    if (covered) continue;

    if (item) {
      slots.push(`
        <button class="slot ${item.isUnavailable ? "unavailable" : "booked"} ${item.durationMinutes > unitMinutes() ? "long" : ""}" data-slot data-id="${item.id}" data-start="${minutes}" type="button">
          <span class="time"><strong>${timeText(item.startMinutes)}</strong><span>${timeText(item.startMinutes + item.durationMinutes)}</span></span>
          <span><span class="name">${item.isUnavailable ? "Unavailable" : studentName(item.studentId)}</span><span class="meta">${escapeHTML(item.memo || durationLabel(item.durationMinutes))}</span></span>
          <span class="badge-icon">${item.isUnavailable ? "×" : "✓"}</span>
        </button>
      `);
    } else {
      slots.push(`
        <button class="slot" data-slot data-start="${minutes}" type="button">
          <span class="time"><strong>${timeText(minutes)}</strong><span>${timeText(minutes + step)}</span></span>
          <span><span class="name">Available</span><span class="meta">Tap to book</span></span>
          <span class="badge-icon">＋</span>
        </button>
      `);
    }
  }
  return slots.join("") || `<div class="empty">No schedule hours.</div>`;
}

function renderStudents() {
  const query = state.search.trim().toLowerCase();
  const students = state.students.filter((student) =>
    [student.name, student.type, student.field, student.level, student.note].some((value) =>
      String(value || "").toLowerCase().includes(query)
    )
  );

  screen.innerHTML = `
    <header class="topbar">
      <h1 class="title">Students</h1>
      <button class="icon-button" data-add-student type="button">✎</button>
    </header>
    <input class="search" data-search placeholder="Keyword search" value="${escapeAttr(state.search)}">
    <div class="list">
      ${students
        .map(
          (student) => `
            <button class="student-card" data-student="${student.id}" type="button">
              <h3>${escapeHTML(student.name)}</h3>
              <span class="meta">${escapeHTML(student.type)} · ${escapeHTML(student.field)}</span>
              <span class="meta">${escapeHTML(student.level)} · ${escapeHTML(student.note)}</span>
            </button>
          `
        )
        .join("") || `<div class="empty">No students found.</div>`}
    </div>
  `;

  screen.querySelector("[data-search]").addEventListener("input", (event) => {
    state.search = event.target.value;
    save();
    renderStudents();
  });
  screen.querySelector("[data-add-student]").addEventListener("click", () => openStudentModal());
  screen.querySelectorAll("[data-student]").forEach((button) => {
    button.addEventListener("click", () => openStudentModal(button.dataset.student));
  });
}

function renderSales() {
  const stats = monthStats(state.salesMonth);
  const selectedItems = salesOn(state.salesDate);
  screen.innerHTML = `
    <header class="topbar">
      <div>
        <h1 class="title">Sales</h1>
        <p class="subhead">${formatMonth(parseMonthISO(state.salesMonth))}</p>
      </div>
      <button class="button primary" data-add-sale type="button">Add</button>
    </header>
    <section class="summary-grid">
      <div class="summary-tile"><span>Work Time</span><strong>${stats.hours}h</strong></div>
      <div class="summary-tile"><span>Earned</span><strong>${yuan(stats.earned)}</strong></div>
      <div class="summary-tile gray"><span>Upcoming</span><strong>${yuan(stats.upcoming)}</strong></div>
    </section>
    ${calendarHTML({
      monthISOValue: state.salesMonth,
      selectedISO: state.salesDate,
      countForDate: (iso) => salesOn(iso).length,
      kind: "sales"
    })}
    <section class="section-title">
      <h2>${formatLong(parseISO(state.salesDate))}</h2>
    </section>
    <div class="list">
      ${selectedItems
        .map(
          (item) => `
            <button class="sale-card" data-sale="${item.id}" data-manual="${item.manual ? "1" : "0"}" type="button">
              <h3>${escapeHTML(item.title)}</h3>
              <span class="meta">${durationLabel(item.durationMinutes)} · ${item.paid ? "Earned" : "Upcoming"}</span>
              <strong>${yuan(item.amount)}</strong>
            </button>
          `
        )
        .join("") || `<div class="empty">No sales for this date.</div>`}
    </div>
  `;

  bindCalendar("sales");
  screen.querySelector("[data-add-sale]").addEventListener("click", () => openSaleModal());
  screen.querySelectorAll("[data-sale]").forEach((button) => {
    button.addEventListener("click", () => openSaleModal(button.dataset.sale, button.dataset.manual === "1"));
  });
}

function renderSettings() {
  const s = state.settings;
  screen.innerHTML = `
    <header class="topbar"><h1 class="title">Settings</h1></header>
    <div class="list">
      <section class="setting-row">
        <strong>Appearance</strong>
        <div class="chips">
          ${chip("system", "System", s.appearance)}
          ${chip("light", "Light", s.appearance)}
          ${chip("dark", "Dark", s.appearance)}
        </div>
      </section>
      <section class="setting-row">
        <strong>Week Start</strong>
        <select data-setting="weekStart">
          ${[0, 1, 2, 3, 4, 5, 6]
            .map((day) => `<option value="${day}" ${s.weekStart === day ? "selected" : ""}>${WEEKDAYS[day]}</option>`)
            .join("")}
        </select>
      </section>
      <section class="setting-row">
        <strong>Colored Days</strong>
        <div class="chips">
          ${toggleChip("holidays", "Holidays", s.holidays)}
          ${toggleChip("saturdays", "Saturday", s.saturdays)}
          ${toggleChip("sundays", "Sunday", s.sundays)}
        </div>
      </section>
      <section class="setting-row">
        <strong>Lesson Fee</strong>
        ${numberField("lessonUnitFee", "Fee per 30 min", s.lessonUnitFee)}
      </section>
      <section class="setting-row">
        <strong>Schedule Hours</strong>
        ${numberField("startHour", "Start", s.startHour)}
        ${numberField("endHour", "End", s.endHour)}
      </section>
    </div>
  `;

  screen.querySelectorAll("[data-appearance]").forEach((button) => {
    button.addEventListener("click", () => {
      state.settings.appearance = button.dataset.appearance;
      save();
      render();
    });
  });
  screen.querySelectorAll("[data-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.toggle;
      state.settings[key] = !state.settings[key];
      save();
      render();
    });
  });
  screen.querySelectorAll("[data-setting]").forEach((input) => {
    input.addEventListener("change", () => {
      state.settings[input.dataset.setting] = Number(input.value);
      save();
      render();
    });
  });
}

function calendarHTML({ monthISOValue, selectedISO, countForDate, kind }) {
  const month = parseMonthISO(monthISOValue);
  const days = [];
  const firstWeekday = normalizedWeekday(new Date(month.getFullYear(), month.getMonth(), 1).getDay());
  const totalDays = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  for (let i = 0; i < firstWeekday; i += 1) days.push(`<span></span>`);
  for (let day = 1; day <= totalDays; day += 1) {
    const date = new Date(month.getFullYear(), month.getMonth(), day);
    const iso = dateISO(date);
    const count = countForDate(iso);
    const classes = ["day"];
    if (iso === dateISO(TODAY)) classes.push("today");
    if (iso === selectedISO) classes.push("selected");
    if (isColoredDay(date)) classes.push("holiday");
    days.push(`
      <button class="${classes.join(" ")}" data-date="${iso}" type="button">
        <span class="day-number">${day}</span>
        <span class="count ${count ? "has" : ""}">${count}</span>
      </button>
    `);
  }

  return `
    <section class="calendar panel" data-calendar="${kind}">
      <div class="monthbar">
        <button class="icon-button" data-month="-1" type="button">‹</button>
        <h2>${formatMonth(month)}</h2>
        <button class="icon-button" data-month="1" type="button">›</button>
      </div>
      <div class="grid">
        ${orderedWeekdays().map((day) => `<span class="weekday">${day}</span>`).join("")}
        ${days.join("")}
      </div>
    </section>
  `;
}

function bindCalendar(kind) {
  screen.querySelectorAll("[data-month]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = kind === "schedule" ? "scheduleMonth" : "salesMonth";
      state[key] = monthISO(addMonths(parseMonthISO(state[key]), Number(button.dataset.month)));
      save();
      render();
    });
  });
  screen.querySelectorAll("[data-date]").forEach((button) => {
    button.addEventListener("click", () => {
      if (kind === "schedule") state.selectedDate = button.dataset.date;
      if (kind === "sales") state.salesDate = button.dataset.date;
      save();
      render();
    });
  });
}

function openBookingModal(id = null, startMinutes = state.settings.startHour * 60) {
  const existing = state.reservations.find((item) => item.id === id);
  const unit = unitMinutes();
  const body = `
    ${selectField("studentId", "Student", state.students.map((s) => [s.id, s.name]), existing?.studentId || state.students[0]?.id || "")}
    ${selectField("durationMinutes", "Duration", [[unit, `1 slot (${unit} min)`], [unit * 2, `2 slots (${unit * 2} min)`]], existing?.durationMinutes || unit)}
    ${timeInput("startMinutes", "Start", existing?.startMinutes ?? startMinutes)}
    ${textField("memo", "Memo", existing?.memo || "")}
    <div class="chips">
      <button class="chip ${existing?.isUnavailable ? "active" : ""}" data-unavailable type="button">Unavailable</button>
    </div>
  `;
  openModal(existing ? "Edit Booking" : "New Booking", body, [
    existing ? `<button class="button danger" data-delete type="button">Delete</button>` : "",
    `<button class="button primary" data-save type="submit">Save</button>`
  ], (form) => {
    const item = existing || { id: crypto.randomUUID(), date: state.selectedDate };
    item.date = state.selectedDate;
    item.studentId = form.studentId.value;
    item.durationMinutes = Number(form.durationMinutes.value);
    item.startMinutes = timeValueToMinutes(form.startMinutes.value);
    item.memo = form.memo.value.trim();
    item.isUnavailable = form.dataset.unavailable === "1";
    if (!existing) state.reservations.push(item);
    save();
    closeModal();
    render();
  });

  const form = document.querySelector(".modal-sheet");
  form.dataset.unavailable = existing?.isUnavailable ? "1" : "0";
  form.querySelector("[data-unavailable]").addEventListener("click", (event) => {
    form.dataset.unavailable = form.dataset.unavailable === "1" ? "0" : "1";
    event.currentTarget.classList.toggle("active", form.dataset.unavailable === "1");
  });
  form.querySelector("[data-delete]")?.addEventListener("click", () => {
    state.reservations = state.reservations.filter((item) => item.id !== id);
    save();
    closeModal();
    render();
  });
}

function openStudentModal(id = null) {
  const student = state.students.find((item) => item.id === id);
  openModal(student ? "Student Info" : "New Student", `
    ${textField("name", "Name", student?.name || "")}
    ${textField("type", "Student / Adult", student?.type || "")}
    ${textField("field", "Major / Job", student?.field || "")}
    ${textField("level", "Japanese Level", student?.level || "")}
    ${textareaField("note", "Teaching Notes", student?.note || "")}
  `, [`<button class="button primary" data-save type="submit">Save</button>`], (form) => {
    const next = student || { id: crypto.randomUUID() };
    next.name = form.name.value.trim() || "Untitled";
    next.type = form.type.value.trim();
    next.field = form.field.value.trim();
    next.level = form.level.value.trim();
    next.note = form.note.value.trim();
    if (!student) state.students.push(next);
    save();
    closeModal();
    render();
  });
}

function openSaleModal(id = null, isManual = true) {
  const sale = isManual ? state.manualSales.find((item) => item.id === id) : salesOn(state.salesDate).find((item) => item.id === id);
  const reservation = isManual ? null : state.reservations.find((item) => item.id === id);
  openModal(sale ? "Edit Sale" : "Manual Sale", `
    ${selectField("studentId", "Student", state.students.map((s) => [s.id, s.name]), sale?.studentId || reservation?.studentId || state.students[0]?.id || "")}
    ${numberField("amount", "Amount", sale?.amount || defaultLessonAmount(reservation?.durationMinutes || unitMinutes()))}
    ${numberField("durationMinutes", "Minutes", sale?.durationMinutes || reservation?.durationMinutes || unitMinutes())}
    ${textField("title", "Memo", sale?.title || "")}
  `, [
    sale && isManual ? `<button class="button danger" data-delete type="button">Delete</button>` : "",
    sale && !isManual ? `<button class="button" data-reset type="button">Reset</button>` : "",
    `<button class="button primary" data-save type="submit">Save</button>`
  ], (form) => {
    if (isManual) {
      const next = sale || { id: crypto.randomUUID(), date: state.salesDate };
      next.date = state.salesDate;
      next.studentId = form.studentId.value;
      next.amount = Number(form.amount.value);
      next.durationMinutes = Number(form.durationMinutes.value);
      next.title = form.title.value.trim() || studentName(next.studentId);
      if (!sale) state.manualSales.push(next);
    } else {
      state.saleOverrides[id] = {
        amount: Number(form.amount.value),
        durationMinutes: Number(form.durationMinutes.value),
        title: form.title.value.trim()
      };
    }
    save();
    closeModal();
    render();
  });
  document.querySelector("[data-delete]")?.addEventListener("click", () => {
    state.manualSales = state.manualSales.filter((item) => item.id !== id);
    save();
    closeModal();
    render();
  });
  document.querySelector("[data-reset]")?.addEventListener("click", () => {
    delete state.saleOverrides[id];
    save();
    closeModal();
    render();
  });
}

function openModal(title, body, actions, onSubmit) {
  const node = document.querySelector("#modal-template").content.firstElementChild.cloneNode(true);
  node.querySelector("h2").textContent = title;
  node.querySelector(".modal-body").innerHTML = body;
  node.querySelector(".modal-actions").innerHTML = actions.join("");
  node.querySelector("[data-close]").addEventListener("click", closeModal);
  node.addEventListener("click", (event) => {
    if (event.target === node) closeModal();
  });
  node.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    onSubmit(event.currentTarget);
  });
  document.body.append(node);
}

function closeModal() {
  document.querySelector(".modal-backdrop")?.remove();
}

function reservationsOn(iso) {
  return state.reservations.filter((item) => item.date === iso);
}

function salesOn(iso) {
  const lessonSales = state.reservations
    .filter((item) => item.date === iso && !item.isUnavailable)
    .map((item) => {
      const override = state.saleOverrides[item.id] || {};
      return {
        id: item.id,
        studentId: item.studentId,
        title: override.title || studentName(item.studentId),
        amount: override.amount ?? defaultLessonAmount(item.durationMinutes),
        durationMinutes: override.durationMinutes ?? item.durationMinutes,
        paid: item.date <= dateISO(TODAY),
        manual: false
      };
    });
  const manual = state.manualSales
    .filter((item) => item.date === iso)
    .map((item) => ({ ...item, title: item.title || studentName(item.studentId), paid: true, manual: true }));
  return [...lessonSales, ...manual];
}

function unitMinutes() {
  return 30;
}

function defaultLessonAmount(minutes) {
  const units = Math.max(1, Math.round(minutes / unitMinutes()));
  return units * (Number(state.settings.lessonUnitFee) || 0);
}

function monthStats(monthISOValue) {
  const [year, month] = monthISOValue.split("-").map(Number);
  const items = [];
  const days = new Date(year, month, 0).getDate();
  for (let day = 1; day <= days; day += 1) {
    items.push(...salesOn(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`));
  }
  return items.reduce(
    (sum, item) => {
      if (item.paid) {
        sum.hours += item.durationMinutes / 60;
        sum.earned += item.amount;
      } else {
        sum.upcoming += item.amount;
      }
      return sum;
    },
    { hours: 0, earned: 0, upcoming: 0 }
  );
}

function studentName(id) {
  return state.students.find((student) => student.id === id)?.name || "No student";
}

function isColoredDay(date) {
  const day = date.getDay();
  return (
    (state.settings.sundays && day === 0) ||
    (state.settings.saturdays && day === 6) ||
    (state.settings.holidays && isJapaneseHoliday(date))
  );
}

function isJapaneseHoliday(date) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const weekday = date.getDay();
  const fixed = ["1-1", "2-11", "2-23", "4-29", "5-3", "5-4", "5-5", "8-11", "11-3", "11-23"];
  if (fixed.includes(`${m}-${d}`)) return true;
  if (weekday !== 1) return false;
  return (
    (m === 1 && d >= 8 && d <= 14) ||
    (m === 7 && d >= 15 && d <= 21) ||
    (m === 9 && d >= 15 && d <= 21) ||
    (m === 10 && d >= 8 && d <= 14)
  );
}

function normalizedWeekday(day) {
  return (day - state.settings.weekStart + 7) % 7;
}

function orderedWeekdays() {
  return [...WEEKDAYS.slice(state.settings.weekStart), ...WEEKDAYS.slice(0, state.settings.weekStart)];
}

function chip(value, label, active) {
  return `<button class="chip ${value === active ? "active" : ""}" data-appearance="${value}" type="button">${label}</button>`;
}

function toggleChip(key, label, active) {
  return `<button class="chip ${active ? "active" : ""}" data-toggle="${key}" type="button">${label}</button>`;
}

function numberField(name, label, value) {
  return `<label class="field"><span>${label}</span><input data-setting="${name}" name="${name}" type="number" value="${value}"></label>`;
}

function textField(name, label, value) {
  return `<label class="field"><span>${label}</span><input name="${name}" value="${escapeAttr(value)}"></label>`;
}

function textareaField(name, label, value) {
  return `<label class="field"><span>${label}</span><textarea name="${name}">${escapeHTML(value)}</textarea></label>`;
}

function selectField(name, label, options, value) {
  return `<label class="field"><span>${label}</span><select name="${name}">
    ${options.map(([id, text]) => `<option value="${id}" ${String(id) === String(value) ? "selected" : ""}>${escapeHTML(text)}</option>`).join("")}
  </select></label>`;
}

function timeInput(name, label, minutes) {
  return `<label class="field"><span>${label}</span><input name="${name}" type="time" value="${timeValue(minutes)}"></label>`;
}

function dateISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function monthISO(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function parseISO(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function parseMonthISO(iso) {
  const [y, m] = iso.split("-").map(Number);
  return new Date(y, m - 1, 1);
}

function addDays(date, amount) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function addMonths(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function formatMonth(date) {
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(date);
}

function formatLong(date) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", weekday: "short" }).format(date);
}

function timeText(minutes) {
  return timeValue(minutes);
}

function timeValue(minutes) {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
}

function timeValueToMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function durationLabel(minutes) {
  return `${minutes} min`;
}

function yuan(value) {
  return `${Math.round(value)}元`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char];
  });
}

function escapeAttr(value) {
  return escapeHTML(value).replace(/`/g, "&#096;");
}
