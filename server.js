const fs = require("node:fs"),
  http = require("node:http"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  QR = require("qrcode");
process.chdir(__dirname);
const port = Number(process.env.PORT || 3210),
  dir = process.env.HZ_DATA || "data",
  file = dir + "/game.json";
fs.mkdirSync(dir, { recursive: true });
const uid = () => crypto.randomBytes(18).toString("hex"),
  names =
    "Флаги|Кино|Рэперы|Спорт|Города|Мультфильмы|Бренды|Животные|Игры|Еда|Сериалы|Аббревиатуры|Автомобили|Звёзды|Профессии|Природа|Технологии|Аниме|Космос|Новый год".split(
      "|",
    );
function demo() {
  const flags = [];
  for (const row of [
    "Франция v BWR",
    "Италия v GWR",
    "Бельгия v KYR",
    "Румыния v BYR",
    "Ирландия v GWO",
    "Германия h KRY",
    "Россия h WBR",
    "Нидерланды h RWD",
    "Венгрия h RWG",
    "Австрия h RWR",
    "Болгария h WGR",
    "Литва h YGR",
    "Эстония h LKW",
    "Армения h RBO",
    "Украина h LY",
    "Польша h WR",
    "Индонезия h RW",
    "Нигерия v GWG",
    "Габон h GYL",
    "Япония h W",
    "Бангладеш h G",
    "Швеция h B",
    "Финляндия h W",
    "Дания h R",
    "Мали v GYR",
    "Йемен h RWK",
  ]) {
    const [answer, d, s] = row.split(" "),
      id = uid() + ".svg";
    let shapes = [...s]
      .map(
        (c, i) =>
          "<rect " +
          (d === "h"
            ? 'y="' +
              (i * 600) / s.length +
              '" height="' +
              600 / s.length +
              '" width="900"'
            : 'x="' +
              (i * 900) / s.length +
              '" width="' +
              900 / s.length +
              '" height="600"') +
          ' fill="#' +
          {
            B: "14389b",
            G: "008452",
            R: "df1935",
            Y: "ffce18",
            W: "ffffff",
            O: "ff8524",
            K: "121212",
            L: "238bdd",
            D: "214488",
          }[c] +
          '"/>',
      )
      .join("");
    if (s.length === 1)
      shapes += ["Япония", "Бангладеш"].includes(answer)
        ? '<circle cx="' +
          (s === "G" ? 404 : 450) +
          '" cy="300" r="180" fill="#db123b"/>'
        : '<path d="M330 0V600M0 300H900" stroke="' +
          { B: "gold", R: "white", W: "#163885" }[s] +
          '" stroke-width="110"/>';
    fs.writeFileSync(
      dir + "/" + id,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 600">' +
        shapes +
        "</svg>",
    );
    flags.push({ answer, id });
  }
  return flags;
}
const fresh = () => ({
  roundSeconds: 60,
  score: [0, 0],
  played: [],
  bans: [],
  counts: {},
  selected: null,
  picks: [null, null],
  duel: null,
  result: null,
});
function initialCategories() {
  const catalog = "library/categories.json";
  if (!fs.existsSync(catalog))
    return names.map((name, i) => ({ name, cards: i ? [] : demo() }));
  const categories = JSON.parse(fs.readFileSync(catalog, "utf8"));
  for (const category of categories) {
    for (const { id } of category.cards) {
      if (!/^[a-f0-9]{36}\.(jpg|svg)$/.test(id)) throw Error("Некорректное имя карточки");
      fs.copyFileSync("library/" + id, dir + "/" + id);
    }
  }
  return categories;
}
let S = fs.existsSync(file)
  ? JSON.parse(fs.readFileSync(file))
  : {
      players: [],
      cats: initialCategories(),
      g: fresh(),
      undo: null,
    };
// Старые сохранения используют номера плиток как индексы категорий.
S.teamNames ??= ["Молния", "Пламя"];
S.board ??= S.cats.slice(0, 20).map((_, i) => i);
function categoryName(value, except = -1) {
  const name = clean(value, 32);
  check(
    !S.cats.some(
      (c, i) => i !== except && c.name.toLowerCase() === name.toLowerCase(),
    ),
    "Такое название уже есть в библиотеке",
  );
  return name;
}
// Прежние сохранения уже включают незавершённую дуэль в счётчики.
for (const snapshot of [S.g, S.undo]) {
  if (!snapshot) continue;
  snapshot.roundSeconds ??= 60;
  const duel = snapshot.duel;
  if (!duel || duel.participants) continue;
  duel.participants = [...new Set([...(duel.used || []), ...snapshot.picks].filter(Boolean))];
  for (const id of duel.participants) {
    if (snapshot.counts[id] > 1) snapshot.counts[id]--;
    else delete snapshot.counts[id];
  }
  delete duel.used;
}
let g = S.g;
if (g.duel) g.duel.running = false;
const save = () => {
  fs.writeFileSync(file + ".tmp", JSON.stringify(S));
  fs.renameSync(file + ".tmp", file);
};
save();
const local = (r) =>
  r.socket.remoteAddress === "127.0.0.1" &&
  ["localhost:" + port, "127.0.0.1:" + port].includes(r.headers.host);
let network = {};
try {
  network = os.networkInterfaces();
} catch {}
if (process.env.HZ_IP)
  network = { WiFi: [{ family: "IPv4", address: process.env.HZ_IP }] };
const ips = Object.entries(network)
  .flatMap(([name, list]) =>
    list
      .filter((x) => x.family === "IPv4" && !x.internal)
      .map((x) => ({ name, url: "http://" + x.address + ":" + port })),
  )
  .sort(
    (a, b) =>
      Number(/virtual|docker|vpn|wsl/i.test(a.name)) -
      Number(/virtual|docker|vpn|wsl/i.test(b.name)),
  );
let pairing = null;
let adminToken = null;
function isAdmin(req) {
  return !!adminToken && req.headers.cookie?.split(/;\s*/).includes("hzAdmin=" + adminToken);
}
function revokeAdmin() {
  adminToken = null;
  pairing = null;
  for (const socket of io.sockets.sockets.values()) {
    if (socket.remoteAdmin) socket.disconnect(true);
  }
}
const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch {
    res.writeHead(400);
    return res.end();
  }
  const p = url.pathname;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Frame-Options", "DENY");
  function send(body, type = "text/plain") {
    res.setHeader("Content-Type", type);
    res.end(body);
  }
  if (p === "/admin" && req.method === "POST") {
    if (req.headers.origin !== "http://" + req.headers.host ||
        !req.headers["x-hz-code"] || !pairing || Date.now() >= pairing.until ||
        pairing.attempts-- <= 0 || req.headers["x-hz-code"] !== pairing.code) {
      res.writeHead(403);
      return res.end();
    }
    revokeAdmin();
    adminToken = uid();
    res.setHeader("Set-Cookie", "hzAdmin=" + adminToken + "; Path=/; HttpOnly; SameSite=Strict");
    sync(false);
    return res.end();
  }
  if (p === "/admin" && !isAdmin(req)) {
    res.writeHead(302, { Location: "/" });
    return res.end();
  }
  if (["/", "/host", "/screen", "/admin"].includes(p) && (p != "/host" || local(req)))
    return send(
      fs.readFileSync("public/index.html"),
      "text/html; charset=utf-8",
    );
  if (p === "/favicon.svg")
    return send(fs.readFileSync("public/favicon.svg"), "image/svg+xml");
  if (["/app.js", "/icons.js", "/style.css"].includes(p))
    return send(
      fs.readFileSync("public" + p),
      p.endsWith("css") ? "text/css" : "application/javascript",
    );
  if (p === "/qr" && ips[url.searchParams.get("i")]?.url)
    return send(
      await QR.toBuffer(ips[url.searchParams.get("i")].url, {
        width: 360,
        margin: 3,
      }),
      "image/png",
    );
  const id = p.slice(5);
  if (
    /^\/img\/[a-f0-9]{36}\.(jpg|svg)$/.test(p) &&
    (local(req) || isAdmin(req) || current()?.id === id) &&
    fs.existsSync(dir + "/" + id)
  )
    return send(
      fs.readFileSync(dir + "/" + id),
      id.endsWith("svg") ? "image/svg+xml" : "image/jpeg",
    );
  res.writeHead(404);
  res.end();
});
const io = new (require("socket.io").Server)(server, {
  transports: ["websocket"],
  maxHttpBufferSize: 4000000,
  pingInterval: 4000,
  pingTimeout: 5000,
  allowRequest: (req, done) =>
    done(null, req.headers.origin === "http://" + req.headers.host),
});
const current = () => g.duel && g.duel.deck[g.duel.index],
  player = (id) => S.players.find((x) => x.id === id),
  online = (id) => [...io.sockets.sockets.values()].some((s) => s.pid === id);
