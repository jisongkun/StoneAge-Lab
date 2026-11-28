const rule = (key, title, type = "integer", hint = "", min = 0, max) =>
  ({ key: "rules." + key, title, type, hint, min, max });

const sections = [
  ["battle", "战斗与移动", [
    rule("battleSpeed", "战斗演出倍率", "number", "1 为原速", 0.25),
    rule("walkSpeed", "走路速度倍率", "number", "1 为原速", 0.25, 4),
    rule("expRate", "战斗经验倍率", "number"),
    rule("dropRate", "战利品几率倍率", "number"),
    rule("encounterRate", "遇敌几率倍率", "number", "0 为关闭遇敌"),
    rule("turnTime", "回合时限（秒）", "integer", "", 5, 300),
    rule("enemyGuardRate", "敌方防御几率倍率", "number", "1 为原版几率", 0, 1),
    rule("petDeathLoss", "宠物倒下损失的成长级数", "number", "", 0, 10),
    rule("levelUpPoints", "每级可分配点数"),
    rule("busStep", "巴士与飞机步长（毫秒）", "integer", "数值越小，移动越快", 100, 2000),
    rule("shareExp", "人物、出战宠物和骑宠共享经验", "boolean"),
    rule("noEscapeFloors", "禁止逃跑的楼层", "integers", "每行一个楼层 ID，也可用逗号分隔"),
  ]],
  ["economy", "物品与家族", [
    rule("groundItem", "地面道具保留（秒）", "integer", "", 1),
    rule("groundPet", "地面宠物保留（秒）", "integer", "", 1),
    rule("groundGold", "地面石币保留（秒）", "integer", "", 1),
    rule("familyFee", "成立家族手续费"),
    rule("vendorTax", "摆摊税率（%）", "integer", "", 0, 100),
  ]],
  ["chat", "聊天频道", [
    rule("worldTrans", "世界频道转生要求"),
    rule("worldLevel", "世界频道等级要求"),
    rule("worldFame", "世界频道每句扣除声望", "integer", "内部值，100 为显示的 1 点"),
    rule("allServTrans", "星球频道转生要求"),
    rule("allServLevel", "星球频道等级要求"),
    rule("allServFame", "星球频道每句扣除声望", "integer", "内部值，100 为显示的 1 点"),
  ]],
  ["access", "账号与线路", [
    { key: "maxChars", title: "每账号角色位", type: "integer", min: 1, max: 8 },
    { key: "gms", title: "GM 账号", type: "list", hint: "每行一个游戏登录账号" },
  ]],
  ["runtime", "网络与文件", [
    { key: "addr", title: "游戏进程监听地址", hint: "如 0.0.0.0:8800，管理页入口地址固定", required: true },
    { key: "log", title: "日志级别", options: ["debug", "info", "warn", "error"] },
    { key: "data", title: "游戏数据目录", required: true },
    { key: "db", title: "SQLite 存档路径", hint: "切换路径会切换存档", required: true },
    { key: "assets", title: "网页资源目录", required: true },
    { key: "client", title: "客户端目录", required: true },
    { key: "tlsCert", title: "游戏进程 TLS 证书路径" },
    { key: "tlsKey", title: "游戏进程 TLS 私钥路径", hint: "与证书路径一并填写" },
    { key: "origins", title: "额外 WebSocket 来源", type: "list", hint: "每行一个来源规则，留空仅允许同源" },
  ]],
];

const form = document.querySelector("#settings");
const fields = document.querySelector("#fields");
const menu = document.querySelector("#sections");
const online = document.querySelector("#online");
const message = document.querySelector("#message");
const loading = document.querySelector("#loading");
const applyButton = document.querySelector("#apply");
const reloadButton = document.querySelector("#reload");
const warnings = document.querySelector("#warnings");
const releaseVersion = document.querySelector("#release-version");

fetch("/release.json", { cache: "no-store" }).then(response => {
  if (!response.ok) return null;
  return response.json();
}).then(release => {
  if (typeof release?.version !== "string" || !release.version) return;
  releaseVersion.textContent = `版本 ${release.version}`;
  releaseVersion.hidden = false;
  document.title = `${document.title} · ${release.version}`;
}).catch(() => {});

let snapshot;
let initialDraft;
let controls = new Map();
let groupList;
let busy = false;

function element(tag, options = {}, ...children) {
  const el = Object.assign(document.createElement(tag), options);
  el.append(...children);
  return el;
}

function setMessage(text, error = false) {
  message.textContent = text;
  message.dataset.error = error;
}

function setOnline(state) {
  online.textContent = state === "up" ? "游戏在线" : state === "down" ? "游戏离线" : "正在应用";
  online.dataset.state = state;
}

function readKey(object, key) {
  return key.split(".").reduce((value, part) => value[part], object);
}

function control(definition, value) {
  const { key, title, type, hint, min, max, options, required } = definition;
  const label = element("label", { htmlFor: key }, title, element("code", { textContent: key }));
  let input;
  if (options) {
    const choices = options.includes(value) ? options : [value, ...options];
    input = element("select", {}, ...choices.map(choice => element("option", { value: choice, textContent: choice })));
    input.value = value;
  } else if (type === "list" || type === "integers") {
    input = element("textarea", { rows: 2, value: (value ?? []).join("\n") });
  } else if (type === "boolean") {
    input = element("input", { type: "checkbox", checked: value });
  } else if (type === "number" || type === "integer") {
    input = element("input", { type: "number", step: type === "integer" ? "1" : "any", value, required: true });
    if (min !== undefined) input.min = min;
    if (max !== undefined) input.max = max;
  } else {
    input = element("input", { type: "text", value: value ?? "", required: Boolean(required) });
  }
  input.id = key;
  const field = element("div", { className: "field" }, label, input);
  if (hint) {
    field.append(element("small", { id: key + "-hint", textContent: hint }));
    input.setAttribute("aria-describedby", key + "-hint");
  }
  return { field, input };
}

