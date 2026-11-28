import { test } from "node:test";
import { strict as assert } from "node:assert";
import { resolveRuntimeURLs } from "../src/runtime-urls.ts";

const page = (url: string) => new URL(url);
const http = "http://192.168.1.5:8080/game/index.html";
const https = "https://game.local/game/index.html";
const withParams = (base: string, params: Record<string, string>) => {
  const url = page(base);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
};

test("defaults use the deployment's asset and WebSocket endpoints", () => {
  assert.deepEqual(resolveRuntimeURLs(page(http)), { assets: "/assets/", socket: "ws://192.168.1.5:8080/ws" });
  assert.deepEqual(resolveRuntimeURLs(page(https)), { assets: "/assets/", socket: "wss://game.local/ws" });
});

test("same-origin asset directories are normalized for filename concatenation", () => {
  assert.equal(resolveRuntimeURLs(withParams(http, { assets: "../packs" })).assets, "http://192.168.1.5:8080/packs/");
  assert.equal(resolveRuntimeURLs(withParams(http, { assets: "http://192.168.1.5:8080/custom/" })).assets, "http://192.168.1.5:8080/custom/");
});

test("unsafe or malformed asset roots fall back to the default", () => {
  for (const assets of ["", "//192.168.1.5:8080/packs/", "https://evil.example/", "http://192.168.1.5:8081/", "http://user@192.168.1.5:8080/", "javascript:alert(1)", "https://[", " /packs/", "\u0000/packs/", "/packs/?x=1", "/packs/#x", "\\\\evil.example/packs/"]) {
    assert.equal(resolveRuntimeURLs(withParams(http, { assets })).assets, "/assets/", assets);
  }
});

test("WebSocket overrides require debug and remain on the same scheme, host and port", () => {
  assert.equal(resolveRuntimeURLs(withParams(http, { ws: "/debug" })).socket, "ws://192.168.1.5:8080/ws");
  assert.equal(resolveRuntimeURLs(withParams(http, { debug: "", ws: "../debug?room=1" })).socket, "ws://192.168.1.5:8080/debug?room=1");
  assert.equal(resolveRuntimeURLs(withParams(https, { debug: "", ws: "wss://game.local/debug" })).socket, "wss://game.local/debug");
});

test("unsafe or malformed WebSocket overrides fall back to the default", () => {
  for (const ws of ["", "ws://evil.example/ws", "ws://192.168.1.5:8081/ws", "wss://192.168.1.5:8080/ws", "ws://user@192.168.1.5:8080/ws", "http://192.168.1.5:8080/ws", "javascript:alert(1)", "ws://[", " /debug", "\u0000/debug", "/debug#fragment", "\\\\evil.example/ws"]) {
    assert.equal(resolveRuntimeURLs(withParams(http, { debug: "", ws })).socket, "ws://192.168.1.5:8080/ws", ws);
  }
  assert.equal(resolveRuntimeURLs(withParams(https, { debug: "", ws: "ws://game.local/debug" })).socket, "wss://game.local/ws");
});

test("noncanonical absolute URLs with empty user information fall back", () => {
  for (const assets of ["http://@192.168.1.5:8080/packs/", "http:////@192.168.1.5:8080/packs/"]) {
    assert.equal(resolveRuntimeURLs(withParams(http, { assets })).assets, "/assets/", assets);
  }
  for (const ws of ["ws://@192.168.1.5:8080/debug", "ws:////@192.168.1.5:8080/debug", "ws:@192.168.1.5:8080/debug"]) {
    assert.equal(resolveRuntimeURLs(withParams(http, { debug: "", ws })).socket, "ws://192.168.1.5:8080/ws", ws);
  }
});

test("at signs in ordinary relative and absolute paths remain usable", () => {
  assert.equal(resolveRuntimeURLs(withParams(http, { assets: "@packs/icons" })).assets, "http://192.168.1.5:8080/game/@packs/icons/");
  assert.equal(resolveRuntimeURLs(withParams(http, { assets: "http://192.168.1.5:8080/@packs/" })).assets, "http://192.168.1.5:8080/@packs/");
  assert.equal(resolveRuntimeURLs(withParams(http, { debug: "", ws: "/@debug" })).socket, "ws://192.168.1.5:8080/@debug");
});
