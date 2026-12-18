"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");

const Tracker = require("../ExpenseTracker.js");

test("createDefaultData and normalizeData enforce valid amounts and sorting", () => {
  const def = Tracker.createDefaultData();
  assert.equal(def.settings.currency, "$");
  assert.equal(def.settings.presets.length, 4);
  assert.equal(def.expenses.length, 0);
  assert.equal(def.settings.categories[0].name, "Snacks");
  assert.deepEqual(
    def.settings.presets.map((p) => p.label),
    ["Snack", "Groceries", "Ride", "Medical"]
  );

  const normalized = Tracker.normalizeData({
    settings: {
      currency: "₹",
      monthlyBudget: 20000,
      categories: [{ id: "coffee", name: "Coffee & Snacks", emoji: "☕", color: "#f59e0b" }],
      presets: [
        { id: "p_coffee", label: "Coffee", emoji: "☕", amount: 4.5, categoryId: "coffee" },
        { id: "p_lunch", label: "Lunch", emoji: "🍱", amount: 12.0, categoryId: "food" },
        { id: "p_ride", label: "Ride", emoji: "🚕", amount: 10.0, categoryId: "transport" },
        { id: "p_mart", label: "Groceries", emoji: "🛒", amount: 25.0, categoryId: "groceries" },
      ],
    },
    expenses: [
      { id: "a", amount: -5, categoryId: "food", date: "2026-12-10" },
      { id: "b", amount: 150.256, categoryId: "coffee", date: "2026-12-15", createdAt: "2026-12-15T08:00:00Z" },
      { id: "c", amount: 400, categoryId: "transport", date: "2026-12-18", createdAt: "2026-12-18T09:00:00Z" },
    ],
  });

  assert.equal(normalized.settings.currency, "₹");
  assert.equal(normalized.settings.monthlyBudget, 20000);
  assert.equal(normalized.settings.categories[0].name, "Snacks");
  assert.equal(normalized.settings.categories[0].emoji, "🍿");
  assert.deepEqual(
    normalized.settings.presets.map((p) => p.label),
    ["Snack", "Groceries", "Ride", "Medical"]
  );
  assert.equal(normalized.expenses.length, 2);
  assert.equal(normalized.expenses[0].id, "c");
  assert.equal(normalized.expenses[1].amount, 150.26);
});

test("addExpense, logPreset, updateExpense, and deleteExpense mutate cleanly", () => {
  const now = new Date(2026, 11, 18, 13, 0, 0); // Dec 18, 2026 local
  let data = Tracker.createDefaultData();

  const presetRes = Tracker.logPreset(data, "p_coffee", now);
  data = presetRes.data;
  assert.equal(data.expenses.length, 1);
  assert.equal(presetRes.entry.amount, 4.5);
  assert.equal(presetRes.entry.categoryId, "coffee");
  assert.equal(presetRes.entry.date, "2026-12-18");
  assert.equal(presetRes.entry.source, "preset");

  const customRes = Tracker.addExpense(data, { amount: 32.5, categoryId: "food", note: "Team lunch" }, now);
  data = customRes.data;
  assert.equal(data.expenses.length, 2);

  const updRes = Tracker.updateExpense(data, customRes.entry.id, { amount: 35, note: "Team lunch + tip" });
  data = updRes.data;
  assert.equal(updRes.entry.amount, 35);
  assert.equal(updRes.entry.note, "Team lunch + tip");

  const delRes = Tracker.deleteExpense(data, presetRes.entry.id);
  data = delRes.data;
  assert.equal(data.expenses.length, 1);
  assert.equal(delRes.removed.id, presetRes.entry.id);

  assert.throws(() => Tracker.addExpense(data, { amount: 0, categoryId: "food" }, now), /greater than 0/);
});