const list = value => value.split(/\r?\n/).map(item => item.trim()).filter(Boolean);
const floorIDs = value => value.split(/[\s,，]+/).filter(Boolean);

function addGroup(group = { name: "", lines: [] }) {
  const counter = String(++addGroup.index);
  const name = control({ key: "group-" + counter + "-name", title: "大区名称", required: true }, group.name);
  const lines = control({ key: "group-" + counter + "-lines", title: "线路", type: "list", hint: "每行一条线路" }, group.lines);
  lines.input.required = true;
  const remove = element("button", { type: "button", className: "secondary", textContent: "移除大区" });
  const row = element("fieldset", { className: "group" }, element("legend", { textContent: "大区" }), name.field, lines.field, remove);
  name.input.dataset.groupName = "";
  lines.input.dataset.groupLines = "";
  remove.addEventListener("click", () => {
    row.remove();
    update();
  });
  groupList.append(row);
}
addGroup.index = 0;

function render() {
  controls = new Map();
  fields.replaceChildren();
  menu.replaceChildren();
  for (const [id, title, definitions] of sections) {
    const link = element("a", { href: "#" + id, textContent: title });
    menu.append(link);
    const grid = element("div", { className: "grid" });
    for (const def of definitions) {
      let definition = def;
      if (def.key === "rules.battleSpeed") definition = { ...def, max: snapshot.battleSpeedMax };
      const { field, input } = control(definition, readKey(snapshot.settings, def.key));
      controls.set(def.key, { definition, input });
      grid.append(field);
    }
    const panel = element("section", { id, className: "panel" }, element("h2", { textContent: title }), grid);
    fields.append(panel);
    if (id === "access") {
      const heading = element("h2", { textContent: "大区与线路" }, " ", element("code", { textContent: "groups" }));
      groupList = element("div", { className: "groups" });
      const add = element("button", { type: "button", className: "secondary", textContent: "新增大区" });
      add.addEventListener("click", () => {
        addGroup();
        groupList.lastElementChild.querySelector("input").focus();
        update();
      });
      for (const group of snapshot.settings.groups) addGroup(group);
      fields.append(element("section", { className: "panel" }, heading, groupList, add));
    }
  }
  warnings.textContent = (snapshot.warnings ?? []).join(" · ");
  warnings.hidden = !warnings.textContent;
  setOnline(snapshot.online ? "up" : "down");
  form.hidden = false;
  loading.hidden = true;
  initialDraft = JSON.stringify(draft());
  update();
}

function draft() {
  const next = { ...snapshot.settings, rules: { ...snapshot.settings.rules } };
  for (const [key, { definition, input }] of controls) {
    let value = input.value;
    switch (definition.type) {
      case "integer":
      case "number": value = input.valueAsNumber; break;
      case "boolean": value = input.checked; break;
      case "list": value = list(value); break;
      case "integers": value = floorIDs(value).map(Number); break;
    }
    if (key.startsWith("rules.")) next.rules[key.slice(6)] = value;
    else next[key] = value;
  }
  next.groups = Array.from(groupList.children, row => ({
    name: row.querySelector("[data-group-name]").value.trim(),
    lines: list(row.querySelector("[data-group-lines]").value),
  }));
  return next;
}

function update() {
  if (!snapshot) return;
  const next = draft();
  const floorInput = controls.get("rules.noEscapeFloors").input;
  const invalidFloor = floorIDs(floorInput.value).some(id => !/^-?\d+$/.test(id) || !Number.isSafeInteger(Number(id)));
  floorInput.setCustomValidity(invalidFloor ? "请输入整数楼层 ID" : "");
  for (const row of groupList.children) {
    const lines = row.querySelector("[data-group-lines]");
    lines.setCustomValidity(list(lines.value).length ? "" : "请输入至少一条线路");
    row.querySelector("button").disabled = busy || next.groups.length === 1;
  }
  applyButton.disabled = busy || snapshot.online && JSON.stringify(next) === initialDraft;
  reloadButton.disabled = busy;
}

async function refresh() {
  const response = await fetch("api/config");
  if (!response.ok) throw new Error("无法读取生效配置，请检查管理员登录和连接");
  snapshot = await response.json();
  render();
}

form.addEventListener("input", update);
reloadButton.addEventListener("click", async () => {
  busy = true;
  update();
  try {
    await refresh();
    setMessage("已重新读取配置");
  } catch (error) {
    setMessage(error.message, true);
  } finally {
    busy = false;
    update();
  }
});
form.addEventListener("submit", async event => {
  event.preventDefault();
  if (busy || applyButton.disabled) return;
  const settings = draft();
  busy = true;
  fields.inert = true;
  update();
  setOnline("applying");
  setMessage("正在校验设定并重启游戏…");
  try {
    const response = await fetch("api/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: snapshot.revision, settings }),
    });
    const result = await response.json();
    if (response.ok || result.restored) await refresh();
    else setOnline(snapshot.online ? "up" : "down");
    setMessage(result.message, !response.ok);
  } catch (error) {
    setOnline("down");
    setMessage("无法确认应用结果。请重新读取配置。", true);
  } finally {
    fields.inert = false;
    busy = false;
    update();
  }
});
refresh().catch(error => {
  setOnline("down");
  loading.textContent = error.message;
});
