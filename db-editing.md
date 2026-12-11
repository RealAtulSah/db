# Persistent Coding Agent Memory - db-editing.md

## 4. Project Identity
- **Project**: DB File Explorer
- **Purpose**: A complete, modern, responsive in-browser database management web application that allows users to upload, inspect, query, search, filter, edit, and export database files (primarily SQLite `.db`, `.sqlite`, `.sqlite3`, `.db3`, etc., and SQL script dump `.sql` files) directly via browser without installing software or requiring a backend server.
- **Primary Users**: Developers, data analysts, students, and users needing quick, secure, local inspection and editing of database files.
- **Current Version / Stage**: v1.2.0 (Large-File Streaming, Heap WASM Execution, Security Hardening, Accessibility & Documentation Sync)
- **Technology Stack**:
  - Frontend: HTML5, Vanilla CSS3 (Custom design system, native `<dialog>` and Popover API support, responsive layout, `@media (forced-colors: active)`, `@media (prefers-reduced-motion: reduce)`), Vanilla JavaScript (ES6+ modular architecture).
  - Database Engine: SQL.js (`lib/sql-wasm.js` / `lib/sql-wasm.wasm`, SQLite 3 compiled to WebAssembly).
  - Data Export: SheetJS (`lib/xlsx.full.min.js`) for Excel (`.xlsx`), streaming/chunked RFC 4180 CSV and JSON, and `.db` binary export.
  - UI Icons: Pure inline SVG icons (strictly adhering to the Global UI Icon Rule).
- **Repository / Deployment**: `https://github.com/RealAtulSah/db.git` (branch `main`). Static HTTP server, client-side only (zero database data transmitted to external servers).

---

## 5. Current Project State
- **Current Status**: Large-file memory/bounds fixes, full-stack client-side security hardening, native `<dialog>` & WCAG/responsive UI updates, and documentation (`README.md`, `db-editing.md`) are implemented and verified.
- **Completed Features**:
  - Local SQLite 3 WASM engine integration (`lib/sql-wasm.js` / `lib/sql-wasm.wasm`) accepting `File`/`Blob`/`ArrayBuffer`/`Uint8Array` directly in `Database.open(input, name, { onProgress })`.
  - Heap-allocated SQL statement execution via `db.iterateStatements` (`execHeapStatement`, `execHeapQuery`) avoiding Emscripten `stackAlloc` out-of-bounds crashes on multi-megabyte SQL statements.
  - 1 MB (`1,048,576`-byte) chunked `.sql` streaming (`executeSqlStream`) with single-pass state-machine parser (`createSqlStreamParser`), 1,000-statement `BEGIN`/`COMMIT` transaction batching, main-thread yielding, and live `<progress>` telemetry.
  - MySQL/MariaDB/phpMyAdmin dump normalization (`cleanCreateTable`, `convertAlterTableKeys`, `normalizeSqlStringEscapes`, `INSERT IGNORE` translation, `ENUM`/`SET`/date/charset cleanup).
  - Lazy reset snapshots & memory-saving mode: header-only (512-byte) inspection before full load, zero redundant `bytes.slice()` on `.db` open, deferred `db.export()` for `.sql`, and reset snapshot skip above `100 MB` `.db` / `25 MB` `.sql` (`getInfo().canReset`), plus `> 100 MB` warning toast and `> 300 MB` confirmation modal.
  - File format signature detection (`FormatDetector`): prioritizes SQLite 3 magic + page-size validation, detects `.sql` (UTF-8 BOM and NUL-byte guard), and identifies Access (`.mdb`/`.accdb`), Berkeley DB, and H2 files.
  - Database overview & schema inspector (formats, counts, lazy `COUNT(*)` skip for `> 50` tables, `PRAGMA table_info`, full `sqlite_master` DDL).
  - Tabular record viewer (`TableView`) with pagination (`25/50/100/250`), accessible `<th scope="col">` sorting (`aria-sort`, live-region announcements), incremental grid refresh preserving `#table-search` focus, Record Inspector modal (200,000-char display truncation), and Schema modal.
  - Compound column filter builder (`SearchFilter`) with text/numeric operators and inline validation, plus dedicated **Search & Filter** section table switching (`#search-table-select`).
  - Interactive SQL Query Editor (`QueryEditor`) with `Tab` indentation, `Ctrl/Cmd+Enter` execution, starter snippets, session Query History (up to 50), multi-result-set selector, paginated results (`50/100/250/500`), and destructive-SQL confirmation dialog.
  - Record CRUD Editor (`RecordEditor`) with `_rowid_` fallback for keyless tables (`includeRowId: true`), `WITHOUT ROWID` non-BLOB fallback, read-only BLOB and >200 KB text guards, NULL checkboxes, and `Object.create(null)` + `Object.defineProperty` `__proto__` safety.
  - Streaming & formatted Export Manager (`ExportManager`): `streamTableData`-backed `exportTableCSV` and `exportTableJSON`, chunked `exportCSV` / `exportJSON`, SheetJS single/multi-table Excel (`.xlsx`) export (5,000-row style threshold, 32,767-char cell cap, 1,048,575-row sheet cap, >31-char sheet name deduplication), CWE-1236 formula neutralization on headers & cells, filename sanitization, and `_modified.db` download.
  - Client-side security hardening: CSP `<meta>` (`script-src 'self' 'wasm-unsafe-eval'`, `object-src 'none'`, `base-uri 'self'`), `referrer=no-referrer`, zero inline scripts/handlers, complete `& < > " '` escaping (`App.escapeHTML`, `TableView.escapeHTML`), parameterized queries with `ASC`/`DESC` allowlisting, and multi-statement/CTE/`backslashEscapes: false` destructive-SQL detection.
  - Native `<dialog id="app-dialog">` modal system (`showModal()`, `closedby` + pointer light-dismiss fallback, smart autofocus), Popover API (`popover="manual"`) top-layer notification sync, and responsive mobile layout verified at `375x812`.
  - Built-in Demo E-Commerce Database (`sample_ecommerce.db`: 5 tables, 4 indexes, 1 view).
  - Attribution `Developed by Atul Sah` linking to `https://atulsah.in` in status bar footer, welcome screen, and `README.md`.
  - Comprehensive `README.md` with technology stack badges, Level 0/1/2 Mermaid DFDs, and verified codebase documentation.