test("computeReport aggregates week, month, last_month, all, and budget correctly", () => {
  // Friday Dec 18, 2026 -> Mon of this week is Dec 14, Sun is Dec 20
  const now = new Date(2026, 11, 18, 13, 0, 0);
  let data = Tracker.updateSettings(Tracker.createDefaultData(), { monthlyBudget: 100 });

  data = Tracker.addExpense(data, { amount: 10, categoryId: "coffee", date: "2026-12-18" }, now).data;
  data = Tracker.addExpense(data, { amount: 30, categoryId: "food", date: "2026-12-15" }, now).data;
  data = Tracker.addExpense(data, { amount: 40, categoryId: "bills", date: "2026-12-05" }, now).data;
  data = Tracker.addExpense(data, { amount: 55, categoryId: "groceries", date: "2026-11-20" }, now).data;

  const week = Tracker.computeReport(data, "week", now);
  assert.equal(week.total, 40);
  assert.equal(week.count, 2);
  assert.equal(week.dailySeries.length, 7);
  assert.equal(week.dailySeries[0].label, "Mon");
  assert.equal(week.dailySeries[4].isToday, true);
  assert.equal(week.dailySeries[4].total, 10);

  const month = Tracker.computeReport(data, "month", now);
  assert.equal(month.total, 80);
  assert.equal(month.todayTotal, 10);
  assert.equal(month.weekTotal, 40);
  assert.equal(month.lastMonthTotal, 55);
  assert.equal(month.budget.status, "warn"); // 80 / 100 = 80%
  assert.equal(month.budget.remaining, 20);
  assert.equal(month.budget.daysRemaining, 14); // Dec 18..31 inclusive = 14 days
  assert.equal(month.byCategory[0].id, "bills");
  assert.equal(month.byCategory[0].pct, 50);

  const lastMonth = Tracker.computeReport(data, "last_month", now);
  assert.equal(lastMonth.total, 55);
  assert.equal(lastMonth.dailySeries.length, 30);

  const all = Tracker.computeReport(data, "all", now);
  assert.equal(all.total, 135);
  assert.equal(all.dailySeries.length, 2); // 2026-11 and 2026-12
});

test("generateCSV outputs UTF-8 BOM, RFC 4180 escaping, and formula neutralization", () => {
  const now = new Date(2026, 11, 18, 13, 0, 0);
  let data = Tracker.updateSettings(Tracker.createDefaultData(), { currency: "₹" });
  data = Tracker.addExpense(
    data,
    { amount: 250.5, categoryId: "food", note: '=SUM(A1), "Lunch"', date: "2026-12-18", createdAt: "2026-12-18T08:15:00.000Z" },
    now
  ).data;

  const csv = Tracker.generateCSV(data, "month", now);
  assert.ok(csv.startsWith("\uFEFFDate,Time,Category,Note,Amount,Currency,Source,ID\r\n"));
  assert.ok(csv.includes('"\'=SUM(A1), ""Lunch"""'));
  assert.ok(csv.includes("250.50"));
  assert.ok(csv.includes("₹"));
});

test("renderReportHTML escapes closing script tags and has valid inline JS syntax", () => {
  const now = new Date(2026, 11, 18, 13, 0, 0);
  let data = Tracker.createDefaultData();
  data = Tracker.addExpense(data, { amount: 12, categoryId: "other", note: "</script><script>alert(1)</script>", date: "2026-12-18" }, now).data;
  const html = Tracker.renderReportHTML(data, { mode: "scriptable" });
  assert.ok(html.includes("<\\/script>"));
  assert.ok(!html.includes('note":"</script>'));

  const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
  assert.ok(scriptMatch && scriptMatch[1], "Inline script should exist");
  assert.ok(!/\bconfirm\s*\(/.test(scriptMatch[1]), "Must not use window.confirm() inside WKWebView");
  assert.ok(html.includes('id="deleteModal"'), "Should include custom delete confirmation dialog");
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]));
});

