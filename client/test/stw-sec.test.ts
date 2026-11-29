import assert from "node:assert/strict";
import test from "node:test";

const fixtures = [
  ["58686e785a0f0d5c0f586a45596b556d796f0d5e0f6d", "地图 1\n坐标 2 3\n"],
  ["58686e785a0f0d5c796d56624b767257750e756d795d55", "地图 12\n坐标 2 3\n"],
  ["58686e785a0f0d5f790e0d5d0f586a45596b556d786e756d787e6d775e7a6e62576f0e7658697a420f58727e5948516d787e0d5d790d574845695645797e7577", "地图 2000\n坐标 62 58\n跳转 说明\n延迟 5000\n结束12\n"],
] as const;

test("decodes the SEC radix-64 payload in all three valid padding cases", async () => {
  const {decodeStwSecPayload} = await import("../tools/stw-sec.ts");
  for (const [hex, text] of fixtures) {
    assert.deepEqual(decodeStwSecPayload(Buffer.from(hex, "hex")), {text, encoding: "gb18030", key: 0x31});
  }
});

test("rejects malformed and ambiguous payloads", async () => {
  const {decodeStwSecPayload} = await import("../tools/stw-sec.ts");
  for (const bytes of [Buffer.alloc(0), Buffer.from([0]), Buffer.from([0, 255]), Buffer.from([0, 4])]) {
    assert.throws(() => decodeStwSecPayload(bytes));
  }
});

test("respects an explicitly selected encoding", async () => {
  const {decodeStwSecPayload} = await import("../tools/stw-sec.ts");
  assert.throws(() => decodeStwSecPayload(Buffer.from(fixtures[0][0], "hex"), "utf-8"));
  assert.throws(() => decodeStwSecPayload(Buffer.from(fixtures[0][0], "hex"), "no-such-encoding"));
});

test("rejects noncanonical trailing bits rather than decoding a corrupt payload", async () => {
  const {decodeStwSecPayload} = await import("../tools/stw-sec.ts");
  for (const hex of [
    "58686e785a0f0d5c0f586a45596b556d796f0d5e0f6c",
    "58686e785a0f0d5c796d56624b767257750e756d795d54",
  ]) assert.throws(() => decodeStwSecPayload(Buffer.from(hex, "hex")));
});

test("preserves a DEL character in decoded source for the caller to assess", async () => {
  const {decodeStwSecPayload} = await import("../tools/stw-sec.ts");
  const payload = Buffer.from("ba8a8c9ab8edefbd9becefbfedba88a7bb89b78f9b8cef8f9a9c9aa8edba909cbbaab38f9b9cefbf9befb5aaa78bb4a7ed8f", "hex");
  assert.equal(decodeStwSecPayload(payload).text, "地图 2000\n坐标 20 53\x7f\n延迟 1000\n结束\n");
});
