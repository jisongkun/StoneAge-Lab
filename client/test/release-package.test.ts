import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, cpSync, readFileSync, readdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "../..");

function packageRelease(temp) {
  const workflow = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  const block = workflow.match(/      - name: 打包\n[\s\S]*?        run: \|\n([\s\S]*?)(?=\n      - uses:)/)?.[1];
  assert.ok(block, "release packaging step exists");
  const script = block.replace(/^ {10}/gm, "").replaceAll("${{ matrix.target }}", "linux-amd64");
  execFileSync("bash", ["-e", "-c", script], { cwd: temp, env: { ...process.env, VER: "v1.2.3", SUFFIX: "", RELEASE_CAPABILITY_FILE: join(temp, "release-capable") }, stdio: "pipe" });
}

test("older builds without offline capability still produce their original archive", () => {
  const temp = mkdtempSync(join(tmpdir(), "stoneage-legacy-release-"));
  try {
    mkdirSync(join(temp, "client/dist"), { recursive: true });
    mkdirSync(join(temp, "bin"));
    mkdirSync(join(temp, "gamedata"));
    for (const path of ["client/index.html", "client/dist/main.js", "bin/saserver", "gamedata/fixture", "config.yaml", "README.md"]) writeFileSync(join(temp, path), path);
    packageRelease(temp);
    const unpack = join(temp, "unpacked");
    execFileSync("unzip", ["-q", join(temp, "dist/saserver-v1.2.3-linux-amd64.zip"), "-d", unpack]);
    const client = join(unpack, "saserver-v1.2.3-linux-amd64/client");
    assert.ok(existsSync(join(client, "index.html")));
    assert.ok(existsSync(join(client, "dist/main.js")));
    assert.equal(existsSync(join(client, "release.json")), false);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test("release workflow produces an offline archive with matching version and knowledge files", () => {
  const temp = mkdtempSync(join(tmpdir(), "stoneage-release-"));
  try {
    for (const path of ["client/src", "client/knowledge"]) cpSync(join(root, path), join(temp, path), { recursive: true });
    for (const path of ["client/build.mjs", "client/index.html", "client/companion.html", "config.yaml", "README.md"]) {
      mkdirSync(join(temp, path, ".."), { recursive: true });
      cpSync(join(root, path), join(temp, path));
    }
    mkdirSync(join(temp, "bin"), { recursive: true });
    mkdirSync(join(temp, "gamedata"), { recursive: true });
    writeFileSync(join(temp, "bin/saserver"), "test binary");
    writeFileSync(join(temp, "gamedata/fixture"), "game data");
    execFileSync(process.execPath, ["client/build.mjs"], {
      cwd: temp, env: { ...process.env, RELEASE_VERSION: "v1.2.3", RELEASE_COMMIT: "abc1234", RELEASE_CAPABILITY_FILE: join(temp, "release-capable") }, stdio: "pipe",
    });
    packageRelease(temp);
    const unpack = join(temp, "unpacked");
    execFileSync("unzip", ["-q", join(temp, "dist/saserver-v1.2.3-linux-amd64.zip"), "-d", unpack]);
    const client = join(unpack, "saserver-v1.2.3-linux-amd64/client");
    const required = ["index.html", "dist/main.js", "dist/companion.html", "dist/companion.js", "release.json", "knowledge/catalog.json", "knowledge/coverage.json"];
    assert.deepEqual(required.filter(path => !existsSync(join(client, path))), [], "archive must include offline files");
    assert.match(readFileSync(join(client, "index.html"), "utf8"), /<title>石器时代 H5 · v1\.2\.3<\/title>/);
    assert.deepEqual(JSON.parse(readFileSync(join(client, "release.json"), "utf8")), {
      version: "v1.2.3", commit: "abc1234", knowledgeVersion: JSON.parse(readFileSync(join(root, "client/knowledge/catalog.json"), "utf8")).version,
    });
    for (const file of ["catalog.json", "coverage.json"]) assert.deepEqual(readFileSync(join(client, "knowledge", file)), readFileSync(join(root, "client/knowledge", file)));
    assert.deepEqual(readdirSync(join(client, "knowledge")).sort(), ["catalog.json", "coverage.json"]);
    for (const path of ["release.json", "knowledge/catalog.json", "knowledge/coverage.json"]) {
      const file = join(temp, "client", path);
      const contents = readFileSync(file);
      rmSync(file);
      assert.throws(() => packageRelease(temp), `missing ${path} must fail`);
      writeFileSync(file, contents);
    }
    for (const path of ["release.json", "knowledge/catalog.json", "knowledge/coverage.json"]) rmSync(join(temp, "client", path));
    assert.throws(() => packageRelease(temp), "a release-capable build must fail even when all offline files are missing");
    const env = { ...process.env };
    delete env.RELEASE_VERSION;
    delete env.RELEASE_COMMIT;
    execFileSync(process.execPath, ["client/build.mjs"], { cwd: temp, env, stdio: "pipe" });
    assert.equal(existsSync(join(temp, "client/release.json")), false, "development builds must not retain stale release metadata");
    assert.match(readFileSync(join(temp, "client/index.html"), "utf8"), /<title>石器时代 H5<\/title>/);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test("release version is escaped in the game title without changing its manifest value", () => {
  const temp = mkdtempSync(join(tmpdir(), "stoneage-release-title-"));
  try {
    for (const path of ["client/src", "client/knowledge"]) cpSync(join(root, path), join(temp, path), { recursive: true });
    for (const path of ["client/build.mjs", "client/index.html", "client/companion.html"]) cpSync(join(root, path), join(temp, path));
    const release = `v1</title><script>alert("x")</script>&'`;
    execFileSync(process.execPath, ["client/build.mjs"], { cwd: temp, env: { ...process.env, RELEASE_VERSION: release, RELEASE_COMMIT: "abc1234" }, stdio: "pipe" });
    const html = readFileSync(join(temp, "client/index.html"), "utf8");
    assert.ok(html.includes("<title>石器时代 H5 · v1&lt;/title&gt;&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&#39;</title>"));
    assert.equal(JSON.parse(readFileSync(join(temp, "client/release.json"), "utf8")).version, release);
  } finally { rmSync(temp, { recursive: true, force: true }); }
});

test("admin shows same-origin release version and remains usable without a manifest", async () => {
  const source = readFileSync(join(root, "server/cmd/saserver/admin/settings.js"), "utf8");
  const html = readFileSync(join(root, "server/cmd/saserver/admin/index.html"), "utf8");
  assert.match(html, /id="release-version"[^>]*hidden/);
  for (const present of [true, false, "offline"]) {
    const elements = new Map();
    const requests = [];
    const document = { title: "服务端设置 · StoneAge Lab", querySelector(selector) { if (!elements.has(selector)) elements.set(selector, { hidden: true, dataset: {}, addEventListener() {} }); return elements.get(selector); } };
    const fetch = async url => {
      requests.push(url);
      if (url === "/release.json") {
        if (present === "offline") throw new Error("offline");
        return present ? { ok: true, json: async () => ({ version: "v1.2.3", commit: "abc1234", knowledgeVersion: 1 }) } : { ok: false };
      }
      return { ok: false };
    };
    vm.runInNewContext(source, { document, fetch });
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(requests.includes("/release.json"));
    assert.ok(requests.includes("api/config"));
    const version = elements.get("#release-version");
    assert.ok(version);
    if (present === true) {
      assert.equal(version.hidden, false);
      assert.match(version.textContent, /v1\.2\.3/);
      assert.match(document.title, /v1\.2\.3/);
    } else {
      assert.equal(version.hidden, true);
      assert.equal(document.title, "服务端设置 · StoneAge Lab");
    }
  }
});