test("Scriptable runtime mock: widgets, preset+undo, export, and WebView bridge", async () => {
  const memFiles = new Map();
  const mockFm = {
    documentsDirectory: () => "/icloud/Scriptable",
    temporaryDirectory: () => "/tmp",
    joinPath: (a, b) => `${a}/${b}`,
    fileExists: (p) => memFiles.has(p),
    createDirectory: (p) => memFiles.set(p, "__DIR__"),
    readString: (p) => memFiles.get(p),
    writeString: (p, txt) => memFiles.set(p, txt),
  };

  class MockColor {
    constructor(hex, alpha) { this.hex = hex; this.alpha = alpha; }
    static dynamic(l, d) { return { light: l, dark: d }; }
  }
  class MockSize { constructor(w, h) { this.width = w; this.height = h; } }
  class MockRect { constructor(x, y, w, h) { this.x = x; this.y = y; this.w = w; this.h = h; } }
  class MockPath { addRoundedRect() {} }
  class MockDrawContext {
    setFillColor() {}
    addPath() {}
    fillPath() {}
    getImage() { return { mockImage: true }; }
  }
  class MockStack {
    constructor() { this.children = []; }
    layoutHorizontally() {}
    layoutVertically() {}
    centerAlignContent() {}
    bottomAlignContent() {}
    setPadding() {}
    addSpacer() {}
    addStack() { const s = new MockStack(); this.children.push(s); return s; }
    addText(t) { const el = { type: "text", text: t, centerAlignText() {} }; this.children.push(el); return el; }
    addImage(img) { const el = { type: "image", img }; this.children.push(el); return el; }
  }
  class MockListWidget extends MockStack {
    constructor() { super(); }
  }

  let lastAlertChoices = [];
  let nextTypedFields = [];
  let lastInitialFields = [];
  let sharedFiles = [];
  let presentedWidget = null;
  let lastWebView = null;

  class MockAlert {
    constructor() { this.fields = []; this.actions = []; this._typed = []; }
    addTextField(_, val) {
      const init = val || "";
      this.fields.push(init);
      lastInitialFields = this.fields.slice();
      return { setDecimalPadKeyboard() {} };
    }
    textFieldValue(i) {
      return this._typed[i] !== undefined ? this._typed[i] : this.fields[i];
    }
    addAction(t) { this.actions.push(t); }
    addDestructiveAction(t) { this.actions.push(t); }
    addCancelAction() {}
    async presentAlert() {
      const choice = lastAlertChoices.length ? lastAlertChoices.shift() : 0;
      this._typed = nextTypedFields.length ? nextTypedFields.shift() : [];
      return choice;
    }
  }

  class MockWebView {
    constructor() { lastWebView = this; this.evals = []; }
    async loadHTML(html) { this.html = html; }
    async present() {}
    async evaluateJavaScript(js) { this.evals.push(js); }
  }

  const globals = {
    ListWidget: MockListWidget,
    DrawContext: MockDrawContext,
    Path: MockPath,
    Rect: MockRect,
    Size: MockSize,
    Color: MockColor,
    Font: {
      systemFont: (n) => n,
      boldSystemFont: (n) => n,
      semiboldSystemFont: (n) => n,
      mediumSystemFont: (n) => n,
      regularSystemFont: (n) => n,
    },
    Alert: MockAlert,
    WebView: MockWebView,
    ShareSheet: { present: async (files) => { sharedFiles.push(...files); } },
    FileManager: { iCloud: () => mockFm, local: () => mockFm },
    Script: {
      name: () => "ExpenseTracker",
      setWidget: (w) => { presentedWidget = w; },
      complete: () => {},
    },
    App: { close: () => {} },
    config: { runsInWidget: true, widgetFamily: "medium" },
    args: { queryParameters: {}, widgetParameter: "" },
  };

  // Load ExpenseTracker.js inside isolated VM context with Scriptable globals
  const source = fs.readFileSync(path.join(__dirname, "..", "ExpenseTracker.js"), "utf8");
  // Prevent auto-run at load time by passing module=undefined? Better: test via exported API on globalThis!
  const vmContext = vm.createContext({
    ...globals,
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
    encodeURIComponent,
    decodeURIComponent,
    parseFloat,
  });

  // Expose via module.exports in VM without triggering auto-run during API unit tests
  vmContext.__EXPENSE_TRACKER_NO_AUTORUN__ = true;
  vmContext.module = { exports: {} };
  vmContext.exports = vmContext.module.exports;
  vm.runInContext(source, vmContext);
  const VmTracker = vmContext.module.exports;

  // 1. Test Small, Medium, Large, and Extra Large widget rendering
  const sample = VmTracker.logPreset(VmTracker.createDefaultData(), "p_coffee", new Date()).data;
  for (const fam of ["small", "medium", "large", "extraLarge"]) {
    const w = await VmTracker.buildWidget(sample, fam, "ExpenseTracker", "", new Date());
    assert.ok(w instanceof MockListWidget);
  }

  // 1b. Test widget run remembers widgetFamily and in-app refresh preserves Large (doesn't overwrite with Medium!)
  vmContext.config.runsInWidget = true;
  vmContext.config.widgetFamily = "large";
  await VmTracker.runScriptable({ fileManager: mockFm });
  assert.ok(memFiles.get("/icloud/Scriptable/ExpenseTrackerData/widget-state.json").includes('"large"'));

  vmContext.config.runsInWidget = false;
  vmContext.args.queryParameters = { action: "preset", presetId: "p_coffee" };
  nextTypedFields = [["7.25", ""]];
  lastAlertChoices = [0]; // Save
  const presetSaved = await VmTracker.runScriptable({ fileManager: mockFm });
  assert.equal(lastInitialFields[0], "", "Quick button amount must NOT be prefilled");
  assert.equal(presetSaved.saved, true);
  assert.equal(presetSaved.entry.amount, 7.25);
  const serializedWidget = JSON.stringify(presentedWidget);
  assert.ok(serializedWidget.includes("TOP CATEGORIES"), "In-app refresh must preserve large widget layout");
  assert.ok(serializedWidget.includes("RECENT EXPENSES"), "In-app refresh must preserve large recent expenses");
  assert.ok(!serializedWidget.includes("action=export"), "Large widget must not include Export CSV button");

  // 2. Test preset action cancelled (-1) does not log anything
  vmContext.config.runsInWidget = false;
  vmContext.args.queryParameters = { action: "preset", presetId: "p_medical" };
  nextTypedFields = [];
  lastAlertChoices = [-1]; // Cancel
  const presetCancel = await VmTracker.runScriptable({ fileManager: mockFm });
  assert.equal(presetCancel.saved, false);
  const savedAfterCancel = JSON.parse(memFiles.get("/icloud/Scriptable/ExpenseTrackerData/expenses.json"));
  assert.equal(savedAfterCancel.expenses.length, 1);

  // 3. Test CSV export action
  vmContext.args.queryParameters = { action: "export", period: "month" };
  const expRun = await VmTracker.runScriptable({ fileManager: mockFm });
  assert.ok(expRun.csvPath.endsWith(".csv"));
  assert.equal(sharedFiles.length, 1);
  assert.ok(memFiles.get(expRun.csvPath).startsWith("\uFEFF"));

  // 5. Test WebView report + synchronous shouldAllowRequest bridge
  vmContext.args.queryParameters = { action: "report" };
  await VmTracker.runScriptable({ fileManager: mockFm });
  assert.ok(lastWebView && lastWebView.html.includes("Expense Report"));

  const payload = encodeURIComponent(JSON.stringify({ amount: 19.99, categoryId: "transport", note: "Cab" }));
  const allowResult = lastWebView.shouldAllowRequest({ url: `expense://add?payload=${payload}` });
  assert.equal(allowResult, false); // MUST be synchronous false!
  await new Promise((r) => setTimeout(r, 20));
  const savedAfterBridge = JSON.parse(memFiles.get("/icloud/Scriptable/ExpenseTrackerData/expenses.json"));
  assert.equal(savedAfterBridge.expenses.length, 2);

  // 6. Test WebView delete bridge
  const addedId = savedAfterBridge.expenses[0].id;
  const delPayload = encodeURIComponent(JSON.stringify({ id: addedId }));
  assert.equal(lastWebView.shouldAllowRequest({ url: `expense://delete?payload=${delPayload}` }), false);
  await new Promise((r) => setTimeout(r, 20));
  const savedAfterDelete = JSON.parse(memFiles.get("/icloud/Scriptable/ExpenseTrackerData/expenses.json"));
  assert.equal(savedAfterDelete.expenses.length, 1);
  assert.ok(lastWebView.evals.some((js) => js.includes("Deleted expense")));
});

