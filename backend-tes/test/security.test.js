import test from "node:test";
import assert from "node:assert/strict";
import { signJwt, verifyJwt, hashPassword, verifyPassword, safeEqual } from "../src/security.js";

const S = "rahasia-panjang-rahasia-panjang-123";

test("JWT valid bisa diverifikasi", () => {
  const t = signJwt({ sub: "admin", role: "admin" }, S);
  const p = verifyJwt(t, S);
  assert.equal(p.sub, "admin");
  assert.equal(p.role, "admin");
});

test("JWT ditolak kalau secret beda, diubah, kedaluwarsa, atau sampah", () => {
  const t = signJwt({ role: "admin" }, S);
  assert.equal(verifyJwt(t, S + "x"), null);
  const [h, , s] = t.split(".");
  const fake = Buffer.from(JSON.stringify({ role: "admin", exp: 9999999999 })).toString("base64url");
  assert.equal(verifyJwt(`${h}.${fake}.${s}`, S), null);
  assert.equal(verifyJwt(signJwt({ role: "admin" }, S, -10), S), null);
  assert.equal(verifyJwt("abc", S), null);
  assert.equal(verifyJwt("", S), null);
  assert.equal(verifyJwt(undefined, S), null);
});

test("JWT dengan alg none ditolak", () => {
  const h = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const p = Buffer.from(JSON.stringify({ role: "admin", exp: 9999999999 })).toString("base64url");
  assert.equal(verifyJwt(`${h}.${p}.`, S), null);
});

test("hash password: benar lolos, salah ditolak, hash beda tiap kali", () => {
  const a = hashPassword("passwordku");
  const b = hashPassword("passwordku");
  assert.notEqual(a, b);
  assert.ok(verifyPassword("passwordku", a));
  assert.ok(!verifyPassword("passwordkuu", a));
  assert.ok(!verifyPassword("passwordku", ""));
  assert.ok(!verifyPassword("passwordku", undefined));
  assert.ok(!verifyPassword("passwordku", "scrypt$zz$zz"));
  assert.ok(!verifyPassword("", "scrypt$$"));
  assert.ok(!verifyPassword("apa saja", a.slice(0, -10)), "hash terpotong harus ditolak");
});

test("safeEqual", () => {
  assert.ok(safeEqual("admin", "admin"));
  assert.ok(!safeEqual("admin", "Admin"));
  assert.ok(!safeEqual("a", "aa"));
});
