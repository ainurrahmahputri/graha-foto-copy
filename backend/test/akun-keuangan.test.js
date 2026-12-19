import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setRepo } from "../src/repositories/index.js";
import { buatRepoMemori } from "./helpers/repo-memori.js";

process.env.BATAS_LOGIN_PER_MENIT = "100";
let server, base;
before(async () => {
  const { default: app } = await import("../src/app.js");
  setRepo(buatRepoMemori());
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());
const kirim = (path, body, id = "3f2b9c1e-7a4d-4e8b-9c2f-1a2b3c4d5e6f") =>
  fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Client-Id": id }, body: JSON.stringify(body) });

test("daftar lalu masuk dari perangkat lain mengembalikan client id yang sama", async () => {
  assert.equal((await kirim("/akun/daftar", { noWa: "081234567890", pin: "123456" })).status, 201);
  const r = await kirim("/akun/masuk", { noWa: "6281234567890", pin: "123456" }, "aaaaaaaa-7a4d-4e8b-9c2f-1a2b3c4d5e6f");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).clientId, "3f2b9c1e-7a4d-4e8b-9c2f-1a2b3c4d5e6f");
});
test("salah PIN 5 kali mengunci akun", async () => {
  for (let i = 0; i < 5; i++) assert.equal((await kirim("/akun/masuk", { noWa: "081234567890", pin: "000000" })).status, 401);
  assert.equal((await kirim("/akun/masuk", { noWa: "081234567890", pin: "123456" })).status, 429);
});
test("pengeluaran hanya untuk admin", async () => {
  assert.ok([401, 503].includes((await fetch(base + "/expenses")).status));
});