test("Scriptable auto-runs on load even when module.exports is defined (Scriptable importModule env)", async () => {
  const memFiles = new Map();
  const mockFm = {
    documentsDirectory: () => "/local/Scriptable",
    joinPath: (a, b) => `${a}/${b}`,
    fileExists: (p) => memFiles.has(p),
    createDirectory: (p) => memFiles.set(p, "__DIR__"),
    readString: (p) => memFiles.get(p),
    writeString: (p, txt) => memFiles.set(p, txt),
  };

  let webViewPresented = false;
  let scriptCompleted = false;

  const source = fs.readFileSync(path.join(__dirname, "..", "ExpenseTracker.js"), "utf8");
  const vmContext = vm.createContext({
    ListWidget: class {
      setPadding() {}
      addStack() { return { layoutHorizontally() {}, layoutVertically() {}, centerAlignContent() {}, bottomAlignContent() {}, setPadding() {}, addSpacer() {}, addStack: () => ({ addText: () => ({ centerAlignText() {} }), layoutVertically() {}, centerAlignContent() {}, setPadding() {} }), addText: () => ({ centerAlignText() {} }) }; }
      addText() { return { centerAlignText() {} }; }
      addSpacer() {}
    },
    DrawContext: class { setFillColor() {} addPath() {} fillPath() {} getImage() { return {}; } },
    Path: class { addRoundedRect() {} },
    Rect: class {},
    Size: class {},
    Color: Object.assign(class {}, { dynamic: (l, d) => ({ l, d }) }),
    Font: { systemFont: () => 12, boldSystemFont: () => 12, semiboldSystemFont: () => 12, mediumSystemFont: () => 12, regularSystemFont: () => 12 },
    Alert: class { addAction() {} async presentAlert() { return 0; } },
    WebView: class {
      async loadHTML() {}
      async present() { webViewPresented = true; }
    },
    ShareSheet: { present: async () => {} },
    FileManager: {
      iCloud: () => { throw new Error("iCloud disabled"); },
      local: () => mockFm,
    },
    Script: {
      name: () => "ExpenseTracker",
      setWidget: () => {},
      complete: () => { scriptCompleted = true; },
    },
    config: { runsInWidget: false, widgetFamily: "medium" },
    args: { queryParameters: {}, widgetParameter: "" },
    module: { exports: {} }, // Scriptable defines `module`!
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Error,
    encodeURIComponent,
    decodeURIComponent,
    parseFloat,
  });

  vm.runInContext(source, vmContext);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(webViewPresented, true);
  assert.equal(scriptCompleted, true);
});

