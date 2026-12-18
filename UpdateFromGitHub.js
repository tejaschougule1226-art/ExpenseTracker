// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: blue; icon-glyph: cloud-download-alt;

/**
 * UpdateFromGitHub.js — One-tap updater for ExpenseTracker.js in Scriptable
 *
 * Fetches the latest ExpenseTracker.js from your GitHub repository and saves it
 * to Scriptable's folder (iCloud Drive or Local), without touching your saved
 * ExpenseTrackerData/expenses.json data.
 */

(function (root) {
  "use strict";

  const CONFIG_DIR = "ExpenseTrackerData";
  const CONFIG_FILE = "github-source.json";
  const TARGET_FILE = "ExpenseTracker.js";

  function parseRepoInput(rawRepo, rawBranch) {
    const trimmed = String(rawRepo || "").trim();
    if (!trimmed) return null;

    // Accept either "owner/repo" or "https://github.com/owner/repo(.git)"
    const cleaned = trimmed
      .replace(/^https?:\/\/(www\.)?github\.com\//i, "")
      .replace(/\.git$/i, "")
      .replace(/^\/+|\/+$/g, "");

    const parts = cleaned.split("/").filter(Boolean);
    if (parts.length < 2) return null;

    const owner = parts[0];
    const repo = parts[1];
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
      return null;
    }

    const branch = String(rawBranch || "main").trim() || "main";
    if (!/^[A-Za-z0-9_.\-\/]+$/.test(branch)) {
      return null;
    }

    return { owner, repo, branch };
  }

  function buildRawScriptUrl(cfg) {
    const parsed = parseRepoInput(`${cfg.owner}/${cfg.repo}`, cfg.branch);
    if (!parsed) {
      throw new Error("Invalid GitHub repository configuration.");
    }
    return `https://raw.githubusercontent.com/${parsed.owner}/${parsed.repo}/${parsed.branch}/${TARGET_FILE}`;
  }

  function isValidExpenseTrackerSource(source) {
    if (typeof source !== "string" || source.length < 500) return false;
    return source.includes("ExpenseTrackerCore") && source.includes("runScriptable");
  }

  function getFileManager(fmOverride) {
    if (fmOverride) return fmOverride;
    try {
      const icloud = FileManager.iCloud();
      icloud.documentsDirectory();
      return icloud;
    } catch (_) {
      return FileManager.local();
    }
  }

  function loadSavedConfig(fm) {
    const dir = fm.joinPath(fm.documentsDirectory(), CONFIG_DIR);
    const file = fm.joinPath(dir, CONFIG_FILE);
    if (!fm.fileExists(file)) return null;
    try {
      const parsed = JSON.parse(fm.readString(file));
      return parseRepoInput(`${parsed.owner}/${parsed.repo}`, parsed.branch);
    } catch (_) {
      return null;
    }
  }

  function saveConfig(fm, cfg) {
    const dir = fm.joinPath(fm.documentsDirectory(), CONFIG_DIR);
    if (!fm.fileExists(dir)) {
      fm.createDirectory(dir, true);
    }
    const file = fm.joinPath(dir, CONFIG_FILE);
    fm.writeString(file, JSON.stringify(cfg, null, 2));
  }

  async function defaultFetchText(url) {
    const req = new Request(url);
    req.timeoutInterval = 20;
    const body = await req.loadString();
    const status = req.response && req.response.statusCode;
    if (status && status !== 200) {
      throw new Error(`GitHub returned HTTP ${status} for ${url}`);
    }
    return body;
  }

  async function promptRepoConfig(existing, AlertCtor) {
    const A = AlertCtor || Alert;
    const a = new A();
    a.title = "GitHub Source";
    a.message = "Enter your GitHub repo (owner/repo or URL) and branch:";
    a.addTextField("owner/repo (e.g. alex/expense-widget)", existing ? `${existing.owner}/${existing.repo}` : "");
    a.addTextField("Branch (default: main)", existing ? existing.branch : "main");
    a.addAction("Save & Update");
    a.addCancelAction("Cancel");

    const idx = await a.presentAlert();
    if (idx === -1) return null;

    const parsed = parseRepoInput(a.textFieldValue(0), a.textFieldValue(1));
    if (!parsed) {
      const err = new A();
      err.title = "Invalid Repository";
      err.message = "Please enter a valid GitHub repo like username/repo-name.";
      err.addAction("OK");
      await err.presentAlert();
      return null;
    }
    return parsed;
  }

  async function runUpdater(env) {
    const e = env || {};
    const fm = getFileManager(e.fileManager);
    const fetchText = e.fetchText || defaultFetchText;
    const A = e.Alert || Alert;

    let cfg = loadSavedConfig(fm);

    if (cfg && !e.skipMenu) {
      const menu = new A();
      menu.title = "Update ExpenseTracker";
      menu.message = `Source: ${cfg.owner}/${cfg.repo} (${cfg.branch})`;
      menu.addAction("Update Now");
      menu.addAction("Change GitHub Repo");
      menu.addCancelAction("Cancel");

      const choice = await menu.presentAlert();
      if (choice === -1) {
        if (typeof Script !== "undefined") Script.complete();
        return { updated: false, cancelled: true };
      }
      if (choice === 1) {
        const nextCfg = await promptRepoConfig(cfg, A);
        if (!nextCfg) {
          if (typeof Script !== "undefined") Script.complete();
          return { updated: false, cancelled: true };
        }
        cfg = nextCfg;
        saveConfig(fm, cfg);
      }
    } else if (!cfg) {
      cfg = await promptRepoConfig(null, A);
      if (!cfg) {
        if (typeof Script !== "undefined") Script.complete();
        return { updated: false, cancelled: true };
      }
      saveConfig(fm, cfg);
    }

    const rawUrl = buildRawScriptUrl(cfg);
    const code = await fetchText(rawUrl);
    if (!isValidExpenseTrackerSource(code)) {
      throw new Error("Downloaded file did not match ExpenseTracker.js. Update aborted.");
    }

    const targetPath = fm.joinPath(fm.documentsDirectory(), TARGET_FILE);
    fm.writeString(targetPath, code);

    if (!e.silent) {
      const done = new A();
      done.title = "ExpenseTracker Updated";
      done.message = `Saved latest ${TARGET_FILE} from ${cfg.owner}/${cfg.repo} (${cfg.branch}).\nYour expenses.json data was preserved.`;
      done.addAction("OK");
      await done.presentAlert();
    }

    if (typeof Script !== "undefined") Script.complete();
    return { updated: true, targetPath, url: rawUrl, cfg };
  }

  const api = {
    parseRepoInput,
    buildRawScriptUrl,
    isValidExpenseTrackerSource,
    runUpdater,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else if (typeof window !== "undefined") {
    window.ExpenseTrackerUpdater = api;
  }

  const isScriptableRuntime =
    typeof Script !== "undefined" &&
    typeof Request !== "undefined" &&
    !root.__EXPENSE_TRACKER_NO_AUTORUN__;

  if (isScriptableRuntime) {
    runUpdater().catch(async (err) => {
      console.error(err);
      try {
        const a = new Alert();
        a.title = "Update Failed";
        a.message = String(err && err.message ? err.message : err);
        a.addAction("OK");
        await a.presentAlert();
      } catch (_) {}
      Script.complete();
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
