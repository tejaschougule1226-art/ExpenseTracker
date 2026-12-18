// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: wallet;

/**
 * ExpenseTracker.js — Quick-Log iPhone Widget & Reporting Dashboard for Scriptable
 *
 * Copy this entire file into the Scriptable app on your iPhone (or save it to
 * iCloud Drive/Scriptable/ExpenseTracker.js). No Mac or Xcode required.
 *
 * Supports:
 * - Small, Medium, and Large Home Screen widgets
 * - One-tap preset expense buttons + fast custom decimal-pad entry
 * - Weekly, Monthly, Last Month, and All-Time reporting with SVG charts
 * - Monthly budget tracking, remaining balance, and daily safe-to-spend
 * - UTF-8 BOM CSV export (Excel / Numbers / Google Sheets compatible)
 */

(function (root) {
  "use strict";

  const DATA_DIR_NAME = "ExpenseTrackerData";
  const DATA_FILE_NAME = "expenses.json";

  const DEFAULT_CATEGORIES = [
    { id: "coffee", name: "Snacks", emoji: "🍿", color: "#f59e0b" },
    { id: "food", name: "Food & Dining", emoji: "🍱", color: "#ef4444" },
    { id: "transport", name: "Transport", emoji: "🚕", color: "#3b82f6" },
    { id: "groceries", name: "Groceries", emoji: "🛒", color: "#10b981" },
    { id: "shopping", name: "Shopping", emoji: "🛍️", color: "#ec4899" },
    { id: "bills", name: "Bills & Utilities", emoji: "⚡", color: "#8b5cf6" },
    { id: "health", name: "Health", emoji: "💊", color: "#06b6d4" },
    { id: "entertainment", name: "Entertainment", emoji: "🎬", color: "#f97316" },
    { id: "other", name: "Other", emoji: "📦", color: "#64748b" },
  ];

  const DEFAULT_PRESETS = [
    { id: "p_coffee", label: "Snack", emoji: "🍿", amount: 4.5, categoryId: "coffee" },
    { id: "p_mart", label: "Groceries", emoji: "🛒", amount: 25.0, categoryId: "groceries" },
    { id: "p_ride", label: "Ride", emoji: "🚕", amount: 10.0, categoryId: "transport" },
    { id: "p_medical", label: "Medical", emoji: "💊", amount: 15.0, categoryId: "health" },
  ];

  const DEFAULT_SETTINGS = {
    currency: "$",
    monthlyBudget: 1500,
    autoCloseOnPreset: false,
    categories: DEFAULT_CATEGORIES,
    presets: DEFAULT_PRESETS,
  };

  // ---------------------------------------------------------------------------
  // Date & Formatting Utilities
  // ---------------------------------------------------------------------------

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toLocalDateKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseLocalDate(dateKey) {
    if (typeof dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      const parts = dateKey.split("-").map(Number);
      return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0, 0);
    }
    const parsed = new Date(dateKey);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }

  function addDays(date, delta) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta, 12, 0, 0, 0);
    return d;
  }

  function startOfWeekMonday(date) {
    const day = date.getDay(); // 0 = Sun, 1 = Mon, ...
    const diffToMonday = day === 0 ? -6 : 1 - day;
    return addDays(date, diffToMonday);
  }

  function roundMoney(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) return NaN;
    return Math.round(num * 100) / 100;
  }

  function formatMoney(amount, settings, options) {
    const opts = options || {};
    const currency = (settings && settings.currency) || "$";
    const num = Number(amount) || 0;
    const sign = num < 0 ? "-" : "";
    const abs = Math.abs(num);

    if (opts.compact) {
      if (abs >= 1000) {
        const k = (abs / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, "");
        return `${sign}${currency}${k}k`;
      }
      const rounded = Number.isInteger(abs) ? String(abs) : abs.toFixed(2).replace(/\.00$/, "");
      return `${sign}${currency}${rounded}`;
    }

    const formatted = abs.toLocaleString("en-US", {
      minimumFractionDigits: Number.isInteger(abs) && opts.trimZeroDecimals ? 0 : 2,
      maximumFractionDigits: 2,
    });
    return `${sign}${currency}${formatted}`;
  }

  function formatShortDate(dateKey, now) {
    const todayKey = toLocalDateKey(now || new Date());
    const yesterdayKey = toLocalDateKey(addDays(now || new Date(), -1));
    if (dateKey === todayKey) return "Today";
    if (dateKey === yesterdayKey) return "Yesterday";
    const d = parseLocalDate(dateKey);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${months[d.getMonth()]} ${d.getDate()}`;
  }

  function generateId() {
    return "exp_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  }

  // ---------------------------------------------------------------------------
  // Core Data Model & Mutations (Pure Functions)
  // ---------------------------------------------------------------------------

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createDefaultData() {
    return {
      version: 1,
      settings: clone(DEFAULT_SETTINGS),
      expenses: [],
    };
  }

  function normalizeData(raw) {
    const base = createDefaultData();
    if (!raw || typeof raw !== "object") return base;

    const settings = Object.assign({}, base.settings, raw.settings || {});
    settings.currency = typeof settings.currency === "string" && settings.currency.trim()
      ? settings.currency.trim().slice(0, 6)
      : "$";
    const parsedBudget = Number(settings.monthlyBudget);
    settings.monthlyBudget = Number.isFinite(parsedBudget) && parsedBudget >= 0
      ? roundMoney(parsedBudget)
      : DEFAULT_SETTINGS.monthlyBudget;
    settings.autoCloseOnPreset = Boolean(settings.autoCloseOnPreset);

    if (!Array.isArray(settings.categories) || settings.categories.length === 0) {
      settings.categories = clone(DEFAULT_CATEGORIES);
    } else {
      settings.categories = settings.categories.map((c) =>
        c && c.id === "coffee" && c.name === "Coffee & Snacks"
          ? { ...c, name: "Snacks", emoji: c.emoji === "☕" ? "🍿" : c.emoji }
          : c
      );
    }
    if (!Array.isArray(settings.presets) || settings.presets.length === 0) {
      settings.presets = clone(DEFAULT_PRESETS);
    } else {
      const ids = settings.presets.map((p) => p && p.id).join(",");
      const labels = settings.presets.map((p) => p && p.label).join(",");
      if (ids === "p_coffee,p_lunch,p_ride,p_mart" && labels === "Coffee,Lunch,Ride,Groceries") {
        settings.presets = clone(DEFAULT_PRESETS);
      }
    }

    const expenses = Array.isArray(raw.expenses)
      ? raw.expenses
          .filter((e) => e && Number.isFinite(Number(e.amount)) && Number(e.amount) > 0)
          .map((e) => ({
            id: String(e.id || generateId()),
            amount: roundMoney(e.amount),
            categoryId: String(e.categoryId || "other"),
            note: typeof e.note === "string" ? e.note.trim() : "",
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || ""))
              ? String(e.date)
              : toLocalDateKey(new Date(e.createdAt || Date.now())),
            createdAt: e.createdAt || new Date().toISOString(),
            source: e.source || "manual",
          }))
      : [];

    expenses.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });

    return {
      version: 1,
      settings,
      expenses,
    };
  }

  function findCategory(settings, categoryId) {
    const cats = (settings && settings.categories) || DEFAULT_CATEGORIES;
    return cats.find((c) => c.id === categoryId) || cats[cats.length - 1] || DEFAULT_CATEGORIES[DEFAULT_CATEGORIES.length - 1];
  }

  function addExpense(data, input, now) {
    const current = normalizeData(data);
    const amount = roundMoney(input && input.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Expense amount must be greater than 0.");
    }

    const refNow = now instanceof Date ? now : new Date();
    const cat = findCategory(current.settings, input.categoryId);
    const dateKey = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date)
      ? input.date
      : toLocalDateKey(refNow);

    const entry = {
      id: input.id || generateId(),
      amount,
      categoryId: cat.id,
      note: typeof input.note === "string" ? input.note.trim() : "",
      date: dateKey,
      createdAt: input.createdAt || refNow.toISOString(),
      source: input.source || "manual",
    };

    const next = normalizeData({
      version: current.version,
      settings: current.settings,
      expenses: [entry, ...current.expenses],
    });

    return { data: next, entry };
  }

  function updateExpense(data, id, patch) {
    const current = normalizeData(data);
    const idx = current.expenses.findIndex((e) => e.id === id);
    if (idx === -1) {
      throw new Error(`Expense not found: ${id}`);
    }

    const existing = current.expenses[idx];
    const nextAmount = patch.amount !== undefined ? roundMoney(patch.amount) : existing.amount;
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
      throw new Error("Expense amount must be greater than 0.");
    }

    const cat = patch.categoryId !== undefined
      ? findCategory(current.settings, patch.categoryId)
      : findCategory(current.settings, existing.categoryId);

    const updated = {
      ...existing,
      amount: nextAmount,
      categoryId: cat.id,
      note: patch.note !== undefined ? String(patch.note).trim() : existing.note,
      date: patch.date && /^\d{4}-\d{2}-\d{2}$/.test(patch.date) ? patch.date : existing.date,
    };

    const nextExpenses = current.expenses.slice();
    nextExpenses[idx] = updated;
    return {
      data: normalizeData({ ...current, expenses: nextExpenses }),
      entry: updated,
    };
  }

  function deleteExpense(data, id) {
    const current = normalizeData(data);
    const removed = current.expenses.find((e) => e.id === id) || null;
    const nextExpenses = current.expenses.filter((e) => e.id !== id);
    return {
      data: normalizeData({ ...current, expenses: nextExpenses }),
      removed,
    };
  }

  function logPreset(data, presetId, now) {
    const current = normalizeData(data);
    const preset = current.settings.presets.find((p) => p.id === presetId);
    if (!preset) {
      throw new Error(`Preset not found: ${presetId}`);
    }
    return addExpense(
      current,
      {
        amount: preset.amount,
        categoryId: preset.categoryId,
        note: preset.label,
        source: "preset",
      },
      now
    );
  }

  function updateSettings(data, patch) {
    const current = normalizeData(data);
    const merged = Object.assign({}, current.settings, patch || {});
    return normalizeData({
      ...current,
      settings: merged,
    });
  }

  // ---------------------------------------------------------------------------
  // Reporting, Analytics, Budget & CSV Generation
  // ---------------------------------------------------------------------------

  function getPeriodBounds(period, now) {
    const ref = now instanceof Date ? now : new Date();
    const year = ref.getFullYear();
    const month = ref.getMonth();
    const todayKey = toLocalDateKey(ref);

    if (period === "week") {
      const start = startOfWeekMonday(ref);
      const end = addDays(start, 6);
      return {
        period: "week",
        label: "This Week",
        startKey: toLocalDateKey(start),
        endKey: toLocalDateKey(end),
        daysCount: 7,
      };
    }

    if (period === "last_month") {
      const prevStart = new Date(year, month - 1, 1, 12, 0, 0, 0);
      const prevEnd = new Date(year, month, 0, 12, 0, 0, 0);
      return {
        period: "last_month",
        label: prevStart.toLocaleString("en-US", { month: "long", year: "numeric" }),
        startKey: toLocalDateKey(prevStart),
        endKey: toLocalDateKey(prevEnd),
        daysCount: prevEnd.getDate(),
      };
    }

    if (period === "all") {
      return {
        period: "all",
        label: "All Time",
        startKey: "0000-01-01",
        endKey: "9999-12-31",
        daysCount: null,
      };
    }

    // Default: current calendar month
    const monthStart = new Date(year, month, 1, 12, 0, 0, 0);
    const monthEnd = new Date(year, month + 1, 0, 12, 0, 0, 0);
    return {
      period: "month",
      label: monthStart.toLocaleString("en-US", { month: "long", year: "numeric" }),
      startKey: toLocalDateKey(monthStart),
      endKey: toLocalDateKey(monthEnd),
      todayKey,
      daysCount: monthEnd.getDate(),
    };
  }

  function filterExpensesByPeriod(expenses, period, now) {
    const bounds = getPeriodBounds(period, now);
    return expenses.filter((e) => e.date >= bounds.startKey && e.date <= bounds.endKey);
  }

  function buildDailySeries(filteredExpenses, period, bounds, now) {
    const ref = now instanceof Date ? now : new Date();
    const todayKey = toLocalDateKey(ref);

    if (period === "all") {
      // Group by YYYY-MM chronologically for all-time trend
      const byMonth = new Map();
      for (const e of filteredExpenses) {
        const ym = e.date.slice(0, 7);
        byMonth.set(ym, roundMoney((byMonth.get(ym) || 0) + e.amount));
      }
      const keys = Array.from(byMonth.keys()).sort();
      if (keys.length === 0) {
        const curYm = todayKey.slice(0, 7);
        keys.push(curYm);
      }
      const monthsShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      return keys.slice(-12).map((ym) => {
        const [y, m] = ym.split("-").map(Number);
        return {
          key: ym,
          label: `${monthsShort[m - 1]} '${String(y).slice(2)}`,
          total: byMonth.get(ym) || 0,
          isToday: ym === todayKey.slice(0, 7),
        };
      });
    }

    const totalsByDay = new Map();
    for (const e of filteredExpenses) {
      totalsByDay.set(e.date, roundMoney((totalsByDay.get(e.date) || 0) + e.amount));
    }

    const series = [];
    const startDate = parseLocalDate(bounds.startKey);
    const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

    for (let i = 0; i < bounds.daysCount; i++) {
      const d = addDays(startDate, i);
      const key = toLocalDateKey(d);
      const label = period === "week" ? weekdayNames[d.getDay()] : String(d.getDate());
      series.push({
        key,
        label,
        total: totalsByDay.get(key) || 0,
        isToday: key === todayKey,
      });
    }
    return series;
  }

  function computeBudgetStatus(monthSpent, monthlyBudget, now) {
    const ref = now instanceof Date ? now : new Date();
    const limit = roundMoney(monthlyBudget) || 0;
    const spent = roundMoney(monthSpent) || 0;
    const daysInMonth = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
    const daysRemaining = Math.max(1, daysInMonth - ref.getDate() + 1);

    if (limit <= 0) {
      return {
        configured: false,
        limit: 0,
        spent,
        remaining: 0,
        usedPct: 0,
        status: "unset",
        daysRemaining,
        dailySafeSpend: 0,
      };
    }

    const remaining = roundMoney(limit - spent);
    const usedPct = Math.round((spent / limit) * 1000) / 10;
    const status = usedPct >= 100 ? "over" : usedPct >= 75 ? "warn" : "ok";
    const dailySafeSpend = remaining > 0 ? roundMoney(remaining / daysRemaining) : 0;

    return {
      configured: true,
      limit,
      spent,
      remaining,
      usedPct,
      status,
      daysRemaining,
      dailySafeSpend,
    };
  }

  function computeReport(data, period, now) {
    const normalized = normalizeData(data);
    const ref = now instanceof Date ? now : new Date();
    const activePeriod = period || "month";
    const bounds = getPeriodBounds(activePeriod, ref);
    const items = filterExpensesByPeriod(normalized.expenses, activePeriod, ref);

    const total = roundMoney(items.reduce((acc, e) => acc + e.amount, 0));
    const count = items.length;

    // Category aggregation
    const catTotals = new Map();
    for (const e of items) {
      const prev = catTotals.get(e.categoryId) || { total: 0, count: 0 };
      catTotals.set(e.categoryId, {
        total: roundMoney(prev.total + e.amount),
        count: prev.count + 1,
      });
    }

    const byCategory = Array.from(catTotals.entries())
      .map(([categoryId, stats]) => {
        const cat = findCategory(normalized.settings, categoryId);
        return {
          id: cat.id,
          name: cat.name,
          emoji: cat.emoji,
          color: cat.color,
          total: stats.total,
          count: stats.count,
          pct: total > 0 ? Math.round((stats.total / total) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.total - a.total);

    const dailySeries = buildDailySeries(items, activePeriod, bounds, ref);

    // Current day / week / month quick metrics for widgets & summary cards
    const todayKey = toLocalDateKey(ref);
    const todayTotal = roundMoney(
      normalized.expenses
        .filter((e) => e.date === todayKey)
        .reduce((acc, e) => acc + e.amount, 0)
    );
    const weekItems = filterExpensesByPeriod(normalized.expenses, "week", ref);
    const weekTotal = roundMoney(weekItems.reduce((acc, e) => acc + e.amount, 0));
    const monthItems = filterExpensesByPeriod(normalized.expenses, "month", ref);
    const monthTotal = roundMoney(monthItems.reduce((acc, e) => acc + e.amount, 0));
    const lastMonthItems = filterExpensesByPeriod(normalized.expenses, "last_month", ref);
    const lastMonthTotal = roundMoney(lastMonthItems.reduce((acc, e) => acc + e.amount, 0));

    let activeDays = bounds.daysCount;
    if (activePeriod === "month") {
      activeDays = ref.getDate();
    } else if (activePeriod === "week") {
      const start = startOfWeekMonday(ref);
      activeDays = Math.max(1, Math.round((parseLocalDate(todayKey) - start) / 86400000) + 1);
    } else if (activePeriod === "all") {
      const uniqueDays = new Set(items.map((e) => e.date));
      activeDays = Math.max(1, uniqueDays.size);
    }

    const avgPerDay = count > 0 ? roundMoney(total / Math.max(1, activeDays)) : 0;
    const avgPerExpense = count > 0 ? roundMoney(total / count) : 0;

    const budget = computeBudgetStatus(
      activePeriod === "last_month" ? total : monthTotal,
      normalized.settings.monthlyBudget,
      ref
    );

    return {
      period: activePeriod,
      label: bounds.label,
      bounds,
      total,
      count,
      avgPerDay,
      avgPerExpense,
      todayTotal,
      weekTotal,
      monthTotal,
      lastMonthTotal,
      byCategory,
      dailySeries,
      budget,
      expenses: items,
    };
  }

  function escapeCsvCell(value, neutralizeFormula) {
    let str = value === null || value === undefined ? "" : String(value);
    if (neutralizeFormula && /^[=+\-@\t\r]/.test(str)) {
      str = "'" + str;
    }
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function generateCSV(data, period, now) {
    const normalized = normalizeData(data);
    const items = period && period !== "all"
      ? filterExpensesByPeriod(normalized.expenses, period, now)
      : normalized.expenses;

    const headers = ["Date", "Time", "Category", "Note", "Amount", "Currency", "Source", "ID"];
    const rows = [headers.join(",")];

    for (const e of items) {
      const cat = findCategory(normalized.settings, e.categoryId);
      let timeStr = "";
      if (e.createdAt) {
        const d = new Date(e.createdAt);
        if (!Number.isNaN(d.getTime())) {
          timeStr = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
        }
      }
      const cols = [
        escapeCsvCell(e.date, false),
        escapeCsvCell(timeStr, false),
        escapeCsvCell(`${cat.emoji} ${cat.name}`, true),
        escapeCsvCell(e.note || "", true),
        e.amount.toFixed(2),
        escapeCsvCell(normalized.settings.currency, true),
        escapeCsvCell(e.source || "manual", true),
        escapeCsvCell(e.id, false),
      ];
      rows.push(cols.join(","));
    }

    // UTF-8 BOM ensures Excel opens currency symbols and emojis cleanly
    return "\uFEFF" + rows.join("\r\n");
  }

  // ---------------------------------------------------------------------------
  // Interactive HTML Reporting Dashboard (Self-Contained, Zero CDN)
  // ---------------------------------------------------------------------------

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderReportHTML(data, options) {
    const normalized = normalizeData(data);
    const opts = options || {};
    const mode = opts.mode || "scriptable"; // "scriptable" | "browser"
    const initialPeriod = opts.initialPeriod || "month";
    const serializedData = JSON.stringify(normalized).replace(/<\//g, "<\\/");

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover" />
<title>Expense Tracker &amp; Reports</title>
<style>
  :root {
    --bg: #0b1120;
    --card: #111827;
    --card-2: #1e293b;
    --border: rgba(148, 163, 184, 0.16);
    --text: #f8fafc;
    --muted: #94a3b8;
    --accent: #14b8a6;
    --accent-2: #38bdf8;
    --ok: #10b981;
    --warn: #f59e0b;
    --danger: #ef4444;
    --radius: 16px;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body {
    margin: 0;
    padding: env(safe-area-inset-top, 12px) 14px calc(env(safe-area-inset-bottom, 16px) + 72px);
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    line-height: 1.4;
  }
  .container { max-width: 720px; margin: 0 auto; }
  header {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 8px 0 14px;
  }
  h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  .subtitle { color: var(--muted); font-size: 12px; margin-top: 2px; }
  .header-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  button, .btn {
    border: 1px solid var(--border);
    background: var(--card-2);
    color: var(--text);
    padding: 8px 12px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex; align-items: center; gap: 6px;
  }
  button.primary { background: var(--accent); color: #042f2e; border-color: transparent; }
  button.danger { background: rgba(239, 68, 68, 0.16); color: #fca5a5; border-color: rgba(239, 68, 68, 0.35); }
  button.sm { padding: 5px 9px; font-size: 12px; border-radius: 8px; }
  button:active { transform: scale(0.97); }
  .tabs {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px;
    background: var(--card); padding: 5px; border-radius: 12px; border: 1px solid var(--border);
    margin-bottom: 14px;
  }
  .tab {
    background: transparent; border: none; color: var(--muted); padding: 8px 4px;
    border-radius: 8px; font-size: 12px; font-weight: 600; justify-content: center;
  }
  .tab.active { background: var(--card-2); color: var(--text); }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 16px;
    margin-bottom: 14px;
  }
  .card-title {
    font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
    color: var(--muted); margin: 0 0 12px; display: flex; justify-content: space-between; align-items: center;
  }
  .kpi-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
  @media (min-width: 560px) { .kpi-grid { grid-template-columns: repeat(4, 1fr); } }
  .kpi {
    background: rgba(30, 41, 59, 0.55); border: 1px solid var(--border);
    border-radius: 12px; padding: 12px;
  }
  .kpi-label { font-size: 11px; color: var(--muted); font-weight: 600; }
  .kpi-val { font-size: 20px; font-weight: 700; margin-top: 4px; letter-spacing: -0.02em; }
  .kpi-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
  .progress-wrap {
    height: 10px; background: rgba(148, 163, 184, 0.16); border-radius: 999px;
    overflow: hidden; margin: 10px 0 8px;
  }
  .progress-fill { height: 100%; border-radius: 999px; transition: width 0.25s ease; }
  .budget-row { display: flex; justify-content: space-between; font-size: 13px; align-items: baseline; }
  .badge {
    display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
  }
  .badge.ok { background: rgba(16, 185, 129, 0.16); color: #34d399; }
  .badge.warn { background: rgba(245, 158, 11, 0.18); color: #fbbf24; }
  .badge.over { background: rgba(239, 68, 68, 0.18); color: #f87171; }
  .chart-box { width: 100%; overflow-x: auto; }
  .donut-wrap { display: flex; flex-direction: column; gap: 16px; align-items: center; }
  @media (min-width: 520px) { .donut-wrap { flex-direction: row; align-items: flex-start; } }
  .cat-list { width: 100%; flex: 1; display: flex; flex-direction: column; gap: 10px; }
  .cat-row { display: flex; flex-direction: column; gap: 4px; }
  .cat-top { display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; }
  .cat-bar-bg { height: 6px; background: rgba(148,163,184,0.14); border-radius: 999px; overflow: hidden; }
  .cat-bar-fill { height: 100%; border-radius: 999px; }
  .quick-bar { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
  .preset-chip {
    background: rgba(20, 184, 166, 0.12); border: 1px solid rgba(20, 184, 166, 0.35);
    color: #5eead4; padding: 7px 11px; border-radius: 999px; font-size: 12px; font-weight: 600;
  }
  .toolbar { display: flex; gap: 8px; margin-bottom: 10px; flex-wrap: wrap; }
  input, select {
    background: var(--card-2); color: var(--text); border: 1px solid var(--border);
    border-radius: 10px; padding: 8px 10px; font-size: 14px; outline: none;
  }
  input[type="search"] { flex: 1; min-width: 150px; }
  .tx-group-title { font-size: 12px; font-weight: 700; color: var(--muted); margin: 12px 0 6px; }
  .tx-item {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 10px 12px; background: rgba(30, 41, 59, 0.45); border: 1px solid var(--border);
    border-radius: 12px; margin-bottom: 6px;
  }
  .tx-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .tx-icon {
    width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center;
    font-size: 17px; flex-shrink: 0;
  }
  .tx-title { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tx-sub { font-size: 11px; color: var(--muted); }
  .tx-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
  .tx-amount { font-size: 14px; font-weight: 700; }
  .empty { text-align: center; padding: 24px 12px; color: var(--muted); font-size: 13px; }
  .fab {
    position: fixed; right: 18px; bottom: calc(env(safe-area-inset-bottom, 16px) + 16px);
    padding: 12px 18px; border-radius: 999px; font-size: 14px; box-shadow: 0 10px 25px rgba(0,0,0,0.45);
    z-index: 20;
  }
  dialog {
    background: var(--card); color: var(--text); border: 1px solid var(--border);
    border-radius: 18px; padding: 18px; width: min(92vw, 420px);
    box-shadow: 0 24px 48px rgba(0,0,0,0.6);
  }
  dialog::backdrop { background: rgba(2, 6, 23, 0.72); backdrop-filter: blur(4px); }
  .form-row { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; }
  .form-row label { font-size: 12px; color: var(--muted); font-weight: 600; }
  .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
  .toast {
    position: fixed; left: 50%; bottom: 76px; transform: translateX(-50%);
    background: #0f172a; border: 1px solid var(--accent); color: var(--text);
    padding: 8px 14px; border-radius: 999px; font-size: 13px; font-weight: 600;
    opacity: 0; pointer-events: none; transition: opacity 0.2s; z-index: 40;
  }
  .toast.show { opacity: 1; }
</style>
</head>
<body>
<div class="container">
  <header>
    <div>
      <h1>Expense Report</h1>
      <div class="subtitle" id="periodSubtitle">Loading...</div>
    </div>
    <div class="header-actions">
      <button id="btnExportCsv" title="Export CSV for Excel">📤 CSV</button>
      <button id="btnSettings" title="Settings &amp; Budget">⚙️</button>
    </div>
  </header>

  <div class="quick-bar" id="quickBar"></div>

  <div class="tabs" id="periodTabs">
    <button class="tab" data-period="week">This Week</button>
    <button class="tab active" data-period="month">This Month</button>
    <button class="tab" data-period="last_month">Last Month</button>
    <button class="tab" data-period="all">All Time</button>
  </div>

  <div class="card" id="summaryCard">
    <div class="kpi-grid" id="kpiGrid"></div>
    <div id="budgetSection" style="margin-top:14px;"></div>
  </div>

  <div class="card">
    <div class="card-title">
      <span id="trendTitle">Spending Trend</span>
      <span id="trendMeta" style="font-weight:500;text-transform:none;"></span>
    </div>
    <div class="chart-box" id="trendChart"></div>
  </div>

  <div class="card">
    <div class="card-title">
      <span>Category Breakdown</span>
      <span id="catMeta" style="font-weight:500;text-transform:none;"></span>
    </div>
    <div class="donut-wrap">
      <div id="donutChart"></div>
      <div class="cat-list" id="categoryList"></div>
    </div>
  </div>

  <div class="card">
    <div class="card-title">
      <span>Transactions</span>
      <span id="txCountMeta" style="font-weight:500;text-transform:none;"></span>
    </div>
    <div class="toolbar">
      <input type="search" id="searchInput" placeholder="Search notes or categories..." />
      <select id="categoryFilter"><option value="">All Categories</option></select>
    </div>
    <div id="txList"></div>
  </div>
</div>

<button class="primary fab" id="btnAdd">+ Log Expense</button>
<div class="toast" id="toast"></div>

<dialog id="expenseModal">
  <form method="dialog" id="expenseForm">
    <h3 style="margin:0 0 14px;" id="modalTitle">Log Expense</h3>
    <input type="hidden" id="editId" />
    <div class="form-row">
      <label for="expAmount">Amount</label>
      <input id="expAmount" type="number" step="0.01" min="0.01" inputmode="decimal" required placeholder="0.00" />
    </div>
    <div class="form-row">
      <label for="expCategory">Category</label>
      <select id="expCategory"></select>
    </div>
    <div class="form-row">
      <label for="expNote">Note (optional)</label>
      <input id="expNote" type="text" placeholder="e.g. Iced Latte, Uber to office" />
    </div>
    <div class="form-row">
      <label for="expDate">Date</label>
      <input id="expDate" type="date" required />
    </div>
    <div class="modal-actions">
      <button type="button" id="cancelExpenseBtn">Cancel</button>
      <button type="submit" class="primary">Save</button>
    </div>
  </form>
</dialog>

<dialog id="settingsModal">
  <form method="dialog" id="settingsForm">
    <h3 style="margin:0 0 14px;">Widget &amp; Budget Settings</h3>
    <div class="form-row">
      <label for="setCurrency">Currency Symbol</label>
      <input id="setCurrency" type="text" maxlength="6" placeholder="$ or ₹" required />
    </div>
    <div class="form-row">
      <label for="setBudget">Monthly Budget (0 to disable)</label>
      <input id="setBudget" type="number" step="1" min="0" inputmode="decimal" required />
    </div>
    <div class="form-row">
      <label>Widget Quick-Tap Presets (4 buttons)</label>
      <div id="presetInputs" style="display:flex;flex-direction:column;gap:8px;"></div>
    </div>
    <div class="modal-actions">
      <button type="button" id="cancelSettingsBtn">Cancel</button>
      <button type="submit" class="primary">Save Settings</button>
    </div>
  </form>
</dialog>

<dialog id="deleteModal">
  <form method="dialog" id="deleteForm">
    <h3 style="margin:0 0 8px;">Delete Expense?</h3>
    <p id="deleteModalText" style="margin:0 0 14px;color:var(--muted);font-size:14px;"></p>
    <input type="hidden" id="deleteId" />
    <div class="modal-actions">
      <button type="button" id="cancelDeleteBtn">Cancel</button>
      <button type="submit" class="danger">Delete</button>
    </div>
  </form>
</dialog>

<script>
(function () {
  const HOST_MODE = ${JSON.stringify(mode)};
  let appData = ${serializedData};
  let activePeriod = ${JSON.stringify(initialPeriod)};
  let searchQuery = "";
  let filterCatId = "";

  function pad2(n) { return String(n).padStart(2, "0"); }
  function localDateKey(d) {
    const dt = d || new Date();
    return dt.getFullYear() + "-" + pad2(dt.getMonth() + 1) + "-" + pad2(dt.getDate());
  }
  function parseDate(k) {
    const p = k.split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2], 12, 0, 0, 0);
  }
  function addDays(d, delta) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, 12, 0, 0, 0);
  }
  function startOfWeek(d) {
    const day = d.getDay();
    return addDays(d, day === 0 ? -6 : 1 - day);
  }
  function round2(n) { return Math.round(Number(n) * 100) / 100; }
  function fmtMoney(n) {
    const cur = (appData.settings && appData.settings.currency) || "$";
    const val = Number(n) || 0;
    const sign = val < 0 ? "-" : "";
    return sign + cur + Math.abs(val).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function findCat(id) {
    const cats = appData.settings.categories || [];
    return cats.find(c => c.id === id) || cats[cats.length - 1] || { id: "other", name: "Other", emoji: "📦", color: "#64748b" };
  }
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(window.__toastTimer);
    window.__toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function getBounds(period) {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth();
    if (period === "week") {
      const s = startOfWeek(now);
      return { label: "This Week", startKey: localDateKey(s), endKey: localDateKey(addDays(s, 6)), daysCount: 7 };
    }
    if (period === "last_month") {
      const s = new Date(y, m - 1, 1, 12), e = new Date(y, m, 0, 12);
      return { label: s.toLocaleString("en-US", { month: "long", year: "numeric" }), startKey: localDateKey(s), endKey: localDateKey(e), daysCount: e.getDate() };
    }
    if (period === "all") {
      return { label: "All Time", startKey: "0000-01-01", endKey: "9999-12-31", daysCount: null };
    }
    const s = new Date(y, m, 1, 12), e = new Date(y, m + 1, 0, 12);
    return { label: s.toLocaleString("en-US", { month: "long", year: "numeric" }), startKey: localDateKey(s), endKey: localDateKey(e), daysCount: e.getDate() };
  }

  function computeViewReport() {
    const now = new Date();
    const todayKey = localDateKey(now);
    const bounds = getBounds(activePeriod);
    const all = (appData.expenses || []).slice().sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : String(b.createdAt).localeCompare(String(a.createdAt))));
    const items = all.filter(e => e.date >= bounds.startKey && e.date <= bounds.endKey);
    const total = round2(items.reduce((s, e) => s + e.amount, 0));

    const catMap = new Map();
    items.forEach(e => {
      const p = catMap.get(e.categoryId) || { total: 0, count: 0 };
      catMap.set(e.categoryId, { total: round2(p.total + e.amount), count: p.count + 1 });
    });
    const byCategory = Array.from(catMap.entries()).map(([id, st]) => {
      const c = findCat(id);
      return { ...c, total: st.total, count: st.count, pct: total > 0 ? Math.round((st.total / total) * 1000) / 10 : 0 };
    }).sort((a, b) => b.total - a.total);

    let series = [];
    if (activePeriod === "all") {
      const mMap = new Map();
      items.forEach(e => { const ym = e.date.slice(0, 7); mMap.set(ym, round2((mMap.get(ym) || 0) + e.amount)); });
      const keys = Array.from(mMap.keys()).sort();
      if (!keys.length) keys.push(todayKey.slice(0, 7));
      const mNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      series = keys.slice(-12).map(ym => {
        const [yy, mm] = ym.split("-").map(Number);
        return { key: ym, label: mNames[mm - 1] + " '" + String(yy).slice(2), total: mMap.get(ym) || 0, isToday: ym === todayKey.slice(0, 7) };
      });
    } else {
      const dMap = new Map();
      items.forEach(e => dMap.set(e.date, round2((dMap.get(e.date) || 0) + e.amount)));
      const start = parseDate(bounds.startKey);
      const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      for (let i = 0; i < bounds.daysCount; i++) {
        const d = addDays(start, i);
        const k = localDateKey(d);
        series.push({ key: k, label: activePeriod === "week" ? wd[d.getDay()] : String(d.getDate()), total: dMap.get(k) || 0, isToday: k === todayKey });
      }
    }

    const monthBounds = getBounds("month");
    const monthTotal = round2(all.filter(e => e.date >= monthBounds.startKey && e.date <= monthBounds.endKey).reduce((s, e) => s + e.amount, 0));
    const todayTotal = round2(all.filter(e => e.date === todayKey).reduce((s, e) => s + e.amount, 0));
    const budgetLimit = Number(appData.settings.monthlyBudget) || 0;
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const daysRemaining = Math.max(1, daysInMonth - now.getDate() + 1);
    const budgetSpent = activePeriod === "last_month" ? total : monthTotal;
    const remaining = round2(budgetLimit - budgetSpent);
    const usedPct = budgetLimit > 0 ? Math.round((budgetSpent / budgetLimit) * 1000) / 10 : 0;

    return {
      bounds, items, total, count: items.length, byCategory, series,
      todayTotal, monthTotal,
      avgPerDay: items.length ? round2(total / Math.max(1, activePeriod === "month" ? now.getDate() : (bounds.daysCount || new Set(items.map(e => e.date)).size))) : 0,
      budget: { limit: budgetLimit, spent: budgetSpent, remaining, usedPct, daysRemaining, dailySafe: remaining > 0 ? round2(remaining / daysRemaining) : 0 }
    };
  }

  function sendToHost(action, payload) {
    if (HOST_MODE === "scriptable") {
      const encoded = encodeURIComponent(JSON.stringify(payload || {}));
      window.location.href = "expense://" + action + "?payload=" + encoded;
      return;
    }
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "expense-host-action", action, payload }, "*");
      return;
    }
    if (typeof window.__browserHostAction === "function") {
      window.__browserHostAction(action, payload, appData, (next) => {
        appData = next;
        renderAll();
      });
    }
  }

  window.addEventListener("message", (ev) => {
    if (ev.data && ev.data.type === "expense-sync-data") {
      window.__syncData(ev.data.data, ev.data.toast || "");
    }
  });

  window.__syncData = function (nextData, toastMessage) {
    appData = nextData;
    renderAll();
    if (toastMessage) showToast(toastMessage);
  };

  function renderTrendSVG(series) {
    const maxVal = Math.max(1, ...series.map(s => s.total));
    const w = 360;
    const h = 156;
    const padB = 24, padT = 16, chartH = h - padB - padT;
    const colW = w / Math.max(1, series.length);
    const barW = Math.min(26, Math.max(5, colW * 0.62));

    let bars = "";
    series.forEach((pt, idx) => {
      const barH = pt.total > 0 ? Math.max(4, (pt.total / maxVal) * chartH) : 2;
      const x = idx * colW + (colW - barW) / 2;
      const y = padT + chartH - barH;
      const fill = pt.isToday ? "#38bdf8" : pt.total > 0 ? "#14b8a6" : "rgba(148,163,184,0.18)";
      const showLabel = series.length <= 12 || idx % 5 === 0 || pt.isToday || idx === series.length - 1;
      bars += '<g>';
      bars += '<title>' + pt.key + ': ' + fmtMoney(pt.total) + '</title>';
      bars += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + barH.toFixed(1) + '" rx="3" fill="' + fill + '" />';
      if (showLabel) {
        bars += '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" font-size="9.5" fill="' + (pt.isToday ? "#38bdf8" : "#94a3b8") + '">' + pt.label + '</text>';
      }
      bars += '</g>';
    });
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;display:block;">' + bars + '</svg>';
  }

  function renderDonutSVG(byCategory, total) {
    const size = 148, cx = 74, cy = 74, r = 52, circ = 2 * Math.PI * r;
    if (!byCategory.length || total <= 0) {
      return '<svg width="148" height="148" viewBox="0 0 148 148"><circle cx="74" cy="74" r="52" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="18"/><text x="74" y="78" text-anchor="middle" fill="#94a3b8" font-size="12">No data</text></svg>';
    }
    let offset = 0;
    let segs = "";
    byCategory.forEach(cat => {
      const len = (cat.total / total) * circ;
      segs += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + cat.color + '" stroke-width="18" stroke-dasharray="' + len.toFixed(2) + ' ' + circ.toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 ' + cx + ' ' + cy + ')" />';
      offset += len;
    });
    return '<svg width="148" height="148" viewBox="0 0 148 148">' + segs + '<text x="74" y="70" text-anchor="middle" fill="#94a3b8" font-size="10" font-weight="600">TOTAL</text><text x="74" y="88" text-anchor="middle" fill="#f8fafc" font-size="14" font-weight="700">' + fmtMoney(total) + '</text></svg>';
  }

  function renderAll() {
    const r = computeViewReport();
    document.getElementById("periodSubtitle").textContent = r.bounds.label + " • " + r.count + " expense" + (r.count === 1 ? "" : "s");

    // Quick-tap category chips (asks for amount)
    const qb = document.getElementById("quickBar");
    qb.innerHTML = "";
    (appData.settings.presets || []).forEach(p => {
      const btn = document.createElement("button");
      btn.className = "preset-chip";
      btn.textContent = "+ " + p.emoji + " " + p.label;
      btn.onclick = () => openExpenseModal(null, { categoryId: p.categoryId, note: p.label });
      qb.appendChild(btn);
    });

    // Tabs
    document.querySelectorAll("#periodTabs .tab").forEach(t => {
      t.classList.toggle("active", t.dataset.period === activePeriod);
    });

    // KPIs
    document.getElementById("kpiGrid").innerHTML = [
      { label: r.bounds.label, val: fmtMoney(r.total), sub: r.count + " entries" },
      { label: "Today", val: fmtMoney(r.todayTotal), sub: localDateKey() },
      { label: "Daily Avg", val: fmtMoney(r.avgPerDay), sub: "per active day" },
      { label: "Top Category", val: r.byCategory[0] ? r.byCategory[0].emoji + " " + fmtMoney(r.byCategory[0].total) : "—", sub: r.byCategory[0] ? r.byCategory[0].name : "No spend yet" }
    ].map(k => '<div class="kpi"><div class="kpi-label">' + k.label + '</div><div class="kpi-val">' + k.val + '</div><div class="kpi-sub">' + k.sub + '</div></div>').join("");

    // Budget bar
    const b = r.budget;
    const bs = document.getElementById("budgetSection");
    if (b.limit > 0) {
      const statusCls = b.usedPct >= 100 ? "over" : b.usedPct >= 75 ? "warn" : "ok";
      const barColor = b.usedPct >= 100 ? "var(--danger)" : b.usedPct >= 75 ? "var(--warn)" : "var(--ok)";
      const remainLabel = b.remaining >= 0 ? fmtMoney(b.remaining) + " left" : "Over by " + fmtMoney(Math.abs(b.remaining));
      bs.innerHTML =
        '<div class="budget-row"><span><strong>Monthly Budget:</strong> ' + fmtMoney(b.spent) + ' / ' + fmtMoney(b.limit) + '</span><span class="badge ' + statusCls + '">' + b.usedPct + '% • ' + remainLabel + '</span></div>' +
        '<div class="progress-wrap"><div class="progress-fill" style="width:' + Math.min(100, b.usedPct) + '%;background:' + barColor + '"></div></div>' +
        (activePeriod !== "last_month" ? '<div class="subtitle">Safe daily spend (' + b.daysRemaining + 'd left): <strong>' + fmtMoney(b.dailySafe) + '/day</strong></div>' : "");
    } else {
      bs.innerHTML = '<div class="subtitle">No monthly budget set. Tap ⚙️ to configure a budget.</div>';
    }

    // Charts
    document.getElementById("trendMeta").textContent = activePeriod === "all" ? "Monthly totals" : "Daily totals";
    document.getElementById("trendChart").innerHTML = renderTrendSVG(r.series);
    document.getElementById("catMeta").textContent = r.byCategory.length + " active";
    document.getElementById("donutChart").innerHTML = renderDonutSVG(r.byCategory, r.total);

    const catList = document.getElementById("categoryList");
    if (!r.byCategory.length) {
      catList.innerHTML = '<div class="empty">No expenses in this period yet.</div>';
    } else {
      catList.innerHTML = r.byCategory.map(c =>
        '<div class="cat-row"><div class="cat-top"><span>' + c.emoji + ' ' + c.name + ' <span style="color:var(--muted);font-weight:500;">(' + c.count + ')</span></span><span>' + fmtMoney(c.total) + ' • ' + c.pct + '%</span></div>' +
        '<div class="cat-bar-bg"><div class="cat-bar-fill" style="width:' + c.pct + '%;background:' + c.color + '"></div></div></div>'
      ).join("");
    }

    // Category filter dropdown
    const sel = document.getElementById("categoryFilter");
    const prevVal = filterCatId;
    sel.innerHTML = '<option value="">All Categories</option>' + (appData.settings.categories || []).map(c => '<option value="' + c.id + '">' + c.emoji + ' ' + c.name + '</option>').join("");
    sel.value = prevVal;

    // Transactions list
    const q = searchQuery.trim().toLowerCase();
    const filtered = r.items.filter(e => {
      if (filterCatId && e.categoryId !== filterCatId) return false;
      if (!q) return true;
      const c = findCat(e.categoryId);
      return (e.note || "").toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || e.date.includes(q);
    });
    document.getElementById("txCountMeta").textContent = filtered.length + " shown";
    const txList = document.getElementById("txList");
    if (!filtered.length) {
      txList.innerHTML = '<div class="empty">No matching transactions. Tap "+ Log Expense" to add one.</div>';
    } else {
      const grouped = new Map();
      filtered.forEach(e => {
        if (!grouped.has(e.date)) grouped.set(e.date, []);
        grouped.get(e.date).push(e);
      });
      txList.innerHTML = "";
      grouped.forEach((arr, dateKey) => {
        const hdr = document.createElement("div");
        hdr.className = "tx-group-title";
        const daySum = arr.reduce((s, x) => s + x.amount, 0);
        hdr.textContent = dateKey + "  •  " + fmtMoney(daySum);
        txList.appendChild(hdr);
        arr.forEach(e => {
          const c = findCat(e.categoryId);
          const row = document.createElement("div");
          row.className = "tx-item";
          row.innerHTML =
            '<div class="tx-left"><div class="tx-icon" style="background:' + c.color + '22;">' + c.emoji + '</div>' +
            '<div style="min-width:0;"><div class="tx-title">' + (e.note ? escapeHtmlText(e.note) : c.name) + '</div>' +
            '<div class="tx-sub">' + c.name + (e.source === "preset" ? " • Quick Tap" : "") + '</div></div></div>' +
            '<div class="tx-right"><span class="tx-amount">' + fmtMoney(e.amount) + '</span>' +
            '<button class="sm" data-edit="' + e.id + '">Edit</button>' +
            '<button class="sm danger" data-del="' + e.id + '">✕</button></div>';
          row.querySelector("[data-edit]").onclick = () => openExpenseModal(e);
          row.querySelector("[data-del]").onclick = () => openDeleteModal(e);
          txList.appendChild(row);
        });
      });
    }
  }

  function escapeHtmlText(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function openExpenseModal(existing, defaults) {
    const def = defaults || {};
    const modal = document.getElementById("expenseModal");
    const catSel = document.getElementById("expCategory");
    catSel.innerHTML = (appData.settings.categories || []).map(c => '<option value="' + c.id + '">' + c.emoji + ' ' + c.name + '</option>').join("");
    document.getElementById("modalTitle").textContent = existing ? "Edit Expense" : (def.note ? "Log " + def.note : "Log Expense");
    document.getElementById("editId").value = existing ? existing.id : "";
    document.getElementById("expAmount").value = existing ? existing.amount : "";
    document.getElementById("expCategory").value = existing
      ? existing.categoryId
      : (def.categoryId || (appData.settings.categories[0] && appData.settings.categories[0].id) || "other");
    document.getElementById("expNote").value = existing ? (existing.note || "") : (def.note || "");
    document.getElementById("expDate").value = existing ? existing.date : localDateKey();
    modal.showModal();
    setTimeout(() => document.getElementById("expAmount").focus(), 40);
  }

  function openDeleteModal(expense) {
    const c = findCat(expense.categoryId);
    const label = expense.note ? expense.note : c.name;
    document.getElementById("deleteId").value = expense.id;
    document.getElementById("deleteModalText").textContent =
      "Remove " + c.emoji + " " + label + " (" + fmtMoney(expense.amount) + ") from " + expense.date + "?";
    document.getElementById("deleteModal").showModal();
  }

  function openSettingsModal() {
    const modal = document.getElementById("settingsModal");
    document.getElementById("setCurrency").value = appData.settings.currency || "$";
    document.getElementById("setBudget").value = appData.settings.monthlyBudget ?? 1500;
    const container = document.getElementById("presetInputs");
    container.innerHTML = "";
    const cats = appData.settings.categories || [];
    (appData.settings.presets || []).slice(0, 4).forEach((p, idx) => {
      const row = document.createElement("div");
      row.style.cssText = "display:grid;grid-template-columns:46px 1fr 1fr;gap:6px;";
      row.innerHTML =
        '<input data-p="emoji" data-idx="' + idx + '" value="' + escapeHtmlText(p.emoji) + '" maxlength="4" />' +
        '<input data-p="label" data-idx="' + idx + '" value="' + escapeHtmlText(p.label) + '" placeholder="Label" />' +
        '<select data-p="cat" data-idx="' + idx + '">' + cats.map(c => '<option value="' + c.id + '"' + (c.id === p.categoryId ? " selected" : "") + '>' + c.emoji + ' ' + c.name + '</option>').join("") + '</select>';
      container.appendChild(row);
    });
    modal.showModal();
  }

  // Event bindings
  document.getElementById("periodTabs").onclick = (ev) => {
    const btn = ev.target.closest(".tab");
    if (!btn) return;
    activePeriod = btn.dataset.period;
    renderAll();
  };
  document.getElementById("searchInput").oninput = (ev) => { searchQuery = ev.target.value; renderAll(); };
  document.getElementById("categoryFilter").onchange = (ev) => { filterCatId = ev.target.value; renderAll(); };
  document.getElementById("btnAdd").onclick = () => openExpenseModal(null);
  document.getElementById("btnSettings").onclick = openSettingsModal;
  document.getElementById("cancelExpenseBtn").onclick = () => document.getElementById("expenseModal").close();
  document.getElementById("cancelSettingsBtn").onclick = () => document.getElementById("settingsModal").close();
  document.getElementById("cancelDeleteBtn").onclick = () => document.getElementById("deleteModal").close();

  document.getElementById("deleteForm").onsubmit = (ev) => {
    ev.preventDefault();
    const id = document.getElementById("deleteId").value;
    document.getElementById("deleteModal").close();
    if (id) sendToHost("delete", { id });
  };

  document.getElementById("expenseForm").onsubmit = (ev) => {
    ev.preventDefault();
    const id = document.getElementById("editId").value;
    const payload = {
      id: id || undefined,
      amount: parseFloat(document.getElementById("expAmount").value),
      categoryId: document.getElementById("expCategory").value,
      note: document.getElementById("expNote").value,
      date: document.getElementById("expDate").value
    };
    document.getElementById("expenseModal").close();
    sendToHost(id ? "update" : "add", payload);
  };

  document.getElementById("settingsForm").onsubmit = (ev) => {
    ev.preventDefault();
    const presets = (appData.settings.presets || []).slice(0, 4).map((orig, idx) => ({
      id: orig.id,
      emoji: document.querySelector('[data-p="emoji"][data-idx="' + idx + '"]').value.trim() || orig.emoji,
      label: document.querySelector('[data-p="label"][data-idx="' + idx + '"]').value.trim() || orig.label,
      amount: orig.amount || 1,
      categoryId: document.querySelector('[data-p="cat"][data-idx="' + idx + '"]').value
    }));
    const payload = {
      currency: document.getElementById("setCurrency").value.trim() || "$",
      monthlyBudget: Math.max(0, parseFloat(document.getElementById("setBudget").value) || 0),
      presets
    };
    document.getElementById("settingsModal").close();
    sendToHost("settings", payload);
  };

  document.getElementById("btnExportCsv").onclick = () => {
    sendToHost("export", { period: activePeriod });
  };

  renderAll();
})();
</script>
</body>
</html>`;
  }

  // ---------------------------------------------------------------------------
  // Scriptable iOS Runtime (Widgets, URL Actions, Storage, WebView Bridge)
  // ---------------------------------------------------------------------------

  function createStorage(fmOverride) {
    let fm = fmOverride;
    if (!fm) {
      try {
        fm = FileManager.iCloud();
        fm.documentsDirectory();
      } catch (_) {
        fm = FileManager.local();
      }
    }
    const docsDir = fm.documentsDirectory();
    const dirPath = fm.joinPath(docsDir, DATA_DIR_NAME);
    const filePath = fm.joinPath(dirPath, DATA_FILE_NAME);
    const widgetStatePath = fm.joinPath(dirPath, "widget-state.json");

    async function load() {
      if (!fm.fileExists(dirPath)) {
        fm.createDirectory(dirPath, true);
      }
      if (!fm.fileExists(filePath)) {
        const fresh = createDefaultData();
        save(fresh);
        return fresh;
      }
      if (typeof fm.isFileStoredIniCloud === "function" && fm.isFileStoredIniCloud(filePath)) {
        if (typeof fm.isFileDownloaded === "function" && !fm.isFileDownloaded(filePath)) {
          await fm.downloadFileFromiCloud(filePath);
        }
      }
      try {
        const raw = fm.readString(filePath);
        return normalizeData(JSON.parse(raw));
      } catch (_) {
        return createDefaultData();
      }
    }

    function save(data) {
      if (!fm.fileExists(dirPath)) {
        fm.createDirectory(dirPath, true);
      }
      const normalized = normalizeData(data);
      fm.writeString(filePath, JSON.stringify(normalized, null, 2));
      return normalized;
    }

    function writeExportCsv(csvText, period) {
      const localFm = fmOverride || FileManager.local();
      const tempDir = typeof localFm.temporaryDirectory === "function"
        ? localFm.temporaryDirectory()
        : dirPath;
      const stamp = toLocalDateKey(new Date());
      const fileName = `expenses-${period || "all"}-${stamp}.csv`;
      const outPath = localFm.joinPath(tempDir, fileName);
      localFm.writeString(outPath, csvText);
      return outPath;
    }

    function saveWidgetFamily(family) {
      if (!family) return;
      try {
        if (!fm.fileExists(dirPath)) {
          fm.createDirectory(dirPath, true);
        }
        fm.writeString(widgetStatePath, JSON.stringify({ widgetFamily: String(family) }));
      } catch (_) {}
    }

    function loadWidgetFamily() {
      try {
        if (!fm.fileExists(widgetStatePath)) return null;
        const parsed = JSON.parse(fm.readString(widgetStatePath));
        return parsed && parsed.widgetFamily ? String(parsed.widgetFamily) : null;
      } catch (_) {
        return null;
      }
    }

    return { fm, dirPath, filePath, load, save, writeExportCsv, saveWidgetFamily, loadWidgetFamily };
  }

  function buildScriptableUrl(scriptName, params) {
    const base = `scriptable:///run/${encodeURIComponent(scriptName)}`;
    const pairs = Object.keys(params || {})
      .filter((k) => params[k] !== undefined && params[k] !== null)
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`);
    return pairs.length ? `${base}?${pairs.join("&")}` : base;
  }

  function drawProgressBarImage(pct, fillHex, width, height) {
    const ctx = new DrawContext();
    ctx.size = new Size(width, height);
    ctx.opaque = false;
    ctx.respectScreenScale = true;

    const radius = height / 2;
    const trackPath = new Path();
    trackPath.addRoundedRect(new Rect(0, 0, width, height), radius, radius);
    ctx.setFillColor(new Color("#94a3b8", 0.25));
    ctx.addPath(trackPath);
    ctx.fillPath();

    const clamped = Math.max(0, Math.min(100, pct));
    if (clamped > 0) {
      const fillW = Math.max(height, (clamped / 100) * width);
      const fillPath = new Path();
      fillPath.addRoundedRect(new Rect(0, 0, fillW, height), radius, radius);
      ctx.setFillColor(new Color(fillHex));
      ctx.addPath(fillPath);
      ctx.fillPath();
    }
    return ctx.getImage();
  }

  function getStatusHex(status) {
    if (status === "over") return "#ef4444";
    if (status === "warn") return "#f59e0b";
    return "#10b981";
  }

  function addTopCategoriesSection(container, report, s, limit, opts) {
    const o = opts || {};
    const catHeader = container.addText("TOP CATEGORIES");
    catHeader.font = Font.boldSystemFont(10);
    catHeader.textColor = o.textMuted;
    container.addSpacer(4);

    const topCats = report.byCategory.slice(0, limit);
    if (topCats.length === 0) {
      const emptyCat = container.addText("No expenses logged this month yet.");
      emptyCat.font = Font.regularSystemFont(12);
      emptyCat.textColor = o.textMuted;
      return;
    }

    for (const c of topCats) {
      const row = container.addStack();
      row.layoutHorizontally();
      row.centerAlignContent();
      const nameTxt = row.addText(`${c.emoji} ${c.name}`);
      nameTxt.font = Font.mediumSystemFont(12);
      nameTxt.textColor = o.textPrimary;
      nameTxt.lineLimit = 1;
      row.addSpacer();
      const valTxt = row.addText(`${formatMoney(c.total, s, { compact: true })} (${c.pct}%)`);
      valTxt.font = Font.semiboldSystemFont(12);
      valTxt.textColor = o.textMuted;
      if (o.showBars) {
        container.addSpacer(2);
        const bw = o.barWidth || 260;
        const catBar = container.addImage(drawProgressBarImage(c.pct, c.color || "#14b8a6", bw, 4));
        catBar.imageSize = new Size(bw, 4);
      }
      container.addSpacer(o.showBars ? 5 : 3);
    }
  }

  function addRecentExpensesSection(container, expenses, s, now, limit, opts) {
    const o = opts || {};
    const recHeader = container.addText("RECENT EXPENSES");
    recHeader.font = Font.boldSystemFont(10);
    recHeader.textColor = o.textMuted;
    container.addSpacer(4);

    const recents = expenses.slice(0, limit);
    if (recents.length === 0) {
      const emptyRec = container.addText("Tap a preset below to log instantly.");
      emptyRec.font = Font.regularSystemFont(12);
      emptyRec.textColor = o.textMuted;
      return;
    }

    for (const e of recents) {
      const c = findCategory(s, e.categoryId);
      const row = container.addStack();
      row.layoutHorizontally();
      row.centerAlignContent();
      const lbl = row.addText(`${formatShortDate(e.date, now)} • ${c.emoji} ${e.note || c.name}`);
      lbl.font = Font.regularSystemFont(12);
      lbl.textColor = o.textPrimary;
      lbl.lineLimit = 1;
      row.addSpacer();
      const amt = row.addText(formatMoney(e.amount, s, { compact: true }));
      amt.font = Font.semiboldSystemFont(12);
      amt.textColor = o.textPrimary;
      container.addSpacer(o.spacing || 2);
    }
  }

  function normalizeWidgetFamily(widgetFamily, widgetParam) {
    const param = String(widgetParam || "").trim();
    const candidate = /^(small|medium|large|extraLarge|extralarge|xl)$/i.test(param)
      ? param
      : String(widgetFamily || "medium").trim();
    if (/^extra.?large$|^xl$/i.test(candidate)) return "extraLarge";
    if (/^large$/i.test(candidate)) return "large";
    if (/^small$/i.test(candidate)) return "small";
    return "medium";
  }

  async function buildWidget(data, widgetFamily, scriptName, widgetParam, now) {
    const normalized = normalizeData(data);
    const report = computeReport(normalized, "month", now);
    const s = normalized.settings;
    const b = report.budget;
    const family = normalizeWidgetFamily(widgetFamily, widgetParam);

    const widget = new ListWidget();
    widget.backgroundColor = Color.dynamic(new Color("#f8fafc"), new Color("#0f172a"));
    widget.setPadding(12, 14, 12, 14);

    const textPrimary = Color.dynamic(new Color("#0f172a"), new Color("#f8fafc"));
    const textMuted = Color.dynamic(new Color("#64748b"), new Color("#94a3b8"));
    const chipBg = Color.dynamic(new Color("#e2e8f0"), new Color("#1e293b"));
    const accentBg = new Color("#14b8a6");
    const accentFg = new Color("#042f2e");
    const statusColor = new Color(getStatusHex(b.status));

    const monthShort = (now || new Date()).toLocaleString("en-US", { month: "short" }).toUpperCase();

    if (family === "small") {
      widget.url = buildScriptableUrl(scriptName, {
        action: widgetParam === "report" ? "report" : "custom",
      });

      const hdr = widget.addText(`EXPENSES • ${monthShort}`);
      hdr.font = Font.boldSystemFont(10);
      hdr.textColor = textMuted;

      widget.addSpacer(4);
      const totalTxt = widget.addText(formatMoney(report.monthTotal, s, { compact: true }));
      totalTxt.font = Font.boldSystemFont(26);
      totalTxt.textColor = textPrimary;
      totalTxt.minimumScaleFactor = 0.7;

      const todayTxt = widget.addText(`Today: ${formatMoney(report.todayTotal, s, { compact: true })}`);
      todayTxt.font = Font.mediumSystemFont(12);
      todayTxt.textColor = textMuted;

      widget.addSpacer(8);
      if (b.configured) {
        const bar = widget.addImage(drawProgressBarImage(b.usedPct, getStatusHex(b.status), 130, 6));
        bar.imageSize = new Size(130, 6);
        widget.addSpacer(4);
        const remTxt = widget.addText(
          b.remaining >= 0
            ? `${formatMoney(b.remaining, s, { compact: true })} left`
            : `Over ${formatMoney(Math.abs(b.remaining), s, { compact: true })}`
        );
        remTxt.font = Font.semiboldSystemFont(11);
        remTxt.textColor = statusColor;
      }

      widget.addSpacer();
      const cta = widget.addText(widgetParam === "report" ? "📊 Tap for Report" : "+ Tap to Log");
      cta.font = Font.semiboldSystemFont(11);
      cta.textColor = new Color("#14b8a6");
      return widget;
    }

    const isXL = family === "extraLarge";
    const isLargeOrXL = family === "large" || isXL;

    // Medium, Large & Extra Large shared header
    const headerRow = widget.addStack();
    headerRow.layoutHorizontally();
    headerRow.centerAlignContent();

    const yearStr = isXL ? ` ${(now || new Date()).getFullYear()}` : "";
    const titleLbl = headerRow.addText(`EXPENSES • ${monthShort}${yearStr}`);
    titleLbl.font = Font.boldSystemFont(11);
    titleLbl.textColor = textMuted;

    headerRow.addSpacer();

    if (isLargeOrXL) {
      const weekPill = headerRow.addStack();
      weekPill.backgroundColor = chipBg;
      weekPill.cornerRadius = 8;
      weekPill.setPadding(3, 8, 3, 8);
      const weekLbl = weekPill.addText(`Week: ${formatMoney(report.weekTotal, s, { compact: true })}`);
      weekLbl.font = Font.semiboldSystemFont(11);
      weekLbl.textColor = textMuted;
      headerRow.addSpacer(6);
    }

    const reportPill = headerRow.addStack();
    reportPill.backgroundColor = chipBg;
    reportPill.cornerRadius = 8;
    reportPill.setPadding(3, 8, 3, 8);
    reportPill.url = buildScriptableUrl(scriptName, { action: "report", family });
    const reportLbl = reportPill.addText(isXL ? "📊 Full Report" : "📊 Report");
    reportLbl.font = Font.semiboldSystemFont(11);
    reportLbl.textColor = textPrimary;

    widget.addSpacer(4);

    // Metrics row
    const metricsRow = widget.addStack();
    metricsRow.layoutHorizontally();
    metricsRow.bottomAlignContent();

    const monthAmt = metricsRow.addText(formatMoney(report.monthTotal, s, { trimZeroDecimals: true }));
    monthAmt.font = Font.boldSystemFont(isXL ? 28 : 24);
    monthAmt.textColor = textPrimary;
    monthAmt.minimumScaleFactor = 0.7;

    metricsRow.addSpacer(isXL ? 14 : 8);

    const subMetrics = metricsRow.addStack();
    subMetrics.layoutVertically();
    const todayLbl = subMetrics.addText(`Today ${formatMoney(report.todayTotal, s, { compact: true })}`);
    todayLbl.font = Font.mediumSystemFont(11);
    todayLbl.textColor = textMuted;

    if (b.configured) {
      const leftLbl = subMetrics.addText(
        b.remaining >= 0
          ? `${formatMoney(b.remaining, s, { compact: true })} left (${b.usedPct}%)`
          : `Over ${formatMoney(Math.abs(b.remaining), s, { compact: true })}`
      );
      leftLbl.font = Font.semiboldSystemFont(11);
      leftLbl.textColor = statusColor;
    }

    if (isLargeOrXL) {
      metricsRow.addSpacer();
      const rightStats = metricsRow.addStack();
      rightStats.layoutVertically();
      const avgLbl = rightStats.addText(`Avg ${formatMoney(report.avgPerDay, s, { compact: true })}/day`);
      avgLbl.font = Font.mediumSystemFont(11);
      avgLbl.textColor = textMuted;
      if (b.configured) {
        const safeLbl = rightStats.addText(
          isXL
            ? `Safe ${formatMoney(b.dailySafeSpend, s, { compact: true })}/day (${b.daysRemaining}d left)`
            : `Safe ${formatMoney(b.dailySafeSpend, s, { compact: true })}/d`
        );
        safeLbl.font = Font.semiboldSystemFont(11);
        safeLbl.textColor = textPrimary;
      }
    }

    if (b.configured) {
      widget.addSpacer(6);
      const barW = isXL ? 660 : 300;
      const barH = isXL ? 8 : 7;
      const barImg = widget.addImage(drawProgressBarImage(b.usedPct, getStatusHex(b.status), barW, barH));
      barImg.imageSize = new Size(barW, barH);
    }

    if (family === "large") {
      widget.addSpacer(10);
      addTopCategoriesSection(widget, report, s, 3, { textPrimary, textMuted, showBars: true, barWidth: 300 });
      widget.addSpacer(8);
      addRecentExpensesSection(widget, normalized.expenses, s, now, 3, { textPrimary, textMuted, spacing: 2 });
    } else if (isXL) {
      widget.addSpacer(12);
      const bodyRow = widget.addStack();
      bodyRow.layoutHorizontally();
      bodyRow.spacing = 18;

      const leftCol = bodyRow.addStack();
      leftCol.layoutVertically();
      addTopCategoriesSection(leftCol, report, s, 5, { textPrimary, textMuted, showBars: true, barWidth: 260 });

      const rightCol = bodyRow.addStack();
      rightCol.layoutVertically();
      addRecentExpensesSection(rightCol, normalized.expenses, s, now, 6, { textPrimary, textMuted, spacing: 4 });
    }

    widget.addSpacer();

    // Quick-tap preset buttons + Custom button
    const btnRow = widget.addStack();
    btnRow.layoutHorizontally();
    btnRow.spacing = isXL ? 8 : 6;

    const presets = s.presets.slice(0, 4);
    for (const p of presets) {
      const btn = btnRow.addStack();
      btn.layoutVertically();
      btn.centerAlignContent();
      btn.backgroundColor = chipBg;
      btn.cornerRadius = 10;
      btn.setPadding(6, isXL ? 10 : 5, 6, isXL ? 10 : 5);
      btn.url = buildScriptableUrl(scriptName, { action: "preset", presetId: p.id, family });

      const top = btn.addText(p.emoji);
      top.font = Font.systemFont(isXL ? 15 : 14);
      top.textColor = textPrimary;
      top.centerAlignText();

      const lbl = btn.addText(p.label);
      lbl.font = Font.semiboldSystemFont(isXL ? 11 : 10);
      lbl.textColor = textPrimary;
      lbl.centerAlignText();
      lbl.lineLimit = 1;
      lbl.minimumScaleFactor = 0.65;
    }

    const customBtn = btnRow.addStack();
    customBtn.layoutVertically();
    customBtn.centerAlignContent();
    customBtn.backgroundColor = accentBg;
    customBtn.cornerRadius = 10;
    customBtn.setPadding(6, isXL ? 12 : 7, 6, isXL ? 12 : 7);
    customBtn.url = buildScriptableUrl(scriptName, { action: "custom", family });

    const plusTxt = customBtn.addText(isXL ? "+ Custom" : "+");
    plusTxt.font = Font.boldSystemFont(isXL ? 12 : 15);
    plusTxt.textColor = accentFg;
    plusTxt.centerAlignText();

    const addLbl = customBtn.addText(isXL ? "Expense" : "Add");
    addLbl.font = Font.boldSystemFont(10);
    addLbl.textColor = accentFg;
    addLbl.centerAlignText();

    if (isLargeOrXL) {
      const csvBtn = btnRow.addStack();
      csvBtn.layoutVertically();
      csvBtn.centerAlignContent();
      csvBtn.backgroundColor = chipBg;
      csvBtn.cornerRadius = 10;
      csvBtn.setPadding(6, isXL ? 10 : 7, 6, isXL ? 10 : 7);
      csvBtn.url = buildScriptableUrl(scriptName, { action: "export", family });

      const ico = csvBtn.addText(isXL ? "📤 Export" : "📤");
      ico.font = Font.systemFont(isXL ? 12 : 14);
      ico.textColor = textPrimary;
      ico.centerAlignText();

      const lbl = csvBtn.addText("CSV");
      lbl.font = Font.semiboldSystemFont(10);
      lbl.textColor = textPrimary;
      lbl.centerAlignText();
    }

    return widget;
  }

  async function promptPresetExpense(data, storage, presetId) {
    const s = data.settings;
    const preset = s.presets.find((p) => p.id === presetId);
    if (!preset) {
      return promptCustomExpense(data, storage, null);
    }
    const cat = findCategory(s, preset.categoryId);
    const a = new Alert();
    a.title = `${preset.emoji} ${preset.label}`;
    a.message = `Enter amount (${s.currency}) • ${cat.emoji} ${cat.name}`;

    const amountField = a.addTextField("Amount", "");
    if (typeof amountField.setDecimalPadKeyboard === "function") {
      amountField.setDecimalPadKeyboard();
    }
    a.addTextField(`Note (default: ${preset.label})`, "");
    a.addAction("Save");
    a.addAction("Save & Open Report");
    a.addCancelAction("Cancel");

    const choice = await a.presentAlert();
    if (choice === -1) return { data, saved: false, openReport: false };

    const rawAmount = parseFloat(a.textFieldValue(0));
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      const err = new Alert();
      err.title = "Invalid Amount";
      err.message = "Please enter an amount greater than 0.";
      err.addAction("OK");
      await err.presentAlert();
      return { data, saved: false, openReport: false };
    }

    const typedNote = String(a.textFieldValue(1) || "").trim();
    const res = addExpense(data, {
      amount: rawAmount,
      categoryId: preset.categoryId,
      note: typedNote || preset.label,
      source: "preset",
    });
    const savedData = storage.save(res.data);
    return { data: savedData, saved: true, entry: res.entry, openReport: choice === 1 };
  }

  async function promptCustomExpense(data, storage, prefill) {
    const s = data.settings;
    const a = new Alert();
    a.title = prefill && prefill.id ? "Edit Expense" : "Quick Log Expense";
    a.message = `Currency: ${s.currency} • Choose a category below to save`;

    const amountField = a.addTextField("Amount (e.g. 12.50)", prefill && prefill.amount ? String(prefill.amount) : "");
    if (typeof amountField.setDecimalPadKeyboard === "function") {
      amountField.setDecimalPadKeyboard();
    }
    a.addTextField("Note (optional)", prefill && prefill.note ? prefill.note : "");

    const quickCats = s.categories.slice(0, 6);
    for (const c of quickCats) {
      a.addAction(`${c.emoji} ${c.name}`);
    }
    a.addAction("More Categories...");
    a.addCancelAction("Cancel");

    const choice = await a.presentAlert();
    if (choice === -1) return { data, saved: false };

    const rawAmount = parseFloat(a.textFieldValue(0));
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      const err = new Alert();
      err.title = "Invalid Amount";
      err.message = "Please enter an amount greater than 0.";
      err.addAction("OK");
      await err.presentAlert();
      return { data, saved: false };
    }

    const note = a.textFieldValue(1);
    let chosenCat = quickCats[choice];

    if (choice === quickCats.length) {
      const rest = s.categories.slice(6);
      const pick = new Alert();
      pick.title = "Select Category";
      for (const c of rest.length ? rest : s.categories) {
        pick.addAction(`${c.emoji} ${c.name}`);
      }
      pick.addCancelAction("Cancel");
      const subIdx = await pick.presentAlert();
      if (subIdx === -1) return { data, saved: false };
      chosenCat = (rest.length ? rest : s.categories)[subIdx];
    }

    const result = prefill && prefill.id
      ? updateExpense(data, prefill.id, { amount: rawAmount, categoryId: chosenCat.id, note })
      : addExpense(data, { amount: rawAmount, categoryId: chosenCat.id, note, source: "custom" });

    const savedData = storage.save(result.data);
    return { data: savedData, saved: true, entry: result.entry, category: chosenCat };
  }

  async function refreshWidgetSafe(data, scriptName, widgetParam, storage, preferredFamily) {
    try {
      const targetFamily = preferredFamily || (storage && storage.loadWidgetFamily && storage.loadWidgetFamily());
      if (!targetFamily) return;
      const w = await buildWidget(data, targetFamily, scriptName, widgetParam, new Date());
      Script.setWidget(w);
    } catch (_) {}
  }

  async function presentReportDashboard(initialData, storage, scriptName, widgetParam, preferredFamily) {
    let data = normalizeData(initialData);
    const wv = new WebView();

    function syncWebView(toastMessage) {
      const js = `window.__syncData(${JSON.stringify(data)}, ${JSON.stringify(toastMessage || "")});`;
      Promise.resolve(wv.evaluateJavaScript(js)).catch(() => {});
    }

    async function handleBridgeUrl(rawUrl) {
      try {
        const match = String(rawUrl).match(/^expense:\/\/([^?]+)(?:\?(.*))?$/);
        if (!match) return;
        const action = match[1];
        const query = match[2] || "";
        const payloadMatch = query.match(/(?:^|&)payload=([^&]*)/);
        const payload = payloadMatch ? JSON.parse(decodeURIComponent(payloadMatch[1])) : {};

        if (action === "add") {
          const res = addExpense(data, payload);
          data = storage.save(res.data);
          syncWebView(`Saved ${formatMoney(res.entry.amount, data.settings)}`);
        } else if (action === "update") {
          const res = updateExpense(data, payload.id, payload);
          data = storage.save(res.data);
          syncWebView("Updated expense");
        } else if (action === "delete") {
          const res = deleteExpense(data, payload.id);
          data = storage.save(res.data);
          syncWebView("Deleted expense");
        } else if (action === "settings") {
          data = storage.save(updateSettings(data, payload));
          syncWebView("Settings saved");
        } else if (action === "export") {
          const period = payload.period || "all";
          const csv = generateCSV(data, period, new Date());
          const csvPath = storage.writeExportCsv(csv, period);
          try {
            await ShareSheet.present([csvPath]);
          } catch (_) {
            if (typeof Pasteboard !== "undefined") {
              Pasteboard.copyString(csv);
            }
            syncWebView("CSV copied to clipboard");
            return;
          }
          syncWebView("CSV ready to share");
        }

        // Keep widget fresh using remembered widget family
        await refreshWidgetSafe(data, scriptName, widgetParam, storage, preferredFamily);
      } catch (err) {
        syncWebView(err.message || "Action failed");
      }
    }

    // Synchronous return false prevents WKWebView navigation to custom scheme
    wv.shouldAllowRequest = (request) => {
      if (request && typeof request.url === "string" && request.url.startsWith("expense://")) {
        void handleBridgeUrl(request.url);
        return false;
      }
      return true;
    };

    const html = renderReportHTML(data, { mode: "scriptable" });
    await wv.loadHTML(html);
    await wv.present(true);
  }

  async function runScriptable(env) {
    const e = env || {};
    const fm = e.fileManager;
    const storage = createStorage(fm);
    let data = await storage.load();
    const scriptName = typeof Script !== "undefined" ? Script.name() : "ExpenseTracker";
    const runsInWidget = typeof config !== "undefined" && config.runsInWidget;
    const widgetFamily = typeof config !== "undefined" ? config.widgetFamily : "medium";
    const queryParams = (typeof args !== "undefined" && args.queryParameters) || {};
    const widgetParam = (typeof args !== "undefined" && args.widgetParameter) || "";

    if (runsInWidget) {
      storage.saveWidgetFamily(widgetFamily);
      const widget = await buildWidget(data, widgetFamily, scriptName, widgetParam, new Date());
      Script.setWidget(widget);
      Script.complete();
      return { mode: "widget", data };
    }

    const action = queryParams.action || "report";
    const activeFamily = queryParams.family || null;

    if (action === "preset" && queryParams.presetId) {
      const res = await promptPresetExpense(data, storage, queryParams.presetId);
      if (res.saved) {
        data = res.data;
        await refreshWidgetSafe(data, scriptName, widgetParam, storage, activeFamily);
        if (res.openReport) {
          await presentReportDashboard(data, storage, scriptName, widgetParam, activeFamily);
        } else if (data.settings.autoCloseOnPreset && typeof App !== "undefined" && typeof App.close === "function") {
          App.close();
        }
      }
      Script.complete();
      return { mode: "preset", saved: res.saved, entry: res.entry || null, data };
    }

    if (action === "custom") {
      const res = await promptCustomExpense(data, storage, null);
      if (res.saved) {
        await refreshWidgetSafe(res.data, scriptName, widgetParam, storage, activeFamily);
      }
      Script.complete();
      return { mode: "custom", saved: res.saved, data: res.data };
    }

    if (action === "export") {
      const csv = generateCSV(data, queryParams.period || "month", new Date());
      const csvPath = storage.writeExportCsv(csv, queryParams.period || "month");
      await ShareSheet.present([csvPath]);
      Script.complete();
      return { mode: "export", csvPath };
    }

    // Default: open full interactive reporting dashboard
    await presentReportDashboard(data, storage, scriptName, widgetParam, activeFamily);
    Script.complete();
    return { mode: "report", data };
  }

  // ---------------------------------------------------------------------------
  // Exports & Auto-Execution
  // ---------------------------------------------------------------------------

  const api = {
    DEFAULT_CATEGORIES,
    DEFAULT_PRESETS,
    DEFAULT_SETTINGS,
    toLocalDateKey,
    parseLocalDate,
    roundMoney,
    formatMoney,
    createDefaultData,
    normalizeData,
    findCategory,
    addExpense,
    updateExpense,
    deleteExpense,
    logPreset,
    updateSettings,
    getPeriodBounds,
    filterExpensesByPeriod,
    computeBudgetStatus,
    computeReport,
    generateCSV,
    renderReportHTML,
    buildScriptableUrl,
    buildWidget,
    createStorage,
    runScriptable,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else if (typeof window !== "undefined") {
    window.ExpenseTrackerCore = api;
  }

  const isScriptableRuntime =
    typeof Script !== "undefined" &&
    typeof ListWidget !== "undefined" &&
    !root.__EXPENSE_TRACKER_NO_AUTORUN__;

  if (isScriptableRuntime) {
    runScriptable().catch(async (err) => {
      console.error(err);
      try {
        const a = new Alert();
        a.title = "ExpenseTracker Error";
        a.message = String(err && err.stack ? err.stack : (err && err.message ? err.message : err));
        a.addAction("OK");
        await a.presentAlert();
      } catch (_) {}
      Script.complete();
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