test("UpdateFromGitHub parses repo inputs, validates downloaded script, and preserves expenses.json", async () => {
  const Updater = require("../UpdateFromGitHub.js");

  assert.deepEqual(Updater.parseRepoInput("alex/my-expenses", "main"), {
    owner: "alex",
    repo: "my-expenses",
    branch: "main",
  });
  assert.deepEqual(Updater.parseRepoInput("https://github.com/alex/my-expenses.git", "dev"), {
    owner: "alex",
    repo: "my-expenses",
    branch: "dev",
  });
  assert.equal(Updater.parseRepoInput("invalid", "main"), null);

  assert.equal(
    Updater.buildRawScriptUrl({ owner: "alex", repo: "my-expenses", branch: "main" }),
    "https://raw.githubusercontent.com/alex/my-expenses/main/ExpenseTracker.js"
  );

  assert.equal(Updater.isValidExpenseTrackerSource("<html>404 Not Found</html>"), false);
  const realSource = fs.readFileSync(path.join(__dirname, "..", "ExpenseTracker.js"), "utf8");
  assert.equal(Updater.isValidExpenseTrackerSource(realSource), true);

  const memFiles = new Map([
    ["/icloud/Scriptable/ExpenseTrackerData/expenses.json", '{"expenses":[{"id":"keep_me"}]}'],
  ]);
  const mockFm = {
    documentsDirectory: () => "/icloud/Scriptable",
    joinPath: (a, b) => `${a}/${b}`,
    fileExists: (p) => memFiles.has(p),
    createDirectory: (p) => memFiles.set(p, "__DIR__"),
    readString: (p) => memFiles.get(p),
    writeString: (p, txt) => memFiles.set(p, txt),
  };

  class MockAlert {
    constructor() { this.fields = []; }
    addTextField() { this.fields.push(""); }
    textFieldValue(i) { return i === 0 ? "https://github.com/alex/my-expenses" : "main"; }
    addAction() {}
    addCancelAction() {}
    async presentAlert() { return 0; }
  }

  const res = await Updater.runUpdater({
    fileManager: mockFm,
    Alert: MockAlert,
    fetchText: async () => realSource,
    silent: true,
  });

  assert.equal(res.updated, true);
  assert.equal(memFiles.get("/icloud/Scriptable/ExpenseTracker.js"), realSource);
  assert.equal(
    memFiles.get("/icloud/Scriptable/ExpenseTrackerData/expenses.json"),
    '{"expenses":[{"id":"keep_me"}]}'
  );

  await assert.rejects(
    () =>
      Updater.runUpdater({
        fileManager: mockFm,
        Alert: MockAlert,
        fetchText: async () => "<html>Bad response</html>",
        skipMenu: true,
        silent: true,
      }),
    /Update aborted/
  );
});