- **In Progress**: None.
- **Planned**: Direct CSV / JSON import into SQLite tables.
- **Current Known Issues**: None.
- **Current Constraints**:
  - Pure Vanilla JS, HTML5, CSS3; no frontend framework or build step.
  - Local in-browser execution only; SQLite WASM runs in memory.
  - CSP in `index.html` forbids inline scripts and inline event handlers.
  - Strict SVG icon rule: zero representative emojis in UI or documentation.
  - Zero em dashes (`\u2014`) or en dashes (`\u2013`) in UI, documentation, or source comments.

---

## 6. Current Session
- **Status**: Completed
- **Started**: 2026-12-11
- **Current task**: Fix large-file out-of-bounds/memory errors, conduct security audit & remediation, apply modern web accessibility/UI improvements, verify E2E in Chromium, and update `README.md` and `db-editing.md`.
- **Last meaningful milestone**: All code changes verified by security audit and Playwright Chromium E2E suite (including 71 MB `.db`, 125 MB `.db`, 31 MB `.sql`, 9.7 MB single-INSERT `.sql`, XSS/prototype/formula/`_rowid_` edge cases, and `375x812` mobile viewport); `README.md` and `db-editing.md` updated to match verified implementation.
- **Current Objective**: Complete.
- **Completed In This Session**:
  - Updated `js/database.js` and `js/detector.js` for heap-allocated `iterateStatements` execution, 1 MB `.sql` streaming, lazy reset snapshots (`canReset`), parameterized `buildWhereClause`, and multi-statement/CTE/backslash-safe `classifySQL`.
  - Updated `index.html`, `css/style.css`, `js/app.js`, and `js/notifications.js` for CSP/`no-referrer` hardening, direct `File` streaming with `<progress>` feedback, native `<dialog>` modals, Popover API notification top-layer sync, responsive `375x812` layout, and `#status-modified` reset sync.
  - Updated `js/table-view.js`, `js/query-editor.js`, `js/search-filter.js`, `js/record-editor.js`, and `js/export-manager.js` for complete quote-safe HTML escaping, paginated query results (`50/100/250/500`), `_rowid_` keyless row CRUD, `__proto__` safety, CWE-1236 formula neutralization, and async streaming CSV/JSON exports.
  - Updated `README.md` with stack badges, Level 0/1/2 Mermaid DFDs, and accurate feature/security/architecture documentation, and updated `db-editing.md`.
