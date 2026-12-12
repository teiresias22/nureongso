// 실행: node web/src/lib/letter.check.mjs  (Node 24 가 .ts 를 그대로 읽는다. 22 는 --experimental-strip-types)
import assert from "node:assert";
import { parseLetter } from "./letter.ts";

const form = (o) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

assert.deepStrictEqual(parseLetter(form({ email: " Me@Example.COM ", agree: "yes" })), { ok: true, email: "me@example.com" });
// 봇 칸이 차 있으면 봇
assert.deepStrictEqual(parseLetter(form({ email: "a@example.com", agree: "yes", website: "x" })), { ok: false, why: "bot" });
// 동의가 없으면 받지 않는다
assert.deepStrictEqual(parseLetter(form({ email: "a@example.com" })), { ok: false, why: "consent" });
assert.deepStrictEqual(parseLetter(form({ email: "a@example.com", agree: "on" })), { ok: false, why: "consent" });
// 주소 모양
for (const email of ["", "a", "a@b", "a b@c.d", `${"x".repeat(250)}@e.com`]) {
  assert.deepStrictEqual(parseLetter(form({ email, agree: "yes" })), { ok: false, why: "invalid" }, email);
}
console.log("letter.check ok");
