const $ = (q) => document.querySelector(q),
  main = $("main"),
  modal = $("dialog"),
  I = (n) => icons[n] || "";
const remoteAdmin = location.pathname === "/admin";
const role = { "/host": "host", "/admin": "admin", "/screen": "screen" }[location.pathname] || "player",
  H = role === "host" || remoteAdmin,
  P = role === "player";
document.body.className = H ? "host" : role;
let state,
  mode = "",
  editIndex = 0,
  ip = 0,
  banMode = false,
  timeout,
  busy = false;
const socket = io({
  transports: ["websocket"],
  auth: { role, token: P ? sessionStorage.hzToken || localStorage.hzToken : undefined },
});
socket.on("token", (token) => {
  if (token || localStorage.hzToken === socket.auth.token) localStorage.hzToken = token;
  sessionStorage.hzToken = socket.auth.token = token;
});
socket.on("pairCode", (code) => {
  if (mode === "qr" && $("#pairCode"))
    $("#pairCode").textContent = "Код " + code + " • действует 2 минуты";
});
socket.on("restarted", () => {
  banMode = false;
  mode = "";
  modal.close();
});
socket.on("disconnect", (reason) => {
  if (remoteAdmin && reason === "io server disconnect") return location.replace("/");
  $("#network").hidden = false;
  $("#network").textContent = "Связь потеряна • Подключаемся…";
});
socket.on("state", (s) => {
  if (P && s.me && socket.auth.token) sessionStorage.hzToken = socket.auth.token;
  const linkedChanged = state?.adminLinked !== s.adminLinked;
  const removed = H && state && s.cats.length < state.cats.length;
  let editingDeleted = false;
  if (removed) {
    const name = state.cats[editIndex]?.name;
    const index = s.cats.findIndex((c) => c.name === name);
    editingDeleted = index < 0;
    editIndex = editingDeleted ? Math.min(editIndex, s.cats.length - 1) : index;
  }
  if (s.duel) banMode = false;
  if (s.duel && ["editor", "field"].includes(mode)) modal.close();
  state = s;
  teamNames = s.teamNames.map(e);
  $("#network").hidden = true;
  if (P && !s.me && $("#join")) return;
  render();
  if (removed && modal.open && mode === "field") return field();
  if (removed && modal.open && mode === "editor") {
    if (editingDeleted) return editor(editIndex);
    $("#libraryCount").textContent = state.cats.length;
    $("#category").innerHTML = categoryOptions(editIndex);
  }
  if (mode === "teams" && modal.open) teams();
  if (mode === "qr" && linkedChanged) qr();
  if (mode === "editor" && $("#category")) refreshTitle();
});
socket.on("clock", ({ rev, left }) => {
  if (state?.rev === rev && state.duel) {
    state.duel.left = left;
    clock();
  }
});
socket.on("cards", ({ i, cards }) => {
  if (mode === "editor" && editIndex === i) showCards(cards);
});
function toast(m) {
  (modal.open ? modal : document.body).append($("#toast"));
  $("#toast").textContent = m;
  clearTimeout(timeout);
  timeout = setTimeout(() => ($("#toast").textContent = ""), 3500);
}
function send(op, data = {}) {
  return new Promise((resolve) => {
    if (!socket.connected) {
      toast("Нет связи");
      return resolve(false);
    }
    socket
      .timeout(15000)
      .emit("action", { op, version: state.rev, ...data }, (err, msg) => {
        if (err || msg) toast(msg || "Нет ответа сервера");
        resolve(!err && !msg);
      });
  });
}
const e = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const btn = (a, label, icon = "", cls = "", disabled = false) =>
  `<button type="button" class="${cls}" data-a="${a}" ${disabled ? "disabled" : ""}>${I(icon)}${label}</button>`;
let teamNames;
const emblems = ["zap", "flame"],
  find = (id) => state.players.find((p) => p.id === id),
  roster = (t) => state.players.filter((p) => p.team === t);