- **Still Outstanding In This Session**: Final doc verification by verifier.

---

## 7. Active Tasks
- [x] Diagnose and fix large-file WASM stack overflow / memory bounds errors (`.db` and `.sql`)
- [x] Perform security audit and remediate DOM XSS, SQLi, formula injection, prototype collision, and CSP findings
- [x] Add paginated SQL query results (`50/100/250/500`), `_rowid_` keyless CRUD fallback, and streaming CSV/JSON export
- [x] Migrate modals to native `<dialog>`, add Popover API notification sync, and fix `375x812` mobile overflow and reset status bar indicator
- [x] Run E2E Playwright Chromium verification suite and syntax/dash/emoji scans
- [x] Update `README.md` (badges, Level 0/1/2 DFDs, accurate feature/security/large-file docs) and `db-editing.md`
- [x] Create detailed README.md documentation
- [x] Rename memory file to db-editing.md per rules
- [x] Remove all em dashes across the codebase
- [x] Implement .sql script reading support
- [x] Fix MySQL/phpMyAdmin SQL dump parser for `u586727527_hyphenet.sql`
- [x] Add footer "Developed by Atul Sah (https://atulsah.in)"
- [x] Verify in browser and check console errors
- [x] Update db-editing.md

---

## 8. Important Constraints
- **Global UI Icon Rule**: Do not use representative emojis for UI buttons, tabs, indicators, status badges, or actions. Use crisp inline SVG icons.
- **Privacy & Security**: Zero upload to remote servers. Maintain `index.html` CSP (`script-src 'self' 'wasm-unsafe-eval'`, zero inline scripts/handlers) and `referrer=no-referrer`, full `& < > " '` escaping, parameterized SQL, CWE-1236 formula neutralization, and `Object.create(null)` prototype safety.
- **Performance & WASM Memory**: Keep large-file `.sql` execution on heap-allocated `db.iterateStatements` (avoid `db.exec`/`db.run` stack overflow), preserve 1 MB streaming and lazy reset snapshot thresholds (`>100MB` `.db`, `>25MB` `.sql`), and avoid full-array spread operators.
- **Framework restriction**: Vanilla JavaScript, Vanilla CSS, semantic HTML5.
- **Typography**: Do not use em dashes (`\u2014`) or en dashes (`\u2013`).

---

## 9. Architecture
- `index.html`: Entry point, CSP and `no-referrer` meta tags, Google Fonts links, stylesheet, vendored scripts, and module loaders (no inline scripts).
- `css/style.css`: Design system tokens, layout grid, data grid and `.data-grid__sort-btn` styles, native `<dialog>` modal styling, `.notifications[popover]` styling, `@media (max-width: 600px)`, `@media (pointer: coarse)`, `@media (prefers-reduced-motion: reduce)`, and `@media (forced-colors: active)`.
- `lib/sql-wasm.js` & `lib/sql-wasm.wasm`: SQLite 3 engine compiled to WebAssembly.
- `lib/xlsx.full.min.js`: Local SheetJS library for Excel (`.xlsx`) export.
- `js/notifications.js`: Accessible toast notification system (`Notifications.show`, `success`, `error`, `warning`, `info`, `syncTopLayer`) with Popover API top-layer support and hover/focus pause.
- `js/detector.js`: 512-byte header inspection and format detector (`FormatDetector.detect`, `validateSQLiteHeader`, `getAcceptedExtensions`).
- `js/database.js`: SQLite WASM wrapper (`Database`), 1 MB `.sql` streaming parser (`executeSqlStream`, `createSqlStreamParser`), MySQL/MariaDB normalizer, heap-allocated `iterateStatements` executor (`execHeapStatement`, `execHeapQuery`), parameterized `buildWhereClause`, `streamTableData`, lazy reset snapshots (`canReset`), multi-statement/CTE/backslash-safe `classifySQL`, and sample DB generator.
- `js/table-view.js`: Paginated data grid (`25/50/100/250`), incremental refresh, `aria-sort` sorting, Record Inspector and Schema modals, and `TableView.escapeHTML`.
- `js/query-editor.js`: Heap-executed SQL console, starter snippets, 50-item history, multi-result-set selector, paginated results (`50/100/250/500`), destructive confirmation dialog, and result export.
- `js/record-editor.js`: Modal forms for Insert, Edit, and Delete with `_rowid_` fallback, read-only BLOB/oversized text guards, NULL checkboxes, and `Object.create(null)` field maps.
- `js/export-manager.js`: Async streaming `exportTableCSV` / `exportTableJSON`, chunked `exportCSV` / `exportJSON`, SheetJS single/multi-table Excel (`.xlsx`) export, CWE-1236 `neutralizeFormula`, `sanitizeFilename`, and `.db` binary download.
- `js/search-filter.js`: Column-based search and filter builder with inline numeric/range validation.
- `js/app.js`: Main application coordinator, routing, drag-and-drop and `File` open with `<progress>` telemetry, native `<dialog>` modal controller, status bar, `beforeunload` warning, and `DOMContentLoaded` bootstrap.

