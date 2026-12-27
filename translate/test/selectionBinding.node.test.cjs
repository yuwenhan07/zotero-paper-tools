// Offline behavior tests: execute the actual TypeScript modules with a small DOM.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const ts = require("typescript");
const root = path.join(__dirname, "..");

function load(file, imports, globals) {
  const source = process.env.SELECTION_TEST_BASELINE
    ? execFileSync("git", ["show", `HEAD:${file}`], {
        cwd: root,
        encoding: "utf8",
      })
    : fs.readFileSync(path.join(root, file), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(
    code,
    {
      module,
      exports: module.exports,
      require: (key) => imports[key] || {},
      console,
      Intl,
      ...globals,
    },
    { filename: file },
  );
  return module.exports;
}

function environment() {
  let serial = 0;
  const prefs = {
    enableAuto: true,
    enableDict: true,
    enableConcatKey: true,
    translateSource: "bing",
    dictSource: "youdaodict",
    enablePopup: true,
    showPlayBtn: true,
    fontSize: "12",
    lineHeight: "1.5",
    enableNote: true,
  };
  const sent = [];
  const notes = [];
  const addon = {
    data: {
      translate: {
        queue: [],
        maximumQueueLength: 100,
        concatKey: false,
        concatCheckbox: false,
        services: {
          getAllServices: () => [{ id: "bing" }],
        },
      },
      panel: {},
      popup: {},
      ztoolkit: { log() {} },
    },
    hooks: {},
  };
  const Zotero = {
    PDFTranslate: addon,
    Utilities: { randomString: () => `t${++serial}` },
    Items: { get() {} },
    getMainWindow: () => ({
      ZoteroContextPane: {
        activeEditor: { getCurrentInstance: () => ({}) },
      },
    }),
  };
  const config = {
    addonInstance: "PDFTranslate",
    addonRef: "translate",
    addonID: "test",
  };
  const shared = {
    "../../package.json": { config },
    "../package.json": { config },
    "./prefs": { getPref: (key) => prefs[key] },
    "./locale": { getString: (key) => key },
    "./secret": { getServiceSecret: () => "" },
  };
  const tasks = load("src/utils/task.ts", shared, { Zotero, addon });

  function popupFor(readerID = "reader-a") {
    const elements = new Map();
    const popup = {
      isConnected: true,
      attributes: new Map(),
      style: {},
      offsetLeft: 0,
      setAttribute(k, v) {
        this.attributes.set(k, v);
      },
      getAttribute(k) {
        return this.attributes.get(k);
      },
      querySelector(sel) {
        return sel === ".colors" ? { style: {} } : elements.get(sel.slice(1));
      },
      querySelectorAll() {
        return [...elements.values()];
      },
    };
    const doc = {
      body: { offsetWidth: 1000 },
      querySelector: (selector) =>
        selector === ".selection-popup"
          ? popup
          : elements.get(selector.slice(1)),
    };
    popup.ownerDocument = doc;
    function appendDescriptor(descriptor) {
      if (descriptor.tag === "fragment") {
        descriptor.children.forEach(appendDescriptor);
        return;
      }
      if (descriptor.ignoreIfExists && elements.has(descriptor.id)) return;
      const element = {
        ...descriptor.properties,
        id: descriptor.id,
        descriptor,
        style: {
          ...descriptor.styles,
          removeProperty(k) {
            delete this[k];
          },
        },
        ownerDocument: doc,
        scrollHeight: 30,
        scrollWidth: 200,
        addEventListener() {},
        removeEventListener() {},
      };
      elements.set(descriptor.id, element);
    }
    return {
      popup,
      elements,
      event(text, itemID = 1) {
        return {
          reader: {
            _instanceID: readerID,
            itemID,
            _addToNote: (data) => notes.push(data),
          },
          doc,
          params: { annotation: { text, id: `selection-${text}` } },
          append: appendDescriptor,
        };
      },
      text: () => elements.get(`translate-${readerID}-text`),
      source: () => elements.get(`translate-${readerID}-source`),
      button: (type) => elements.get(`translate-${readerID}-${type}`),
    };
  }
  const ztoolkit = {
    UI: {
      createElement: (_doc, tag, descriptor) => ({ tag, ...descriptor }),
      appendElement: (_descriptor, target) => {
        target.innerHTML = "audio";
      },
    },
    getGlobal: () =>
      function Audio() {
        this.play = () => {};
      },
  };
  const popupModule = load(
    "src/modules/popup.ts",
    {
      "../../package.json": { config },
      "../utils/config": { SVGIcon: "" },
      "../utils/locale": { getString: (key) => key },
      "../utils/prefs": { getPref: (key) => prefs[key], setPref() {} },
      "../utils/task": tasks,
      "../utils/str": { slice: (s, n) => s.slice(0, n) },
    },
    { Zotero, addon, ztoolkit },
  );
  const hooks = load(
    "src/hooks.ts",
    {
      "../package.json": { config },
      "./utils/task": tasks,
      "./utils/prefs": { getPref: (key) => prefs[key] },
      "./modules/popup": popupModule,
    },
    { Zotero, addon },
  ).default;
  addon.hooks.onReaderPopupRefresh = popupModule.updateReaderPopup;
  addon.hooks.onTranslate = (task, options) => {
    sent.push({ task, options });
  };
  function select(view, text, itemID = 1) {
    addon.data.translate.selectedText = text;
    hooks.onReaderPopupShow(view.event(text, itemID));
    return tasks.getLastTranslateTask({ type: "text" });
  }
  return {
    prefs,
    addon,
    tasks,
    popupModule,
    hooks,
    sent,
    notes,
    popupFor,
    select,
  };
}

test("a popup keeps its own word after a newer task is queued", () => {
  const e = environment(),
    view = e.popupFor();
  const task = e.select(view, "alpha");
  task.result = "阿尔法";
  task.status = "success";
  e.tasks.addTranslateTask("beta", 2, "text");
  e.popupModule.updateReaderPopup();
  assert.equal(view.text().value, "阿尔法");
  assert.equal(view.popup.getAttribute("translate-task-id"), task.id);
});

test("late completion of A never replaces the pending or finished B selection", async () => {
  const e = environment(),
    view = e.popupFor();
  const a = e.select(view, "alpha");
  let finishA;
  const delayed = new Promise((resolve) => {
    finishA = resolve;
  });
  const pending = new e.tasks.TranslateTaskRunner(async (task) => {
    await delayed;
    task.result = "旧结果";
  }).run(Object.assign(a, { langfrom: "en", langto: "zh" }));
  const b = e.select(view, "beta");
  b.status = "processing";
  finishA();
  await pending;
  e.popupModule.updateReaderPopup();
  assert.equal(view.text().value, "翻译中…");
  b.result = "新结果";
  b.status = "success";
  e.popupModule.updateReaderPopup();
  assert.equal(view.text().value, "新结果");
});

test("manual translation sends the bound selection, not the newest queue entry", () => {
  const e = environment(),
    view = e.popupFor();
  e.prefs.enableAuto = false;
  const task = e.select(view, "alpha");
  e.tasks.addTranslateTask("unrelated title", 9, "title");
  const button = view.button("translate");
  button.descriptor.listeners[0].listener({ target: button });
  assert.equal(e.sent[0].task, task);
});

test("reader shortcut sends the current popup task", () => {
  const e = environment(),
    view = e.popupFor();
  e.prefs.enableAuto = false;
  const task = e.select(view, "alpha");
  e.tasks.addTranslateTask("other", 2);
  e.hooks.onShortcuts("reader");
  assert.equal(e.sent[0].task, task);
});

test("same text in another reader is a separate selection", () => {
  const e = environment(),
    a = e.popupFor("reader-a"),
    b = e.popupFor("reader-b");
  const first = e.select(a, "alpha");
  first.result = "旧页面";
  first.status = "success";
  const next = e.select(b, "alpha");
  assert.notEqual(next.id, first.id);
  assert.equal(next.readerInstanceId, "reader-b");
  assert.equal(next.itemId, 1);
});

test("concat creates a fresh request without changing in-flight input or keeping old audio", () => {
  const e = environment();
  const first = e.tasks.addTranslateTask(
    "alpha",
    1,
    "text",
    undefined,
    "reader-a",
  );
  first.result = "旧结果";
  first.status = "processing";
  first.audio = [{ text: "alpha", url: "old" }];
  e.addon.data.translate.concatCheckbox = true;
  const next = e.tasks.addTranslateTask(
    "beta",
    1,
    "text",
    undefined,
    "reader-a",
  );
  assert.equal(first.raw, "alpha");
  assert.equal(first.status, "processing");
  assert.equal(next.raw, "alpha beta");
  assert.equal(next.result, "");
  assert.equal(next.audio.length, 0);
  assert.notEqual(next.id, first.id);
  assert.equal(next.service, "bing");
});

test("concat never carries text between reader instances or documents", () => {
  const e = environment();
  e.tasks.addTranslateTask("alpha", 1, "text", undefined, "reader-a");
  e.addon.data.translate.concatCheckbox = true;
  assert.equal(
    e.tasks.addTranslateTask("beta", 1, "text", undefined, "reader-b").raw,
    "beta",
  );
  assert.equal(
    e.tasks.addTranslateTask("gamma", 2, "text", undefined, "reader-b").raw,
    "gamma",
  );
});

test("sentence selection clears the previous word audio on a reused popup", () => {
  const e = environment(),
    view = e.popupFor();
  const a = e.select(view, "alpha");
  a.audio = [{ text: "alpha", url: "old" }];
  e.popupModule.updateReaderPopup();
  assert.equal(view.button("audiobox").innerHTML, "audio");
  e.select(view, "This is a new sentence.");
  e.popupModule.updateReaderPopup();
  assert.equal(view.button("audiobox").innerHTML, "");
  assert.equal(view.button("audiobox").style.display, "none");
});

test("reused popup displays only translation, never a source preview", () => {
  const e = environment(),
    view = e.popupFor();
  e.select(view, "alpha");
  const next = e.select(view, "A new\nselection.");
  assert.equal(view.source(), undefined);
  assert.equal(view.text().value, "");
  next.result = "新的选区。";
  e.popupModule.updateReaderPopup();
  assert.equal(view.text().value, "新的选区。");
});

test("explicit concat mode also keeps source text out of the popup", () => {
  const e = environment(),
    view = e.popupFor();
  e.select(view, "alpha");
  e.addon.data.translate.concatCheckbox = true;
  const next = e.select(view, "beta");
  assert.equal(next.raw, "alpha beta");
  assert.equal(view.source(), undefined);
  assert.equal(view.text().value, "");
});

test("editing another panel cannot silently change the PDF selection translation", () => {
  const e = environment(),
    view = e.popupFor();
  const a = e.select(view, "alpha");
  a.raw = "different input";
  a.result = "另一段译文";
  e.popupModule.updateReaderPopup();
  assert.equal(view.text().value, "");
  assert.equal(view.button("translate").style.display, "none");
});

test("queue eviction does not redirect a still visible popup", () => {
  const e = environment(),
    view = e.popupFor();
  const a = e.select(view, "alpha");
  a.result = "阿尔法";
  a.status = "success";
  e.addon.data.translate.queue.length = 0;
  e.tasks.addTranslateTask("beta", 2);
  e.popupModule.updateReaderPopup();
  assert.equal(view.text().value, "阿尔法");
});

test("reused add-to-note button captures current source and annotation before awaiting", async () => {
  const e = environment(),
    view = e.popupFor();
  e.select(view, "alpha");
  e.select(view, "beta");
  e.addon.hooks.onTranslate = async (task) => {
    task.result = "贝塔";
    task.status = "success";
  };
  await view.button("addtonote").descriptor.listeners[0].listener({});
  assert.equal(e.notes[0][0].text, "beta");
  assert.equal(e.notes[0][0].comment, "贝塔");
  assert.equal(e.notes[0][0].id, "selection-beta");
});

test("a detached popup is not refreshed", () => {
  const e = environment(),
    view = e.popupFor();
  const task = e.select(view, "alpha");
  view.popup.isConnected = false;
  task.result = "不应刷新";
  e.popupModule.updateReaderPopup();
  assert.equal(view.text().value, "");
});

test("re-rendering the same pending selection does not duplicate a request", () => {
  const e = environment(),
    view = e.popupFor();
  const task = e.select(view, "alpha");
  task.status = "processing";
  assert.equal(e.select(view, "alpha"), task);
  assert.equal(e.sent.length, 1);
});

test("empty selection submits nothing", () => {
  const e = environment(),
    view = e.popupFor();
  e.select(view, "   ");
  assert.equal(e.sent.length, 0);
  assert.equal(e.addon.data.translate.queue.length, 0);
});