const check = (v, msg = "Действие сейчас недоступно") => {
  if (!v) throw Error(msg);
};
function clean(v, max) {
  check(
    typeof v === "string" && v.trim() && v.trim().length <= max,
    "Проверьте длину текста",
  );
  return v.trim();
}
let stamp = performance.now(),
  rev = 0,
  checkpoint = 0;
function times() {
  let d = g.duel,
    t = d.left.slice();
  if (d.running)
    t[d.turn] = Math.max(0, t[d.turn] - Math.floor(performance.now() - stamp));
  return t;
}
function view(s) {
  const { duel: d, counts, ...rest } = g;
  return {
    ...rest,
    rev,
    ...(s.localHost ? { adminLinked: !!adminToken } : {}),
    me: s.pid,
    players: S.players.map(({ id, name, team }) => ({
      id,
      name,
      team,
      online: online(id),
      count: counts[id] || 0,
    })),
    teamNames: S.teamNames,
    board: S.board,
    cats: s.host
      ? S.cats.map(({ name, cards }) => ({ name, n: cards.length }))
      : Object.fromEntries(S.board.map((i) => [i, { name: S.cats[i].name }])),
    duel: d && {
      left: times(),
      running: d.running,
      turn: d.turn,
      img: current().id,
      previousAnswer: d.deck[d.index - 1]?.answer,
      n: d.index + 1,
      total: d.deck.length,
    },
    ...(s.host ? { answer: current()?.answer, ips, undo: !!S.undo } : {}),
  };
}
function sync(write = true) {
  if (write) {
    save();
    rev++;
  }
  for (let s of io.sockets.sockets.values()) s.emit("state", view(s));
}
function finish(reason) {
  const d = g.duel,
    winner = require("./winner")(d.left);
  for (const id of d.participants) {
    g.counts[id] = (g.counts[id] || 0) + 1;
  }
  if (winner !== null) g.score[winner]++;
  g.result = {
    reason,
    lastAnswer: current().answer,
    winner,
    left: d.left,
    names: g.picks.map((id) => player(id).name),
    cat: g.selected,
  };
  g.played.push(g.selected);
  g.duel = null;
  g.selected = null;
  g.picks = [null, null];
}
function freeze() {
  if (g.duel?.running) {
    g.duel.left = times();
    stamp = performance.now();
  }
}
function expire() {
  if (g.duel?.running && times().includes(0)) {
    freeze();
    S.undo = structuredClone(g);
    S.undo.duel.left[g.duel.turn] = 1000;
    finish("Время вышло");
    sync();
    return true;
  }
}
function remember() {
  S.undo = structuredClone(g);
}
function imageCard(bytes, answer, currentCard) {
  check(
    Buffer.isBuffer(bytes) &&
      bytes.length < 3500000 &&
      bytes[0] === 255 &&
      bytes[1] === 216,
    "Нужен JPEG до 3,5 МБ",
  );
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  if (currentCard?.hash === hash) return { ...currentCard, answer };
  check(
    !S.cats.some((cat) => cat.cards.some((card) => card.hash === hash)),
    "Эта картинка уже есть в игре",
  );
  return { id: uid() + ".jpg", answer, hash };
}
function editCard(cards, id, value, bytes, previousAnswer) {
  const index = cards.findIndex((card) => card.id === id);
  const original = cards[index];
  check(original && (previousAnswer === undefined || original.answer === previousAnswer),
    "Карточка изменилась. Откройте категорию заново.");
  const answer = clean(value, 100);
  const next = bytes === undefined
    ? { ...original, answer }
    : imageCard(bytes, answer, original);
  const changedPhoto = next.id !== original.id;
  const undo = S.undo;
  try {
    if (changedPhoto) fs.writeFileSync(dir + "/" + next.id, bytes);
    cards[index] = next;
    S.undo = null;
    save();
  } catch (error) {
    cards[index] = original;
    S.undo = undo;
    if (changedPhoto) fs.rmSync(dir + "/" + next.id, { force: true });
    throw error;
  }
  if (changedPhoto) {
    fs.unlink(dir + "/" + original.id, (error) => {
      if (error) console.warn("Не удалось удалить прежнее фото", error.message);
    });
  }
  rev++;
  sync(false);
}
function deleteCategory(i) {
  check(Number.isInteger(i) && S.cats[i] && !g.played.includes(i));
  check(!S.board.includes(i) || S.board.length > 1,
    "Сначала добавьте на поле другую категорию");
  const removed = S.cats[i];
  const previous = S;
  const shift = (n) => n > i ? n - 1 : n;
  const remap = (indices) => indices.filter((n) => n !== i).map(shift);
  g = {
    ...g,
    bans: remap(g.bans),
    played: remap(g.played),
    selected: g.selected === i ? null : shift(g.selected),
    result: g.result && { ...g.result, cat: shift(g.result.cat) },
  };
  S = { ...S, g, cats: S.cats.filter((_, n) => n !== i), board: remap(S.board), undo: null };
  try {
    save();
  } catch (error) {
    S = previous;
    g = S.g;
    throw error;
  }
  rev++;
  sync(false);
  const kept = new Set(S.cats.flatMap((cat) => cat.cards.map((card) => card.id)));
  for (const { id } of removed.cards) {
    if (!kept.has(id)) fs.unlink(dir + "/" + id, (error) => {
      if (error) console.warn("Не удалось удалить фото категории", error.message);
    });
  }
}
function act(s, { op, i, id, t, value, version, bytes, previousAnswer }) {
  const d = g.duel,
    c = S.cats[i],
    p = player(id),
    team = t === 0 || t === 1;
  if (op === "join") {
    check(
      !s.host && s.play && !s.pid && S.players.length < 14,
      "В комнате уже 14 игроков",
    );
    const name = clean(value, 20);
    check(
      !S.players.some((x) => x.name.toLowerCase() === name.toLowerCase()),
      "Имя занято",
    );
    const token = uid();
    s.pid = uid();
    S.players.push({ id: s.pid, token, name, team: -1 });
    s.emit("token", token);
    sync();
    return;
  }
  check(
    s.host ||
      (op === "pass" && d?.running && s.pid && s.pid === g.picks[d.turn]),
  );
  if (op === "cards") {
    check(c?.cards);
    s.emit("cards", { i, cards: c.cards });
    return;
  }
  if (op === "pair" || op === "revoke") {
    check(s.localHost);
    if (op === "pair") {
      pairing = {
        code: String(crypto.randomInt(100000, 1000000)),
        until: Date.now() + 120000,
        attempts: 5,
      };
      s.emit("pairCode", pairing.code);
    } else {
      revokeAdmin();
      sync(false);
    }
    return;
  }
  if (["correct", "pass", "pause", "resume", "start", "cancel", "restart",
       "undo", "replace", "reset", "close", "ban", "pick", "select", "difficulty",
       "deleteCategory", "rename", "add", "delete", "answer"].includes(op))
    check(version === rev, "Состояние изменилось, повторите действие");
  if (op === "restart") {
    S.players = [];
    for (const socket of io.sockets.sockets.values()) {
      if (!socket.pid) continue;
      socket.pid = null;
      socket.emit("token", "");
    }
    g = S.g = fresh();
    S.undo = null;
    io.emit("restarted");
  } else if (op === "cancel") {
    check(d);
    g.duel = null;
    g.selected = null;
    g.picks = [null, null];
    S.undo = null;
  } else if (op === "undo") {
    check(S.undo);
    g = S.g = S.undo;
    S.undo = null;
    if (g.duel) g.duel.running = false;
  } else if (d) {
    if (op === "pause" || op === "resume") {
      check(d.running === (op === "pause"));
      if (!d.running)
        check(g.picks.every(online), "Замените отсутствующего игрока");
      freeze();
      d.running = !d.running;
      stamp = performance.now();
    } else if (op === "replace") {
      check(
        !d.running && team && p?.team === t && online(id) && g.picks[t] !== id,
      );
      remember();
      g.picks[t] = id;
      if (!d.participants.includes(id)) d.participants.push(id);
    } else {
      check(d.running && ["pass", "correct"].includes(op));
      freeze();
      remember();
      if (d.left[d.turn] === 0) {
        finish("Время вышло");
        sync();
        return;
      }
      if (op === "pass") d.left[d.turn] = Math.max(0, d.left[d.turn] - 3000);
      else d.turn = 1 - d.turn;
      if (d.index + 1 === d.deck.length) finish("Картинки закончились");
      else if (d.left.includes(0)) finish("Время вышло");
      else d.index++;
    }
  } else if (op === "teamNames") {
    check(Array.isArray(value) && value.length === 2);
    const next = value.map((v) => clean(v, 24));
    check(
      next[0].toLowerCase() !== next[1].toLowerCase(),
      "Названия должны различаться",
    );
    S.teamNames = next;
  } else if (op === "create") {
    S.cats.push({ name: categoryName(value), cards: [] });
  } else if (op === "deleteCategory") {
    return deleteCategory(i);
  } else if (op === "board") {
    check(
      Array.isArray(value) &&
        value.length >= 1 &&
        value.length <= 20 &&
        new Set(value).size === value.length,
      "Выберите от 1 до 20 разных категорий",
    );
    check(
      value.every((i) => Number.isInteger(i) && S.cats[i]?.cards.length),
      "Выберите категории с картинками",
    );
    check(
      version === rev,
      "Состав комнаты изменился. Проверьте выбор и повторите.",
    );
    S.board = value;
    g = S.g = fresh();
    S.undo = null;
  } else if (op === "reset") {
    g = S.g = fresh();
    S.undo = null;
  } else if (op === "team" || op === "kick") {
    check(p && (op === "kick" || team || t === -1));
    if (op === "team" && team)
      check(
        S.players.filter((x) => x.team === t && x !== p).length < 7,
        "В команде уже 7 игроков",
      );
    if (op === "kick") {
      S.players.splice(S.players.indexOf(p), 1);
      for (let a of io.sockets.sockets.values())
        if (a.pid === id) {
          a.pid = null;
          a.emit("token", "");
        }
    } else p.team = t;
    g.picks = g.picks.map((x, k) => (player(x)?.team === k ? x : null));
    S.undo = null;
  } else if (op === "pick") {
    check(team && p?.team === t && online(id));
    remember();
    g.picks[t] = id;
  } else if (op === "close") {
    remember();
    g.result = null;
  } else if (op === "difficulty") {
    check(S.board.includes(g.selected) && [30, 45, 60].includes(value));
    g.roundSeconds = value;
  } else if (op === "start") {
    check(S.board.includes(g.selected));
    const deck = S.cats[g.selected]?.cards.slice();
    check(deck?.length, "Загрузите картинки в редакторе");
    check(
      g.picks.every((x, k) => player(x)?.team === k && online(x)),
      "Выберите двух игроков в сети",
    );
    remember();
    for (let j = deck.length - 1; j; j--) {
      let k = crypto.randomInt(j + 1);
      [deck[j], deck[k]] = [deck[k], deck[j]];
    }
    g.result = null;
    g.duel = {
      deck,
      index: 0,
      left: [g.roundSeconds * 1000, g.roundSeconds * 1000],
      turn: g.played.length % 2,
      running: true,
      participants: g.picks.slice(),
    };
    stamp = performance.now();
  } else {
    check(Number.isInteger(i) && c && !g.played.includes(i));
    if (op === "ban" || op === "select") check(S.board.includes(i));
    if (op === "ban") {
      const banned = g.bans.includes(i);
      check(banned || g.bans.length < 2, "Лимит — два бана");
      remember();
      if (banned) g.bans.splice(g.bans.indexOf(i), 1);
      else {
        g.bans.push(i);
        if (g.selected === i) g.selected = null;
      }
    } else if (op === "select") {
      check(!g.bans.includes(i));
      remember();
      g.selected = i;
      g.result = null;
    } else {
      if (op === "rename") c.name = categoryName(value, i);
      else if (op === "add") {
        const card = imageCard(bytes, clean(value, 100));
        fs.writeFileSync(dir + "/" + card.id, bytes);
        c.cards.push(card);
      } else if (op === "answer") {
        editCard(c.cards, id, value, bytes, previousAnswer);
        s.emit("cards", { i, cards: c.cards });
        return;
      } else {
        const index = c.cards.findIndex((card) => card.id === id);
        check(op === "delete" && index >= 0);
        c.cards.splice(index, 1);
        fs.rmSync(dir + "/" + id, { force: true });
      }
      S.undo = null;
      s.emit("cards", { i, cards: c.cards });
    }
  }
  sync();
}
io.on("connection", (s) => {
  const a = s.handshake.auth;
  s.localHost = a.role === "host" && local(s.request);
  s.remoteAdmin = a.role === "admin" && isAdmin(s.request);
  if (a.role === "admin" && !s.remoteAdmin) return s.disconnect(true);
  s.host = s.localHost || s.remoteAdmin;
  s.play = a.role === "player";
  if (s.play && a.token) s.pid = S.players.find((p) => p.token === a.token)?.id;
  sync(false);
  s.on("action", (data, cb) => {
    try {
      check(!expire());
      act(s, data);
      if (typeof cb === "function") cb();
    } catch (e) {
      if (typeof cb === "function") cb(e.message);
    }
  });
  s.on("disconnect", () => sync(false));
});
let tick = 0;
setInterval(() => {
  if (g.duel?.running && !expire() && ++tick % 4 === 0) {
    io.emit("clock", { rev, left: times() });
    if (performance.now() - checkpoint > 2000) {
      checkpoint = performance.now();
      freeze();
      save();
    }
  }
}, 25);
server.listen(port, "0.0.0.0", () => {
  const url = "http://127.0.0.1:" + port + "/host";
  console.log("HOST", url, ips);
  if (process.platform === "win32" && process.argv.includes("--open"))
    require("child_process").execFile("explorer.exe", [url], () => {});
});