---

## 17. Development History

### 2026-12-11 - Large-File WASM Fixes, Security Hardening, Accessibility & Docs Sync
- **User Request**:
  1. Fix "array out of bounds" errors when opening large files, perform a security audit, apply modern web UI/accessibility improvements, and update documentation.
- **Work Completed**:
  - **Large-File & Memory Bounds (`js/database.js`, `js/detector.js`, `js/app.js`)**:
    - Replaced stack-allocated `db.exec()` / `db.run()` for `.sql` imports and Query Editor queries with heap-allocated `db.iterateStatements` (`execHeapStatement`, `execHeapQuery`) to eliminate Emscripten `stackAlloc` `RuntimeError: memory access out of bounds` crashes on large statements.
    - Added `Database.open(input, name, { onProgress })` support for `File`/`Blob` directly with 512-byte header-only sniffing before full read, 1 MB chunked UTF-8 `.sql` streaming (`executeSqlStream` + single-pass `createSqlStreamParser`), and 1,000-statement `BEGIN`/`COMMIT` batches.
    - Eliminated redundant `bytes.slice()` copy on `.db` open, deferred `db.export()` for `.sql` until first write, and disabled reset snapshots for `.db` > 100 MB and `.sql` > 25 MB (`canReset: false`).
    - Added `> 100 MB` warning toast, `> 300 MB` confirmation modal, `<progress>` loading view, and lazy `COUNT(*)` skip when a database has > 50 tables.
  - **Data Views, Streaming Exports & Keyless CRUD (`js/table-view.js`, `js/query-editor.js`, `js/search-filter.js`, `js/record-editor.js`, `js/export-manager.js`)**:
    - Added `Database.streamTableData` and async `ExportManager.exportTableCSV` / `exportTableJSON` for bounded-memory table exports, plus filtered export wiring in `TableView.performTableExport`.
    - Added paginated SQL query results (`50/100/250/500`), multi-result-set selector, and incremental `TableView` grid refresh preserving `#table-search` focus.
    - Added `_rowid_` fallback (`includeRowId: true`) in `RecordEditor` for keyless tables (with non-BLOB fallback for `WITHOUT ROWID`), read-only guards for BLOBs and >200 KB text, and inline numeric/range filter validation in `SearchFilter`.
  - **Security Audit & Remediation (`index.html`, `js/*.js`)**:
    - Added CSP `<meta>` (`script-src 'self' 'wasm-unsafe-eval'`, `object-src 'none'`, `base-uri 'self'`) and `referrer=no-referrer` in `index.html`; moved bootstrap into `js/app.js` and removed inline `onclick`.
    - Replaced incomplete DOM XSS escaping with explicit `& < > " '` escaping (`App.escapeHTML`, `TableView.escapeHTML`) and `textContent` modal/error rendering.
    - Removed raw `opts.whereClause` from `Database.getAllTableData`, enforced parameterized `buildWhereClause` and `ASC`/`DESC` allowlisting, escaped `ALTER TABLE ... ADD KEY` identifiers, and updated `classifySQL` / `isWriteOperation` to scan multi-statement inputs and `WITH` CTEs with `backslashEscapes: false`.
    - Added CWE-1236 formula neutralization (`neutralizeFormula`) across CSV and Excel headers and cells, `Object.create(null)` + `Object.defineProperty` `__proto__` safety in JSON/CRUD maps, `sanitizeFilename`, and chunked `uint8ToBase64`.
  - **Native `<dialog>`, Popover API & Responsive Fixes (`index.html`, `css/style.css`, `js/app.js`, `js/notifications.js`)**:
    - Migrated modals to native `<dialog id="app-dialog">` (`showModal()`, `closedby` + pointer light-dismiss fallback, smart autofocus), added Popover API (`popover="manual"`) notification top-layer sync, `@media (forced-colors: active)`, `@media (prefers-reduced-motion: reduce)`, `@media (pointer: coarse)`, `updateStatusBar()` on reset, and `375x812` mobile overflow fixes.
  - **Documentation (`README.md`, `db-editing.md`)**:
    - Updated `README.md` with technology stack badges, Level 0/1/2 Mermaid Data Flow Diagrams, and verified large-file, accessibility, and security details (removing stale claims like column visibility selector and 10-row page size).