function header() {
  return `<header><div class="brand">ХЗ<span>!</span></div>${H ? btn("teams", "Команды · " + state.players.length + "/14", "users") + btn("editor", "Редактор", "pencil-line", "", !!state.duel) + btn("field", "Поле", "check", "", !!state.duel) : "<b>ИГРА-ВИКТОРИНА</b>"}<div class="space"></div>${H ? '<a target="_blank" href="/screen">' + I("monitor") + " Экран зрителей</a>" + btn("qr", "Пригласить", "qr-code", "gold") : P ? "<b>" + e(find(state.me)?.name) + "</b>" + (state.me ? btn("admin", "Войти как админ") : "") : btn("full", "На весь экран", "maximize")}</header>`;
}
function score(t) {
  const list = roster(t);
  return `<aside class="t${t}"><div class="badge">${I(emblems[t])}</div><h2>${teamNames[t]}</h2><strong>${state.score[t]}</strong><div class="divider"></div><small>${I("users")} ${list.length} / 7</small>${list.map((p) => `<div class="member ${state.picks[t] === p.id ? "chosen" : ""}">${dot(p)}${e(p.name)} <b>${p.count}</b></div>`).join("")}${!list.length && H ? btn("teams", "Добавить", "plus", "add") : ""}</aside>`;
}
function dot(p) {
  return '<i class="' + (p.online ? "online" : "") + '"></i>';
}
function tile(c, i) {
  const s = state,
    b = s.bans.includes(i),
    done = s.played.includes(i),
    on = i === s.selected;
  return btn(
    "tile:" + i,
    `<span>${c.name === "Достопримечательности" ? "Достопри&shy;мечатель&shy;ности" : e(c.name)}</span>`,
    "",
    "tile " + (done ? "done" : b ? "banned" : on ? "selected" : ""),
    !H || done,
  );
}
function picker(t) {
  const s = state;
  return `<select class="t${t}" data-pick="${t}"><option value="">${teamNames[t]} • Выбрать игрока</option>${roster(
    t,
  )
    .map(
      (p) =>
        `<option value="${p.id}" ${p.id === s.picks[t] ? "selected" : ""} ${!p.online ? "disabled" : ""}>${e(p.name)} · ${p.count}${p.online ? "" : " (нет связи)"}</option>`,
    )
    .join("")}</select>`;
}
const undo = () => btn("undo", "Отменить ход", "undo-2", "", !state.undo);
const levels = [[60, "Лёгкий"], [45, "Средний"], [30, "Сложный"]];
function difficultyPicker() {
  const options = levels.map(([seconds, label]) =>
    `<option value="${seconds}" ${state.roundSeconds === seconds ? "selected" : ""}>${label} · ${seconds} с</option>`
  );
  return `<label class="difficulty">Сложность<select id="difficulty">${options.join("")}</select></label>`;
}
function board() {
  const s = state,
    c = s.cats[s.selected],
    end = s.played.length + s.bans.length === s.board.length;
  let title = banMode
    ? "Что забанить?"
    : end
      ? "Игра завершена • " +
        (s.score[0] === s.score[1]
          ? "Ничья"
          : teamNames[+(s.score[1] > s.score[0])] + " побеждает")
      : c
        ? e(c.name)
        : H
          ? "Выберите категорию"
          : "Категории";
  return `<section class="summary"><h1>${title}</h1><span>Сыграно <b>${s.played.length} / ${s.board.length}</b></span>${H ? btn("banMode", (banMode ? "Готово" : "Бан") + " · " + s.bans.length + "/2", "ban", banMode ? "gold" : "") + undo() : ""}</section>
 <div class="arena">${score(0)}<div class="grid" style="--cols:${Math.min(5, Math.ceil(Math.sqrt(s.board.length * 1.25)), s.board.length)};--rows:${Math.ceil(s.board.length / Math.min(5, Math.ceil(Math.sqrt(s.board.length * 1.25))))}">${s.board.map((i) => tile(s.cats[i], i)).join("")}</div>${score(1)}</div>
 ${
   H && c && !banMode
     ? `<section class="bar"><div><b class="${c.n < 20 ? "warn" : ""}">${c.n} кадр. ${c.n < 20 ? "• Меньше 20" : ""}</b><small>Начинает «${teamNames[s.played.length % 2]}»</small></div>${c.n ? "" : btn("edit", "Загрузить", "upload")}${picker(0)}${picker(1)}${difficultyPicker()}${btn("start", "Старт", "play", "gold", !c.n || !s.picks.every((id) => find(id)?.online))}</section>`
     : "<footer>" +
       (banMode
         ? "Нажмите на категорию для бана или на зачёркнутую для отмены"
         : s.players.some((p) => p.team === -1) && H
           ? "Есть игроки без команды " + btn("teams", "Распределить", "users")
           : P
             ? "Ваша команда • " +
               (teamNames[find(s.me)?.team] || "Ожидайте распределения")
             : '<span class="sq"></span>Выбрана <span class="sq played"></span>Сыграна <s>Забанена</s>') +
       "</footer>"
 }
 ${!H && s.picks.some(Boolean) ? "<center>" + s.picks.map((x) => e(find(x)?.name || "…")).join(" vs ") + "</center>" : ""}`;
}
const fmt = (t) => (t / 1000).toFixed(1).replace(".", ",");
function clock() {
  state.duel.left.forEach((v, t) => {
    let el = $("#time" + t);
    if (el) {
      el.textContent = fmt(v);
      el.nextElementSibling.value = v;
    }
  });
}
function match() {
  const s = state,
    d = s.duel,
    r = s.result,
    active = P && s.picks.includes(s.me);
  function timer(t) {
    const p = find(s.picks[t]);
    return `<article class="t${t} ${d?.turn === t ? "active" : ""}"><small>${teamNames[t]} • ${s.score[t]} очк.</small><h2>${e(p?.name || r?.names[t])}${p && !p.online ? " • Нет связи" : ""}</h2><strong id="time${t}">${fmt((d || r).left[t])}</strong><progress max="${s.roundSeconds * 1000}" value="${(d || r).left[t]}"></progress>${H && d && !d.running ? picker(t) : ""}</article>`;
  }
  const revealed = d ? d.previousAnswer : r.lastAnswer;
  const previous = revealed
    ? `<div class="revealed" role="status">${d ? "Предыдущий кадр" : "Последний кадр"} · <strong>${e(revealed)}</strong></div>`
    : "";
  return `<section class="summary"><h1>${e(s.cats[d ? s.selected : r.cat].name)}</h1>${previous}${d ? "<b>Кадр " + d.n + " / " + d.total + "</b>" : ""}</section><div class="match">${timer(0)}<div class="stage">${d ? `<div class="turn">${active ? "Ты играешь • " : P ? "Ты наблюдаешь • " : ""}${d.running ? "Отвечает " + e(find(s.picks[d.turn]).name) : "Пауза"}</div><img src="/img/${d.img}" alt="Кадр">${H ? '<div class="answer">Ответ • ' + e(s.answer) + "</div>" : ""}` : `<div class="result">${I("crown")}<p>${r.reason}</p><h1>${r.winner === null ? "Ничья" : teamNames[r.winner] + " +1"}</h1><p>${s.score.join(" : ")}</p></div>`}</div>${timer(1)}</div>
 <section class="bar">${H ? (d ? btn(d.running ? "pause" : "resume", d.running ? "Пауза" : "Продолжить", d.running ? "pause" : "play") + btn("pass", "Пас −3 с", "arrow-right", "", !d.running) + btn("correct", "Верно", "check", "gold", !d.running) : btn("close", "К полю", "arrow-right", "gold")) + undo() + (d ? btn("cancel", "Отменить раунд", "x", "danger") : "") : P && d?.running && s.me === s.picks[d.turn] ? btn("pass", "Пас −3 с", "arrow-right", "gold") : ""}</section>${H && d ? "<footer>Пробел — пауза / продолжить　 Enter — верно　 → — пас　 Ctrl+Z — отменить</footer>" : ""}`;
}
function render() {
  if (P && !state.me) {
    main.innerHTML =
      header() +
      '<form id="join"><div class="brand">ХЗ<span>!</span></div><h1>Вход в игру</h1><input required maxlength="20" placeholder="Ваше имя" autocomplete="off"><button class="gold">Присоединиться</button>' + btn('admin', 'Войти как админ') + '</form>';
    return;
  }
  main.innerHTML = header() + (state.duel || state.result ? match() : board());
}
function openBox(kind, title, html) {
  mode = kind;
  document.body.append($("#toast"));
  modal.innerHTML =
    '<div class="row"><h2>' +
    title +
    "</h2>" +
    btn("exit", "", "x") +
    "</div>" +
    html;
  if (!modal.open) modal.showModal();
}
modal.onclose = () => {
  mode = "";
  document.body.append($("#toast"));
};
function teams() {
  const draft = [0, 1].map((t) => $("#name" + t)?.value ?? state.teamNames[t]);
  const focus = document.activeElement?.id;
  openBox(
    "teams",
    "Команды • " + state.players.length + "/14",
    `<div class="row names">${draft.map((v, t) => `<label class="t${t}">Команда ${t + 1}<input maxlength="24" id="name${t}" value="${e(v)}" ${state.duel ? "disabled" : ""}></label>`).join("")}${btn("teamNames", "Сохранить", "check", "gold", !!state.duel)}</div><p>Число рядом с именем — сыгранные дуэли. Зелёная точка означает, что игрок в сети.</p>${!state.players.length ? btn("qr", "Пригласить игроков", "qr-code", "gold") : ""}
 ${[-1, 0, 1]
   .map(
     (t) =>
       `<h3 class="t${t}">${teamNames[t] || "Без команды"} · ${roster(t).length}</h3>` +
       roster(t)
         .map(
           (p) =>
             `<div class="row person">${dot(p)}<b>${e(p.name)} · ${p.count}</b>${[
               -1, 0, 1,
             ]
               .filter((k) => t !== k)
               .map((k) =>
                 btn(
                   "team:" + p.id + ":" + k,
                   teamNames[k] || "В запас",
                   "",
                   "t" + k,
                   !!state.duel,
                 ),
               )
               .join(
                 "",
               )}${btn("kick:" + p.id, "", "trash-2", "", !!state.duel)}</div>`,
         )
         .join(""),
   )
   .join(
     "",
   )}${state.duel ? "<p>Замены доступны на паузе под таймерами.</p>" : btn("reset", "Новая игра", "refresh-cw")} ${btn("restart", "Полный перезапуск", "refresh-cw", "danger")}`,
  );
  if (focus === "name0" || focus === "name1") $("#" + focus).focus();
}
function qr() {
  let ips = state.ips;
  openBox(
    "qr",
    "Вход в комнату",
    (ips.length
      ? `<center><p>Подключитесь к той же сети Wi-Fi и наведите камеру на код</p><img width="260" src="/qr?i=${ip}"><h2>${ips[ip].url}</h2><select id="ip">${ips.map((x, j) => `<option value="${j}" ${ip === j ? "selected" : ""}>${e(x.name)} • ${x.url}</option>`).join("")}</select><p>Для телевизора откройте ${ips[ip].url}/screen</p></center>`
      : "Подключите ноутбук к Wi-Fi и перезапустите сервер.") +
      (remoteAdmin ? "" : `<hr><h3>Второй админ</h3>
        <p>На другом устройстве отсканируйте QR и выберите «Войти как админ».</p>
        ${state.adminLinked ? btn("revoke", "Отключить админа", "x", "danger")
          : btn("pair", "Показать одноразовый код")}
        <p id="pairCode" aria-live="polite"></p>`),
  );
}
let chosen = [];
function field() {
  chosen = state.board.filter((i) => state.cats[i].n);
  openBox(
    "field",
    "Поле для партии",
    `
 <p>Отметьте от 1 до 20 категорий. Порядок выбора задаёт порядок плиток. Пустые категории можно заполнить в редакторе.</p>
 <div class="row"><input id="filter" placeholder="Поиск по названию">${btn("clear", "Снять все")}${btn("ready", "До 20 готовых")}</div>
 <div class="choices">${state.cats.map((c, i) => `<label data-index="${i}"><input type="checkbox" ${!c.n ? "disabled" : ""}><span>${e(c.name)}</span><small>${c.n ? c.n + " кадр." : "Пусто"}</small><b></b></label>`).join("")}</div>
 <div class="row actions"><b id="total"></b>${btn("editor", "Редактор", "pencil-line")}${btn("apply", "Применить поле", "check", "gold")}</div>`,
  );
  refreshChoices();
}
function refreshChoices() {
  $("#total").textContent = "Выбрано " + chosen.length + " / 20";
  $('[data-a="apply"]').disabled = !chosen.length;
  document.querySelectorAll(".choices label").forEach((el) => {
    const i = +el.dataset.index,
      pos = chosen.indexOf(i);
    el.hidden = !state.cats[i].name
      .toLowerCase()
      .includes($("#filter").value.trim().toLowerCase());
    el.querySelector("input").checked = pos >= 0;
    el.querySelector("b").textContent = pos < 0 ? "" : pos + 1;
  });
}
document.oninput = (ev) => {
  if (ev.target.id === "filter") refreshChoices();
};
function categoryOptions(i) {
  return state.cats.map((x, k) => `<option value="${k}" ${i === k ? "selected" : ""}>${k + 1}. ${e(x.name)} · ${x.n} кадр.</option>`).join("");
}
function editor(i) {
  editIndex = i;
  let c = state.cats[i],
    lock = state.played.includes(i);
  openBox(
    "editor",
    "Редактор категорий",
    `<div class="row"><input id="newCat" maxlength="32" placeholder="Название новой категории">${btn("create", "Создать", "plus", "gold")}</div>
 <div class="row"><b>Библиотека · <span id="libraryCount">${state.cats.length}</span></b>${btn("field", "Выбрать поле", "check")}</div>
 <select id="category">${categoryOptions(i)}</select>${lock ? "<p>Категория сыграна. Редактирование доступно после начала новой игры.</p>" : `<div class="row"><input id="title" maxlength="32" value="${e(c.name)}">${btn("rename", "Сохранить название")}${btn("deleteCategory", "Удалить категорию", "trash-2", "danger")}</div><p>Добавьте одну или несколько картинок. Проверьте ответы под ними.</p><input type="file" id="files" multiple accept="image/jpeg,image/png,image/webp"><div id="pending"></div>`}<section id="cards"></section>`,
  );
  send("cards", { i });
}
function refreshTitle() {
  const c = state.cats[editIndex];
  $("#category").selectedOptions[0].textContent =
    editIndex + 1 + ". " + c.name + " · " + c.n + " кадр.";
}
function showCards(cards) {
  const list = $("#cards");
  const locked = state.played.includes(editIndex);
  const scrollTop = modal.scrollTop;
  const heading = list.querySelector("h3") || document.createElement("h3");
  if (!heading.parentNode) list.prepend(heading);
  heading.textContent = "Картинки • " + cards.length;
  const rows = cards.map(({ id, answer }) => {
    const existing = list.querySelector(`[data-card="${id}"]`);
    if (existing && !locked && existing.querySelector(".photo-file") &&
        !existing.classList.contains("saving")) return existing;
    const row = document.createElement("div");
    row.className = "card-edit";
    row.dataset.card = id;
    row.innerHTML = `<img src="/img/${id}" alt="Фото карточки" loading="lazy">
      <input class="card-answer" maxlength="100" aria-label="Правильный ответ"
        placeholder="Правильный ответ" value="${e(answer)}" ${locked ? "disabled" : ""}>
      ${locked ? "" : `<div class="card-actions">
        <input hidden class="photo-file" type="file" accept="image/jpeg,image/png,image/webp">
        ${btn("photo", "Заменить фото", "upload")}
        ${btn("answer:" + id, "Сохранить", "check", "gold")}
        ${btn("delete:" + id, "", "trash-2")}
      </div>`}`;
    return row;
  });
  // Keep unchanged rows and their unsaved edits mounted.
  const keep = new Set(rows);
  for (const row of list.querySelectorAll(".card-edit")) {
    if (!keep.has(row)) row.remove();
  }
  rows.forEach((row, i) => {
    const current = list.children[i + 1];
    if (current !== row) list.insertBefore(row, current || null);
  });
  modal.scrollTop = scrollTop;
}
async function jpegBytes(file) {
  const img = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
  canvas.width = Math.max(1, Math.floor(img.width * scale));
  canvas.height = Math.max(1, Math.floor(img.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  const bytes = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9),
  );
  if (!bytes) throw Error("Не удалось подготовить фото");
  return bytes;
}
async function saveCard(row) {
  const input = row.querySelector(".card-answer");
  const value = input.value.trim();
  if (!value) return toast("Введите правильный ответ");
  const file = row.querySelector(".photo-file").files[0];
  const data = { i: editIndex, id: row.dataset.card, value, previousAnswer: input.defaultValue };
  busy = true;
  row.classList.add("saving");
  input.disabled = $("#category").disabled = true;
  try {
    if (file) data.bytes = await jpegBytes(file);
    if (row.isConnected && data.i === editIndex && await send("answer", data)) toast("Карточка сохранена");
  } catch {
    toast("Не удалось прочитать фото. Выберите JPG, PNG или WebP.");
  } finally {
    busy = false;
    row.classList.remove("saving");
    input.disabled = false;
    if ($("#category")) $("#category").disabled = false;
  }
}
let files = [];
async function upload() {
  if (busy) return;
  busy = true;
  $("#category").disabled = $("#files").disabled = true;
  const i = editIndex;
  let skipped = 0;
  try {
    for (let [k, f] of files.entries()) {
      let row = $("#pending .file" + k);
      if (!row || row.hidden) continue;
      let value = row.querySelector("input").value.trim();
      if (!value) throw Error("Введите ответ");
      const bytes = await jpegBytes(f);
      if (!row.isConnected || editIndex !== i) return;
      if (!(await send("add", { i, value, bytes }))) {
        if ($("#toast").textContent.includes("уже есть")) {
          row.hidden = true;
          skipped++;
          continue;
        }
        return;
      }
      row.hidden = true;
    }
    $("#pending").innerHTML = "";
    $("#files").value = "";
    toast(skipped ? "Пропущено повторов: " + skipped : "Картинки сохранены");
  } catch (err) {
    toast(err.message);
  } finally {
    busy = false;
    if ($("#files")) $("#category").disabled = $("#files").disabled = false;
  }
}
document.onchange = (ev) => {
  let el = ev.target;
  if (el.matches(".photo-file")) {
    const row = el.closest(".card-edit");
    const preview = row.querySelector("img");
    const file = el.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    preview.loading = "eager";
    preview.onload = preview.onerror = () => URL.revokeObjectURL(url);
    preview.src = url;
    row.querySelector('[data-a="photo"]').textContent = "Выбрать другое";
    return;
  }
  if (el.closest(".choices")) {
    const idx = +el.parentNode.dataset.index;
    if (!el.checked) chosen = chosen.filter((k) => k !== idx);
    else if (chosen.length < 20) chosen.push(idx);
    else toast("На поле помещается 20 категорий");
    return refreshChoices();
  }
  if (el.id === "ip") {
    ip = +el.value;
    qr();
  }
  if (el.id === "category" && !busy) editor(+el.value);
  if (el.id === "difficulty") {
    el.disabled = true;
    return send("difficulty", { value: Number(el.value) }).then((ok) => {
      if (!ok) render();
    });
  }
  if (el.dataset.pick && !el.value) return render();
  if (el.dataset.pick)
    send(state.duel ? "replace" : "pick", {
      t: +el.dataset.pick,
      id: el.value,
    }).then((ok) => {
      if (!ok) render();
    });
  if (el.id === "files" && !busy) {
    files = [...el.files];
    $("#pending").innerHTML =
      files
        .map(
          (f, k) =>
            `<div class="row file${k}"><img width="96" height="62" src="${URL.createObjectURL(f)}"><input maxlength="100" placeholder="Ответ" value="${e(f.name.replace(/\.[^.]+$/, "").slice(0, 100))}"></div>`,
        )
        .join("") + btn("upload", "Добавить все", "upload", "gold");
  }
};
document.onsubmit = async (ev) => {
  ev.preventDefault();
  if (ev.target.id === "adminLogin") {
    try {
      const response = await fetch("/admin", {
        method: "POST",
        headers: { "X-HZ-Code": $("#adminCode").value },
      });
      if (response.ok) location.assign("/admin");
      else toast("Код неверный или устарел. Проверьте код на ноутбуке.");
    } catch {
      toast("Нет связи с сервером");
    }
    return;
  }
  send("join", { value: $("#join input").value });
};
document.onclick = (ev) => {
  const el = ev.target.closest("[data-a]");
  if (!el || busy) return;
  const [op, id, t] = el.dataset.a.split(":"),
    i = +id;
  switch (op) {
    case "admin":
      openBox("admin", "Вход администратора",
        `<p>На ноутбуке ведущего выберите «Пригласить» → «Показать одноразовый код».</p>
        <form class="row" id="adminLogin">
          <input id="adminCode" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required placeholder="6 цифр" aria-label="Одноразовый код">
          <button class="gold">Войти</button>
        </form>`);
      return $("#adminCode").focus();
    case "cancel":
      return confirm("Отменить раунд без начисления очков? Категорию можно будет сыграть снова.") && send(op);
    case "restart":
      return confirm("Полностью перезапустить игру? Все игроки вернутся на вход. Счёт, дуэли и баны сбросятся. Названия команд, поле и библиотека сохранятся.") && send(op);
    case "exit":
      return modal.close();
    case "full":
      return document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
    case "teamNames":
      return send(op, { value: [$("#name0").value, $("#name1").value] }).then(
        (ok) => {
          if (ok) {
            modal.close();
            toast("Названия сохранены");
          }
        },
      );
    case "field":
      return field();
    case "clear":
      chosen = [];
      return refreshChoices();
    case "ready":
      chosen = state.cats.flatMap((c, i) => (c.n ? [i] : [])).slice(0, 20);
      return refreshChoices();
    case "apply":
      if (
        (state.played.length || state.bans.length) &&
        !confirm(
          "Начать новую партию? Счёт, дуэли и баны сбросятся. Игроки, названия команд и библиотека сохранятся.",
        )
      )
        return;
      return send("board", { value: chosen }).then((ok) => {
        if (ok) {
          banMode = false;
          modal.close();
          render();
          toast("Поле сохранено");
        }
      });
    case "create": {
      const name = $("#newCat").value.trim();
      return send(op, { value: name }).then((ok) => {
        if (ok) {
          editor(state.cats.findIndex((c) => c.name === name));
          toast("Категория создана. Добавьте картинки.");
        }
      });
    }
    case "teams":
      return teams();
    case "qr":
      return qr();
    case "editor":
    case "edit":
      return editor(op === "edit" ? state.selected : editIndex);
    case "upload":
      return upload();
    case "deleteCategory": {
      const { name, n } = state.cats[editIndex];
      if (state.board.length === 1 && state.board.includes(editIndex))
        return toast("Сначала добавьте на поле другую категорию");
      if (!confirm(`Удалить категорию «${name}» и все её карточки (${n})? Отменить удаление нельзя.`)) return;
      return send(op, { i: editIndex }).then((ok) => {
        if (ok) toast("Категория удалена");
      });
    }
    case "rename":
      return send(op, { i: editIndex, value: $("#title").value }).then((ok) => {
        if (ok) {
          refreshTitle();
          toast("Название сохранено");
        }
      });
    case "photo":
      return el.closest(".card-edit").querySelector(".photo-file").click();
    case "answer":
      return saveCard(el.closest(".card-edit"));
    case "delete":
      return confirm("Удалить картинку?") && send(op, { i: editIndex, id });
    case "banMode":
      banMode = !banMode;
      return render();
    case "tile":
      if (!banMode && state.bans.includes(i))
        return toast("Категория забанена");
      return send(banMode ? "ban" : "select", { i });
    case "team":
      return send(op, { id, t: +t });
    case "kick":
      return confirm("Удалить игрока из комнаты?") && send(op, { id });
    case "reset":
      if (
        !confirm("Сбросить счёт, дуэли и баны? Составы и картинки сохранятся.")
      )
        return;
      modal.close();
      banMode = false;
      break;
  }
  send(op);
};
modal.oncancel = (ev) => {
  if (busy) ev.preventDefault();
};
document.onkeydown = (ev) => {
  if (
    !H ||
    modal.open ||
    ev.repeat ||
    ev.target.matches("input,select") ||
    !state
  )
    return;
  let d = state.duel,
    op =
      ev.ctrlKey && ev.code === "KeyZ"
        ? "undo"
        : d
          ? ev.code === "Space"
            ? d.running
              ? "pause"
              : "resume"
            : ev.code === "Enter"
              ? "correct"
              : ev.code === "ArrowRight"
                ? "pass"
                : ""
          : ev.code === "KeyS" && state.selected !== null
            ? "start"
            : "";
  if (op) {
    ev.preventDefault();
    send(op);
  }
};
