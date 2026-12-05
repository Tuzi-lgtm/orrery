import assert from "node:assert/strict";
import test from "node:test";
import {
  brokerCallbackPath,
  legacyAccountSubject,
  toCoreCallbackRequest,
} from "./broker-callback.ts";

test("brokerCallbackPath keeps the 1.6 genericOAuth path", () => {
  assert.equal(brokerCallbackPath("grok-google"), "/oauth2/callback/grok-google");
});

test("the broker callback is rewritten onto the core route, query kept", async () => {
  const req = new Request(
    "https://app.example/api/auth/oauth2/callback/grok-x?code=abc&state=xyz",
    { headers: { cookie: "a=1" } },
  );
  const out = await toCoreCallbackRequest(req, "/api/auth");
  assert.ok(out);
  assert.equal(out.url, "https://app.example/api/auth/callback/grok-x?code=abc&state=xyz");
  assert.equal(out.headers.get("cookie"), "a=1");
  assert.equal(out.method, "GET");
});

test("a form_post callback keeps its body", async () => {
  const req = new Request("http://localhost:8080/api/auth/oauth2/callback/grok-google", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "code=abc&state=xyz",
  });
  const out = await toCoreCallbackRequest(req, "/api/auth/");
  assert.ok(out);
  assert.equal(new URL(out.url).pathname, "/api/auth/callback/grok-google");
  assert.equal(await out.text(), "code=abc&state=xyz");
});

test("other paths are left alone", async () => {
  for (const path of [
    "/api/auth/get-session",
    "/api/auth/callback/grok-google",
    "/api/auth/oauth2/callback/",
    "/api/auth/oauth2/callback/a/b",
    "/other/oauth2/callback/grok-google",
  ]) {
    assert.equal(
      await toCoreCallbackRequest(new Request(`http://h${path}`), "/api/auth"),
      null,
      path,
    );
  }
});

test("legacyAccountSubject matches 1.6: id, else sub", () => {
  assert.equal(legacyAccountSubject({ id: "u1", sub: "s1" }), "u1");
  assert.equal(legacyAccountSubject({ sub: "s1" }), "s1");
  assert.equal(legacyAccountSubject({ id: "", sub: "s1" }), "s1");
  assert.equal(legacyAccountSubject({ id: null, sub: 42 }), 42);
  assert.equal(legacyAccountSubject({}), "");
});