- **Files Modified**:
  - `index.html`, `css/style.css`, `js/app.js`, `js/database.js`, `js/detector.js`, `js/export-manager.js`, `js/notifications.js`, `js/query-editor.js`, `js/record-editor.js`, `js/search-filter.js`, `js/table-view.js`, `README.md`, `db-editing.md`
- **Verification Status**:
  - Implementation: Verified
  - Testing: Passed for code modules (`node --check js/*.js`, Unicode dash/emoji scan, security re-audit, and Playwright Chromium E2E suite covering sample DB, XSS/`__proto__`/formula/`_rowid_` edge cases, 71 MB `.db`, 125 MB `.db`, 31 MB `.sql`, 9.7 MB single-INSERT `.sql`, and `375x812` responsive viewports with 0 console/page errors); documentation verification pending verifier check.
  - Documentation: Updated

---

### 2026-10-14 - Detailed README Documentation and Memory File Migration
- **User Request**:
  1. create a detailed readme.md
- **Work Completed**:
  - Migrated memory file from `editing.md` to `db-editing.md` to strictly follow the `[projectName]-editing.md` naming convention.
  - Authored a comprehensive, technical `README.md` covering:
    - In-browser SQLite WebAssembly engine overview (SQL.js).
    - Detailed feature breakdown: format detection, schema inspection, pagination, multi-column search & filtering, interactive SQL console, CRUD record modal editor, export suite (CSV, JSON, styled Excel .xlsx, and .db binary download).
    - MySQL/MariaDB/phpMyAdmin dump auto-normalization details.
    - Supported file formats matrix (SQLite 3, SQL scripts, Access, Berkeley DB, H2).
    - Architecture breakdown and directory structure.
    - Local server getting started instructions for Node, Python, PHP, and VS Code.
    - Step-by-step usage guide.
    - Keyboard shortcuts reference table.
    - 100% offline client-side security & privacy guarantees and formula injection defense.
    - Author attribution to Atul Sah (https://atulsah.in) and open-source licenses.
  - Verified zero em dashes, zero en dashes, and zero emoji icons across all added documentation.
- **Files Created**:
  - `README.md`
- **Files Modified**:
  - `db-editing.md` (renamed from `editing.md`)
- **Verification Status**:
  - Implementation: Verified
  - Testing: Passed (0 em dashes, 0 en dashes, 0 emojis, automated checks passed)
  - Documentation: Updated

---

### 2026-10-11 - Em Dash Removal, .SQL File Support, and Footer Attribution
- **User Request**:
  1. Sare em dash hata do.
  2. .sql files ko v read karna chahiye.
  3. Footer me "Developed by Atul sah (https://atulsah.in)" likh do.
  4. Fix dump parsing for `u586727527_hyphenet.sql`.
- **Work Completed**:
  - Replaced all em dashes and en dashes across all HTML, CSS, JavaScript, and Markdown files with standard hyphens or colons.
  - Implemented `.sql` file detection in `detector.js` and added `.sql` to accepted file extensions.
  - Implemented SQL script parsing and in-memory execution in `database.js` (`executeSqlScript` & `splitSqlStatements`), allowing any SQL dump to be ingested, queried, inspected, edited, and exported as a `.db` or spreadsheets.
  - Fixed syntax compatibility for MySQL/MariaDB/phpMyAdmin dumps:
    - Escaped quotes `\'` converted to `''`.
    - Handled MySQL `ENUM(...)` and `SET(...)` column types causing `no such table` failures.
    - Replaced `DEFAULT current_timestamp()` with `DEFAULT CURRENT_TIMESTAMP`.
    - Stripped MariaDB `CHECK (json_valid(...))` and unsupported character sets.
    - Converted `ALTER TABLE ... ADD KEY` statements to SQLite `CREATE INDEX IF NOT EXISTS`.
  - Updated dropzone and file pickers in `app.js` and `index.html` to announce `.sql` support.
  - Added "Developed by Atul Sah" with links to `https://atulsah.in` in both the status bar footer and the welcome screen.
  - Verified locally with `u586727527_hyphenet.sql`, correctly parsing all 12 tables and 8,000+ rows with zero errors.
- **Files Modified**:
  - `css/style.css`
  - `index.html`
  - `js/app.js`
  - `js/database.js`
  - `js/detector.js`
  - `js/export-manager.js`
  - `js/notifications.js`
  - `js/query-editor.js`
  - `js/record-editor.js`
  - `js/search-filter.js`
  - `js/table-view.js`
  - `editing.md`
- **Files Created**:
  - `test_sample.sql`
- **Verification Status**:
  - Implementation: Verified
  - Testing: Passed (0 console errors, 0 em dashes found, all 12 tables loaded)
  - Documentation: Updated

---

## 30. Git Push Security Gate Audit Record

### Audit Date: 2026-10-14
- **Target Repository**: `https://github.com/RealAtulSah/db.git`
- **Target Branch**: `main`

#### Mandatory Pre-Push Review Checklist
1. **Diff & Staged Files Review**:
   - Status: Verified.
   - Files to commit: `README.md`, `db-editing.md` (renamed from `editing.md`), `.gitignore`.
   - Verified `.gitignore` protects SQLite binaries, SQL dumps (`*.sql`), `.env`, and secret keys.
   - Zero scratch scripts or debug artifacts in git tree.
2. **Secret & Credential Scan**:
   - Status: Verified.
   - Comprehensive regex scan for API keys, tokens, credentials, private keys returned 0 findings.
3. **Source Code Integrity Check**:
   - Status: Verified.
   - Documentation and configuration only. Zero obfuscated scripts or untrusted code.
4. **Dependency & Build Check**:
   - Status: Verified.
   - Zero new dependencies added. Existing dependencies vendored locally in `lib/`.
5. **Functional & Security Regression Verification**:
   - Status: Verified.
   - All documentation and files verified with zero em dashes, zero en dashes, and zero emoji icons.
6. **Pre-Push Gate Decision**:
   - **Decision: Approved**

---

### Audit Date: 2026-10-11
- **Target Repository**: `https://github.com/RealAtulSah/db.git`
- **Target Branch**: `main`

#### Mandatory Pre-Push Review Checklist
1. **Diff & Staged Files Review**:
   - Status: Verified.
   - Files to commit: `index.html`, `css/style.css`, `js/*.js`, `lib/sql-wasm.js`, `lib/sql-wasm.wasm`, `lib/xlsx.full.min.js`, `.gitignore`, `editing.md`.
   - Verified that `.gitignore` strictly protects sensitive database dumps, SQLite binary outputs, and credentials.
   - No accidental debug files or leftover scratch scripts.
2. **Secret & Credential Scan**:
   - Status: Verified.
   - Automated regex scan for API keys, tokens, passwords, private keys, database credentials returned 0 matches.
3. **Source Code Integrity Check**:
   - Status: Verified.
   - All source code corresponds to DB File Explorer client-side implementation.
   - Zero suspicious scripts, zero obfuscated code, zero remote code execution sinks.
4. **Dependency & Build Check**:
   - Status: Verified.
   - All client dependencies are vendored locally in `lib/` (SQL.js WebAssembly build and SheetJS).
   - Zero external telemetry or third-party tracking scripts.
5. **Functional & Security Regression Verification**:
   - Status: Verified.
   - Database parsing, sample DB loading, SQL query execution, table filtering, pagination, record editing, and export pipelines all tested and functional with 0 console errors.
   - All UI elements use crisp SVG icons per Global UI Icon Rule.
   - Zero em dashes present.
6. **Pre-Push Gate Decision**:
   - **Decision: Approved**

