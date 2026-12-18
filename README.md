# iPhone Expense Quick-Log Widget & Reporting Suite

A self-contained **Scriptable** widget and interactive reporting dashboard for iPhone — no Mac or Xcode required.

## What's Included

- **`ExpenseTracker.js`** — The single file you copy onto your iPhone (inside the Scriptable app). Includes:
  - **Home Screen Widgets** (Small, Medium, and Large) with Light & Dark Mode support
  - **4 Quick-Tap Preset Buttons** + **+ Add** custom decimal-pad expense logger
  - **Instant Undo / Edit** prompt after preset taps
  - **Interactive Reporting Dashboard** (`This Week`, `This Month`, `Last Month`, `All Time`) with SVG daily/monthly bar charts and category donut breakdown
  - **Monthly Budget Tracker** with remaining balance & safe daily spending allowance
  - **CSV / Excel Export** (UTF-8 BOM so currency symbols like `$`, `₹`, `€`, `£` open cleanly in Excel & Numbers)
  - **iCloud Drive Sync** (`iCloud Drive/Scriptable/ExpenseTrackerData/expenses.json`)
- **`UpdateFromGitHub.js`** — Optional Scriptable helper to pull the latest `ExpenseTracker.js` directly from your GitHub repo onto your iPhone in one tap (preserving your saved expenses).
- **`dashboard.html`** & **`index.html`** — Static browser simulator & companion report viewer (works locally or on GitHub Pages) so you can preview the widget and inspect exported `expenses.json` files.
- **`tests/expense-tracker.test.js`** — Automated Node.js test suite verifying calculations, budget math, CSV escaping, updater validation, and Scriptable widget rendering.

---

## Setup on Your iPhone (2 Minutes)

1. **Install Scriptable** (free) from the iPhone App Store.
2. **Add `ExpenseTracker.js` to Scriptable** using either method:
   - **Option A (iCloud Drive / Files):** Copy `ExpenseTracker.js` to `iCloud Drive/Scriptable/ExpenseTracker.js`. It will appear automatically inside Scriptable.
   - **Option B (Copy & Paste):** Open Scriptable → tap **`+`** (top right) → paste the contents of `ExpenseTracker.js` → tap the title at the top to name it `ExpenseTracker` → tap **Done**.
3. **Run it once to customize your Currency, Budget & Presets:**
   - Tap `ExpenseTracker` inside Scriptable to open the Reporting Dashboard.
   - Tap **⚙️** (top right) to set your currency (e.g., `$`, `₹`, `€`, `£`), monthly budget, and your 4 quick-tap widget buttons.
4. **Add the Widget to your iPhone Home Screen:**
   - Long-press an empty spot on your Home Screen → tap **Edit** (or **`+`**) → **Add Widget** → search for **Scriptable**.
   - Choose **Medium** (recommended — shows Month Total, Today, Budget Bar, Report button, 4 Quick-Tap presets, and `+ Add`) or **Large** (also shows Top 3 Categories, Recent expenses, and a `CSV` export button).
   - Tap **Add Widget**, then tap the widget while still in wiggle mode (or long-press → **Edit Widget**):
     - **Script:** Select `ExpenseTracker`
     - **When Interacting:** Leave as **Run Script** (each button inside the widget opens directly to its action!)
     - **Parameter (Small widget only):** Optional — leave blank to tap-to-log, or type `report` to tap-for-report.

---

## Quick Usage

- **Log in 1 tap:** Tap a preset button (e.g. `☕ $4.50`) on your Home Screen widget. It saves immediately and gives you `Done`, `Edit Amount / Note`, `Open Report`, or `Undo`.
- **Log a custom amount:** Tap **`+ Add`** on the widget to open a fast decimal-pad prompt where you enter the amount, optional note, and tap a category.
- **View Reports:** Tap **`📊 Report`** on the widget (or open Scriptable → `ExpenseTracker`). Switch between **This Week**, **This Month**, **Last Month**, and **All Time**.
- **Export to Excel / Sheets:** Tap **`📤 CSV`** in the Reporting Dashboard (or on the Large widget) to share/save a `.csv` file via the iOS Share Sheet.

---

## Hosting on GitHub & Updating on iPhone

1. **Push this folder to GitHub** (`.gitignore` already excludes `ExpenseTrackerData/`, `expenses.json`, and `*.csv` so personal spending data is never committed).
2. **One-tap updates on iPhone:**
   - Copy `UpdateFromGitHub.js` into Scriptable on your iPhone (just once).
   - Tap **Run** on `UpdateFromGitHub`, enter `your-username/your-repo` (or full GitHub URL) and branch (default `main`).
   - It fetches `ExpenseTracker.js` from `raw.githubusercontent.com`, validates the script before saving, and updates `ExpenseTracker.js` without touching `expenses.json`.
3. **Optional Web Dashboard via GitHub Pages:**
   - In your GitHub repo go to **Settings → Pages**, set Source to **Deploy from a branch** (`main` / `/ (root)`), and save.
   - Visit `https://<your-username>.github.io/<your-repo>/` (which redirects to `dashboard.html`). Use **Import expenses.json** in the top bar to view exported iPhone data in your browser.

---

## Preview on Windows

Open `dashboard.html` directly in Chrome, Edge, or Firefox to test the Small / Medium / Large widget simulator and reporting dashboard locally. You can also import your iCloud `expenses.json` file into `dashboard.html` anytime.

## Run Automated Tests

```powershell
node --test tests/expense-tracker.test.js
```
