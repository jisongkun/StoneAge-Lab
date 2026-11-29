// 把 src/ 下的 TypeScript 去掉类型输出为浏览器可用的 JS（Node 自带 stripTypeScriptTypes，无需安装依赖）。
// 只支持可擦除的 TS 语法：不能用 enum、namespace、参数属性。
// 运行：node client/build.mjs   输出到 client/dist/
import { stripTypeScriptTypes } from "node:module";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "src");
const out = join(dirname(fileURLToPath(import.meta.url)), "dist");
const seen = new Set();
const version = Date.now().toString(36); // 模块地址带版本号，避免浏览器用到旧的缓存

function build(rel) {
  if (seen.has(rel)) return;
  seen.add(rel);
  const src = readFileSync(join(root, rel), "utf8");
  const js = stripTypeScriptTypes(src).replace(/(from\s+["'])(\.{1,2}\/[^"']+)\.ts(["'])/g, (_, a, path, b) => {
    build(relative(root, join(dirname(join(root, rel)), path + ".ts")).replaceAll("\\", "/"));
    return `${a}${path}.js?v=${version}${b}`;
  });
  const file = join(out, rel.replace(/\.ts$/, ".js"));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, js);
}

build("main.ts");
build("companion.ts");
const companionPage = fileURLToPath(new URL("companion.html", import.meta.url));
writeFileSync(join(out, "companion.html"), readFileSync(companionPage, "utf8")
  .replace('src="/dist/companion.js"', `src="/dist/companion.js?v=${version}"`));
const htmlPath = join(dirname(fileURLToPath(import.meta.url)), "index.html");
const escapeHTML = text => text.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const title = "石器时代 H5" + (process.env.RELEASE_VERSION ? ` · ${escapeHTML(process.env.RELEASE_VERSION)}` : "");
writeFileSync(htmlPath, readFileSync(htmlPath, "utf8")
  .replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${title}</title>`)
  .replace(/src="dist\/main\.js[^"]*"/, `src="dist/main.js?v=${version}"`));
const releasePath = join(dirname(htmlPath), "release.json");
if (process.env.RELEASE_VERSION) {
  if (!process.env.RELEASE_COMMIT) throw new Error("RELEASE_COMMIT is required for a release build");
  const knowledge = JSON.parse(readFileSync(join(dirname(htmlPath), "knowledge/catalog.json"), "utf8"));
  writeFileSync(releasePath, JSON.stringify({ version: process.env.RELEASE_VERSION, commit: process.env.RELEASE_COMMIT, knowledgeVersion: knowledge.version }) + "\n");
  if (process.env.RELEASE_CAPABILITY_FILE) writeFileSync(process.env.RELEASE_CAPABILITY_FILE, "offline-release\n");
} else {
  rmSync(releasePath, { force: true });
}
console.log(`已构建 ${seen.size} 个文件 → client/dist/：${[...seen].join(", ")}`);
