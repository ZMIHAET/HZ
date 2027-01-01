const assert = require("node:assert/strict"),
  fs = require("fs"),
  os = require("os"),
  path = require("path"),
  { spawn } = require("child_process"),
  { io } = require("socket.io-client"),
  { once } = require("events");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hz-")),
  url = "http://127.0.0.1:34109";
let server,
  clients = [];
async function launch() {
  server = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, HZ_IP: "192.168.1.23", HZ_DATA: dir, PORT: 34109 },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(server.stdout, "data");
}
async function connect(role, token, cookie) {
  const s = io(url, {
    extraHeaders: { Origin: url, ...(cookie ? { Cookie: cookie } : {}) },
    transports: ["websocket"],
    auth: { role, token },
    forceNew: true,
    reconnection: false,
  });
  clients.push(s);
  s.on("state", (state) => {
    s.st = state;
    if (role !== "host" && role !== "admin") {
      assert(!("answer" in (state.duel || {})));
      assert(!("answer" in state));
      assert(!JSON.stringify(state).includes('"deck"'));
    }
  });
  s.on("token", (v) => (s.token = s.auth.token = v));
  s.do = async (op, data = {}, fail = false) => {
    const err = await s
      .timeout(3000)
      .emitWithAck("action", { op, version: s.st.rev, ...data });
    assert.equal(!!err, fail, op + " " + err);
  };
  await Promise.race([
    once(s, "state"),
    once(s, "connect_error").then(([e]) => {
      throw e;
    }),
  ]);
  return s;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function test() {
  assert.equal(require("./winner")([31000, 31000]), null);
  assert.equal(require("./winner")([31001, 31000]), 0);
  assert.equal(require("./winner")([0, 5]), 1);

  await launch();
  const icon = await fetch(url + "/favicon.svg");
  assert.equal(icon.headers.get("content-type"), "image/svg+xml");
  assert.match(await icon.text(), /<svg/);
  assert.match(await (await fetch(url + "/screen")).text(), /<title>ХЗ<\/title>/);
  const h = await connect("host"),
    watch = await connect("screen"),
    ps = await Promise.all(Array.from({ length: 14 }, () => connect("player")));
  await Promise.all(ps.map((p, i) => p.do("join", { value: "Игрок " + i })));
  await wait(100);
  assert.equal(h.st.players.length, 14);
  assert(h.st.players.every((p) => p.online));
  assert.equal(watch.st.players.length, 14);
  const extra = await connect("player");
  await extra.do("join", { value: "лишний" }, true);
  extra.close();
  for (let [k, p] of ps.entries())
    await h.do("team", { id: p.st.me, t: k % 2 });
  await h.do("team", { id: ps[0].st.me, t: 1 }, true);
  console.log("14 players + host + screen OK, 7+7 limits OK");
  for (let i of [1, 2]) await h.do("ban", { i });
  await h.do("ban", { i: 3 }, true);
  await h.do("select", { i: 2 }, true);
  await h.do("ban", { i: 2 });
  await h.do("select", { i: 0 });
  for (let t of [0, 1]) await h.do("pick", { t, id: ps[t].st.me });
  await h.do("start");
  assert.equal(h.st.roundSeconds, 60);
  assert.equal(h.st.duel.total, 30);
  await wait(650);
  assert(h.st.answer);
  await h.do("ban", { i: 0 }, true);
  await ps[1].do("pass", {}, true);
  assert.equal(watch.st.duel.previousAnswer, undefined);
  const passedAnswer = h.st.answer;
  await ps[0].do("pass");
  await wait(80);
  assert.equal(watch.st.duel.previousAnswer, passedAnswer);
  assert.equal(ps[1].st.duel.previousAnswer, passedAnswer);
  assert(h.st.duel.left[0] < 57000);
  assert.equal(h.st.duel.left[1], 60000);
  const correctAnswer = h.st.answer;
  await h.do("correct");
  assert.equal(h.st.duel.turn, 1);
  assert.equal(h.st.duel.previousAnswer, correctAnswer);
  await h.do("pause");
  let id = ps[1].st.me,
    token = ps[1].token;
  ps[1].close();
  await wait(80);
  await h.do("replace", { id: ps[3].st.me, t: 1 });
  ps[1] = await connect("player", token);
  assert.equal(ps[1].st.me, id);
  await h.do("resume");
  const imgs = new Set();
  let finalAnswer;
  while (h.st.duel) {
    finalAnswer = h.st.answer;
    let d = h.st.duel;
    assert(!imgs.has(d.img));
    imgs.add(d.img);
    await h.do(d.n === d.total || d.n === 3 ? "pass" : "correct");
  }
  assert.equal(imgs.size, 28);
  assert.equal(h.st.result.reason, "Картинки закончились");
  assert.equal(h.st.result.winner, 0);
  await wait(100);
  assert.deepEqual(watch.st.score, [1, 0]);
  assert.equal(watch.st.result.lastAnswer, finalAnswer);
  assert.equal(ps[8].st.result.lastAnswer, finalAnswer);
  assert.deepEqual(ps[8].st.score, [1, 0]);
  await h.do("ban", { i: 0 }, true);
  await h.do("undo");
  assert(!h.st.duel.running);
  assert.deepEqual(h.st.score, [0, 0]);
  assert(h.st.players.every((p) => p.count === 0));
  await h.do("resume");
  await h.do("correct");
  assert.equal(h.st.result.winner, 1);
  const counts = (state) => Object.fromEntries(state.players.map((p) => [p.id, p.count]));
  const expected = Object.fromEntries(ps.map((p, index) => [
    p.st.me, [0, 1, 3].includes(index) ? 1 : 0,
  ]));
  assert.deepEqual(counts(h.st), expected);
  await h.do("select", { i: 2 });
  const pair = [ps[0], ps[5]];
  for (const [t, p] of pair.entries()) await h.do("pick", { t, id: p.st.me });
  await ps[0].do("difficulty", { value: 30 }, true);
  await h.do("difficulty", { value: 10 }, true);
  await h.do("difficulty", { value: 45 });
  await h.do("start");
  assert.equal(h.st.duel.left[0], 45000);
  assert(h.st.duel.left[1] > 44000 && h.st.duel.left[1] <= 45000);
  await h.do("difficulty", { value: 60 }, true);
  assert.deepEqual(counts(h.st), expected);
  for (const p of pair) {
    const playerId = p.st.me;
    const offline = once(h, "state");
    const restored = once(p, "state");
    p.io.reconnectionDelay(50).reconnection(true);
    p.io.engine.close();
    const [disconnected] = await offline;
    assert(!disconnected.players.find((x) => x.id === playerId).online);
    assert.deepEqual(counts(disconnected), expected);
    const [connected] = await restored;
    p.io.reconnection(false);
    assert.equal(connected.me, playerId);
    assert.equal(connected.roundSeconds, 45);
    assert.deepEqual(counts(connected), expected);
    assert.deepEqual(connected.picks, pair.map((x) => x.st.me));
  }
  while (h.st.duel) await h.do("pass");
  for (const p of pair) expected[p.st.me]++;
  assert.deepEqual(counts(h.st), expected);
  console.log("Automatic reconnect with unequal personal counts OK");
  console.log(
    "Ban, timers, pass, substitution, reconnect, exhaustion, scoring, undo OK",
  );
  await h.do("reset");
  await h.do("select", { i: 0 });
  for (let t of [0, 1]) await h.do("pick", { t, id: ps[t].st.me });
  await h.do("start");
  for (let i = 0; i < 20 && h.st.duel; i++) await h.do("pass");
  assert.equal(h.st.result.reason, "Время вышло");
  server.kill();
  await once(server, "exit");
  await launch();
  const h2 = await connect("host");
  assert.deepEqual(h2.st.score, [0, 1]);
  assert.equal(h2.st.players.length, 14);
  console.log("Timeout and persistence OK");
  const screen = await connect("screen");
  assert.deepEqual(h2.st.cats.slice(20), [
    { name: "Одежда", n: 30 },
    { name: "Достопримечательности", n: 30 },
  ]);
  await screen.do("deleteCategory", { i: 20 }, true);
  await h2.do("deleteCategory", { i: 0 }, true);
  await h2.do("deleteCategory", { i: 20, version: -1 }, true);
  await h2.do("deleteCategory", { i: 20 });
  assert.equal(h2.st.cats[20].name, "Достопримечательности");
  await h2.do("deleteCategory", { i: 20 });
  assert.deepEqual(h2.st.score, [0, 1]);
  await screen.do("create", { value: "test" }, true);
  await h2.do("teamNames", { value: ["A", "a"] }, true);
  await h2.do("teamNames", { value: ["Север", "Юг"] });
  await h2.do("create", { value: "Своя категория" });
  await h2.do("create", { value: "Своя категория" }, true);
  await h2.do("board", { value: [20] }, true);
  await h2.do("add", {
    i: 20,
    bytes: Buffer.from([255, 216, 255, 217]),
    value: "Секрет",
  });
  async function cardsOf(host, i) {
    const result = once(host, "cards");
    await host.do("cards", { i });
    return (await result)[0].cards;
  }
  const flags = await cardsOf(h2, 0);
  const original = flags[1];
  const edit = { i: 0, id: original.id, value: "Новый ответ", previousAnswer: original.answer };
  await h2.do("answer", edit, true);
  await h2.do("reset");
  await h2.do("answer", { ...edit, bytes: Buffer.from([255, 216, 255, 217]) }, true);
  assert.deepEqual(await cardsOf(h2, 0), flags);
  const bytes = Buffer.from([255, 216, 1, 255, 217]);
  await h2.do("answer", { ...edit, bytes });
  const edited = await cardsOf(h2, 0);
  assert.equal(edited.length, flags.length);
  assert.equal(edited[1].answer, edit.value);
  assert.notEqual(edited[1].id, original.id);
  assert.deepEqual(fs.readFileSync(path.join(dir, edited[1].id)), bytes);
  await h2.do("answer", edit, true);
  await h2.do("answer", { i: 0, id: edited[1].id, value: "Правка" });
  await h2.do("answer", { ...edit, id: edited[1].id, previousAnswer: edit.value }, true);
  await h2.do("board", { value: [0, 0] }, true);
  await h2.do("board", { value: [] }, true);
  await h2.do(
    "board",
    { value: Array.from({ length: 21 }, (_, i) => i) },
    true,
  );
  await h2.do("board", { value: [20, 0] });
  await h2.do("select", { i: 1 }, true);
  await h2.do("ban", { i: 1 }, true);
  await h2.do("select", { i: 20 });
  await wait(100);
  assert.deepEqual(screen.st.board, [20, 0]);
  assert.deepEqual(screen.st.teamNames, ["Север", "Юг"]);
  assert(!JSON.stringify(screen.st).includes("Секрет"));
  assert(!screen.st.cats[1]);
  assert.deepEqual(screen.st.score, [0, 0]);
  await h2.do("reset");
  server.kill();
  await once(server, "exit");
  await launch();
  const host3 = await connect("host");
  const saved = await cardsOf(host3, 0);
  assert.equal(saved[1].answer, "Правка");
  assert.equal(saved[1].id, edited[1].id);
  assert(!fs.existsSync(path.join(dir, original.id)));
  console.log("Photo and answer editing, duplicate rejection and persistence OK");
  assert.deepEqual(host3.st.board, [20, 0]);
  assert.deepEqual(host3.st.teamNames, ["Север", "Юг"]);
  assert.equal(host3.st.cats[20].n, 1);
  console.log("Team names, custom library, board order, access and restart OK");
  const first = await connect("player", ps[0].token);
  const second = await connect("player", token);
  const replacement = await connect("player", ps[2].token);
  await first.do("pair", {}, true);
  const pin = once(host3, "pairCode");
  await host3.do("pair");
  const [code] = await pin;
  const login = (value) => fetch(url + "/admin", {
    method: "POST",
    headers: { Origin: url, "X-HZ-Code": value },
  });
  assert.equal((await login("000000")).status, 403);
  const response = await login(code);
  assert.equal(response.status, 200);
  assert.equal((await login(code)).status, 403);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  const admin = await connect("admin", null, cookie);
  await admin.do("pair", {}, true);
  await admin.do("ban", { i: 20 });
  await admin.do("select", { i: 0 });
  await admin.do("pick", { t: 0, id: first.st.me });
  await admin.do("pick", { t: 1, id: second.st.me });
  const updated = once(host3, "state");
  await admin.do("difficulty", { value: 30 });
  assert.equal((await updated)[0].roundSeconds, 30);
  await admin.do("start");
  await admin.do("deleteCategory", { i: 20 }, true);
  assert.equal(admin.st.duel.left[1], 30000);
  assert(admin.st.duel.left[0] <= 30000);
  assert(admin.st.answer);
  const version = admin.st.rev;
  await admin.do("correct");
  await admin.do("cancel", { version }, true);
  await admin.do("pause");
  await admin.do("difficulty", { value: 45 }, true);
  await admin.do("replace", { t: 0, id: replacement.st.me });
  await first.do("cancel", {}, true);
  await admin.do("cancel");
  assert.equal(admin.st.duel, null);
  assert(admin.st.players.every(p => p.count === 0));
  assert.deepEqual(admin.st.bans, [20]);
  assert.deepEqual(admin.st.played, []);
  await admin.do("select", { i: 0 });
  await admin.do("pick", { t: 0, id: first.st.me });
  await admin.do("pick", { t: 1, id: second.st.me });
  await admin.do("start");
  await admin.do("restart");
  await wait(100);
  assert.equal(first.st.me, null);
  assert.equal(first.token, "");
  assert.equal(host3.st.players.length, 0);
  assert.equal(host3.st.duel, null);
  assert.deepEqual(host3.st.bans, []);
  assert.deepEqual(host3.st.board, [20, 0]);
  assert.equal(host3.st.cats[20].n, 1);
  await first.do("join", { value: "Игрок 0" });
  const disconnected = once(admin, "disconnect");
  await host3.do("revoke");
  await disconnected;
  assert.equal((await fetch(url + "/admin", {
    headers: { Cookie: cookie }, redirect: "manual",
  })).status, 302);
  console.log("Admin pairing, shared controls, cancel, restart and revoke OK");
  await host3.do("ban", { i: 20 });
  await host3.do("select", { i: 0 });
  await host3.do("deleteCategory", { i: 1 });
  assert.deepEqual(host3.st.board, [19, 0]);
  assert.deepEqual(host3.st.bans, [19]);
  assert.equal(host3.st.selected, 0);
  await host3.do("deleteCategory", { i: 0 });
  assert.deepEqual(host3.st.board, [18]);
  assert.deepEqual(host3.st.bans, [18]);
  assert.equal(host3.st.selected, null);
  assert.equal(host3.st.undo, false);
  await host3.do("deleteCategory", { i: 18 }, true);
  const savedGame = JSON.parse(fs.readFileSync(path.join(dir, "game.json")));
  assert.equal(savedGame.cats[18].name, "Своя категория");
  assert.deepEqual(savedGame.board, [18]);
  console.log("Category deletion, permissions, board indices and persistence OK");
}
const timeout = setTimeout(() => {
  server?.kill();
  process.exit(1);
}, 30000);
test()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    clearTimeout(timeout);
    clients.forEach((s) => s.close());
    server?.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  });
