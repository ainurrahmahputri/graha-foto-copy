import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { signJwt, verifyJwt, hashPassword, verifyPassword } from "../src/utils/keamanan.js";
import { buatRepoMemori } from "./helpers/repo-memori.js";
import { setRepo } from "../src/repositories/index.js";
import { validasiToko, bukaSekarang, jamWIB } from "../src/services/toko.js";

const RAHASIA = "rahasia-jwt-untuk-pengujian-minimal-32-karakter";
let server, base;

before(async () => {
  process.env.JWT_SECRET = RAHASIA;
  process.env.ADMIN_USER = "admin";
  process.env.ADMIN_PASSWORD_HASH = hashPassword("password-benar-123");
  process.env.BATAS_LOGIN_PER_MENIT = "5";
  setRepo(buatRepoMemori());
  const { default: app } = await import("../src/app.js");
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

async function api(method, path, { body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

// ---------- utilitas keamanan ----------

test("JWT: valid, dirusak, rahasia salah, kedaluwarsa", () => {
  const t = signJwt({ sub: "admin", peran: "admin" }, RAHASIA, 60);
  assert.equal(verifyJwt(t, RAHASIA).peran, "admin");
  const [h, p, sig] = t.split(".");
  const palsu = Buffer.from(JSON.stringify({ sub: "admin", peran: "admin", exp: 9e9 })).toString("base64url");
  assert.equal(verifyJwt(`${h}.${palsu}.${sig}`, RAHASIA), null, "isi diubah");
  assert.equal(verifyJwt(t, RAHASIA + "x"), null, "rahasia lain");
  assert.equal(verifyJwt(signJwt({ peran: "admin" }, RAHASIA, -1), RAHASIA), null, "kedaluwarsa");
  const none = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  assert.equal(verifyJwt(`${none}.${p}.`, RAHASIA), null, "alg none ditolak");
  assert.equal(verifyJwt("bukan.token", RAHASIA), null);
});

test("password scrypt: benar, salah, dan hash rusak tidak meloloskan apa pun", () => {
  const h = hashPassword("rahasia123");
  assert.match(h, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(h, hashPassword("rahasia123"), "salt acak");
  assert.equal(verifyPassword("rahasia123", h), true);
  assert.equal(verifyPassword("rahasia124", h), false);
  for (const rusak of ["", "scrypt$", h.slice(0, -2), "bcrypt$" + h.slice(7)]) assert.equal(verifyPassword("rahasia123", rusak), false);
});

// ---------- login ----------

test("POST /auth/login: berhasil memberi token yang bisa dipakai di endpoint admin", async () => {
  const r = await api("POST", "/auth/login", { body: { username: "admin", password: "password-benar-123" } });
  assert.equal(r.status, 200);
  assert.equal(r.body.berlakuJam, 12);
  assert.equal((await api("GET", "/orders", { token: r.body.token })).status, 200);
  assert.equal((await api("GET", "/orders", { token: r.body.token + "x" })).status, 401);
  const bukanAdmin = signJwt({ sub: "x", peran: "pelanggan" }, RAHASIA, 60);
  assert.equal((await api("GET", "/orders", { token: bukanAdmin })).status, 401, "token tanpa peran admin ditolak");
});

test("POST /auth/login: salah username/password dan input kosong", async () => {
  for (const body of [{ username: "admin", password: "salah" }, { username: "bukan", password: "password-benar-123" }]) {
    const r = await api("POST", "/auth/login", { body });
    assert.equal(r.status, 401);
    assert.equal(r.body.message, "Username atau password salah.", "pesan sama, tidak membocorkan mana yang salah");
  }
  const kosong = await api("POST", "/auth/login", { body: {} });
  assert.equal(kosong.status, 400);
});

test("POST /auth/login: dibatasi 5 kali per menit per IP (429)", async () => {
  // 3 percobaan sudah dipakai tes sebelumnya; tes ini berjalan setelahnya dalam proses yang sama
  let r;
  for (let i = 0; i < 6; i++) r = await api("POST", "/auth/login", { body: { username: "admin", password: "salah" } });
  assert.equal(r.status, 429);
  assert.match(r.body.message, /Terlalu banyak/);
  assert.ok(Number(r.headers.get("retry-after")) > 0);
});

// ---------- konfigurasi toko ----------

test("toko: validasi data", () => {
  const ok = validasiToko({ name: " Graha Media ", address: "Banda Aceh", wa: "0812-3456-7890", open: "08:00", close: "21:00", mode: "auto" });
  assert.equal(ok.name, "Graha Media");
  for (const [body, pola] of [
    [{ name: "", open: "08:00", close: "21:00" }, /Nama toko/],
    [{ name: "A", open: "8:00", close: "21:00" }, /JJ:MM/],
    [{ name: "A", open: "21:00", close: "08:00" }, /setelah jam buka/],
    [{ name: "A", open: "08:00", close: "21:00", mode: "libur" }, /Mode/],
    [{ name: "A", open: "08:00", close: "21:00", wa: "abc" }, /WhatsApp/],
  ]) assert.throws(() => validasiToko(body), pola);
});

test("toko: status buka mengikuti jam WIB dan mode", () => {
  const t = { open: "08:00", close: "21:00", mode: "auto" };
  assert.equal(jamWIB(new Date("2026-12-15T01:00:00Z")), "08:00");
  assert.equal(bukaSekarang(t, new Date("2026-12-15T00:59:00Z")), false); // 07.59 WIB
  assert.equal(bukaSekarang(t, new Date("2026-12-15T01:00:00Z")), true);  // 08.00 WIB
  assert.equal(bukaSekarang(t, new Date("2026-12-15T14:00:00Z")), false); // 21.00 WIB
  assert.equal(bukaSekarang({ ...t, mode: "open" }, new Date("2026-12-15T20:00:00Z")), true);
  assert.equal(bukaSekarang({ ...t, mode: "closed" }, new Date("2026-12-15T05:00:00Z")), false);
});

test("GET/PUT /config: publik membaca, hanya admin mengubah", async () => {
  const awal = await api("GET", "/config");
  assert.equal(awal.status, 200);
  assert.equal(awal.body.shop.name, "Graha Media Percetakan");
  assert.equal(typeof awal.body.isOpen, "boolean");

  const baru = { name: "Graha Media Percetakan", address: "Banda Aceh", wa: "081234567890", open: "07:30", close: "22:00", mode: "closed" };
  assert.equal((await api("PUT", "/config", { body: baru })).status, 401);
  const token = signJwt({ sub: "admin", peran: "admin" }, RAHASIA, 60);
  const s = await api("PUT", "/config", { body: baru, token });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.equal(s.body.isOpen, false, "mode closed");
  assert.deepEqual((await api("GET", "/config")).body.shop, baru);
  assert.equal((await api("PUT", "/config", { body: { ...baru, open: "25:00" }, token })).status, 400);
});
