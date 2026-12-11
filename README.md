# DB File Explorer

[![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/HTML)
[![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/CSS)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES6%2B-F7DF1E?style=flat-square&logo=javascript&logoColor=111111)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![SQLite](https://img.shields.io/badge/SQLite-3-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![WebAssembly](https://img.shields.io/badge/SQL.js-WebAssembly-654FF0?style=flat-square&logo=webassembly&logoColor=white)](https://sql.js.org/)
[![SheetJS](https://img.shields.io/badge/SheetJS-XLSX%20Export-217346?style=flat-square)](https://sheetjs.com/)

A fast, zero-build, client-side database exploration, querying, editing, and export web application running directly in your browser. Powered by SQLite compiled to WebAssembly (`sql-wasm.js` / `sql-wasm.wasm`) and SheetJS (`xlsx.full.min.js`), DB File Explorer lets developers, analysts, database administrators, and students inspect schemas, browse large tables, execute SQL queries, modify records, and export datasets without installing desktop software or running a backend server.

100% client-side database processing: your database files and SQL scripts are processed exclusively in browser memory, with zero bytes uploaded to any external server.

---

## Key Features

### 1. In-Browser SQLite WebAssembly Engine & Large-File Support
- **Official SQLite 3 in WebAssembly**: Executes full SQLite 3 queries and transactions directly in browser memory via SQL.js.
- **Heap-Allocated Statement Execution**: Uses `db.iterateStatements` (`execHeapStatement` and `execHeapQuery`) rather than stack-allocated `db.exec()` / `db.run()` for `.sql` imports and Query Editor statements, preventing Emscripten `stackAlloc` `RuntimeError: memory access out of bounds` crashes on multi-megabyte SQL statements.
- **1 MB Chunked `.sql` Streaming**: Reads and UTF-8 decodes `.sql` files directly from `File`/`Blob` in 1 MB (`1,048,576`-byte) chunks using a single-pass, quote-, identifier-, comment-, and trigger-aware state machine (`createSqlStreamParser`), executing statements in 1,000-statement `BEGIN`/`COMMIT` transaction batches while yielding to the main thread for live `<progress>` bar feedback.
- **Memory-Saving Mode & Lazy Reset Snapshots**:
  - Inspects only the first 512 bytes before reading large binary files or rejecting unsupported formats.
  - Eliminates redundant full-buffer copies on `.db` open and defers `db.export()` snapshot capture on `.sql` files until the first write.
  - Automatically disables reset snapshots for `.db` files over 100 MB and `.sql` files over 25 MB (`canReset: false`) to conserve browser memory.
  - Surfaces a non-blocking warning toast for files over 100 MB and a confirmation dialog for files over 300 MB.
- **Responsive Loading & Error Recovery**: Displays progress stage/percentage telemetry during file open and provides one-click retry, demo database loading, or return-home recovery if a file fails validation or exceeds browser memory limits.

### 2. Comprehensive File Support & Format Detection
- **Native SQLite Databases**: Full read, query, edit, and export support for `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, and `.sl3` files, verified via 16-byte magic signature (`SQLite format 3\0`) and SQLite header page-size validation (powers of 2 from 512 to 65,536 bytes).
- **SQL Scripts & Dumps (`.sql`)**: Prioritizes binary SQLite magic bytes if a binary database was renamed `.sql`, strips UTF-8 BOM, guards against NUL bytes in text sniffing, and executes `.sql` scripts into an in-memory SQLite database.
  - Translates MySQL, MariaDB, and phpMyAdmin dump syntax automatically:
  - Normalizes MySQL backslash escapes inside single-quoted string literals (`\'`, `\\`, `\"`, `\n`, `\r`, `\t`, `\b`, `\Z`, `\0`) in a single pass.
  - Converts `ENUM(...)` and `SET(...)` datatypes to `TEXT`, maps MySQL integer/string/date/float/json/blob types to SQLite affinities, and normalizes `DEFAULT current_timestamp()`, `current_date()`, and `current_time()`.
  - Strips `COMMENT '...'`, `CHARACTER SET`, `COLLATE`, `AUTO_INCREMENT`, `UNSIGNED`, `ZEROFILL`, `ON UPDATE current_timestamp`, inline non-unique `KEY`/`INDEX`, and MariaDB `CHECK (json_valid(...))` clauses.
  - Converts `ALTER TABLE ... ADD [UNIQUE] KEY` statements into escaped `CREATE [UNIQUE] INDEX IF NOT EXISTS` statements and translates `INSERT IGNORE INTO` to `INSERT OR IGNORE INTO`.
- **Unsupported Format Identification**: Inspects file headers to detect and report unsupported formats including Microsoft Access (`.mdb` / `.accdb`), Berkeley DB, and H2 Database.
- **Built-in Demo E-Commerce Database**: One-click interactive sample database (`sample_ecommerce.db`) with 5 tables (`categories`, `products`, `customers`, `orders`, `order_items`), 4 indexes (`idx_products_category`, `idx_orders_customer`, `idx_orders_date`, `idx_order_items_order`), and 1 view (`v_customer_order_summary`).

### 3. Database Overview, Schema & Structure Inspector
- **Database Overview & Database Info**: Displays filename, detected format, file size, user table count, view count, index count, modification status, reset-snapshot availability, and the full SQLite master schema (`sqlite_master`).
- **Lazy Row-Count Scaling**: Displays per-table column and row counts in Overview and the sidebar navigation, automatically skipping full-table `COUNT(*)` scans when a database contains more than 50 tables.
- **Table Schema Modal**: Inspects column names, types, `NOT NULL` constraints, default values, primary key order, and the exact `CREATE TABLE` DDL statement.

### 4. Interactive Data Grid & Search & Filter
- **Paginated Record Browsing**: Browse tables with configurable page sizes (**25, 50, 100, or 250** rows per page, default 50) and full first/previous/page-number/next/last pagination controls.
- **Accessible Column Sorting**: Clickable `<button>` sort headers inside `<th scope="col">` with `aria-sort` state, visual sort indicators, and polite screen-reader live-region announcements.
- **Incremental Grid Refresh**: Live quick-search across non-BLOB columns retains input focus and preserves open filter panels while typing.
- **Compound Multi-Column Filter Builder**:
  - Text column operators: `Contains`, `Exact match`, `Starts with`, `Is NULL`, `Is NOT NULL`.
  - Numeric column operators (`INT`, `REAL`, `FLOAT`, `DOUBLE`, `NUMERIC`, `DECIMAL`): `Equals`, `Greater than`, `Less than`, `Between` (inclusive range), `Is NULL`, `Is NOT NULL`.
  - Validates numeric and range inputs inline with `aria-invalid` and excludes incomplete or invalid rules from query execution.
- **Dedicated Search & Filter Section**: Switch between tables directly inside the **Search & Filter** view via `#search-table-select`.
- **Record Inspector & Cell Formatting**: Distinct styling for `NULL` and `[BLOB ...]` cells, truncated long-text previews in the grid, and a full **Record Inspector** modal with one-click **Copy All** clipboard support (truncating display at 200,000 characters for browser safety).

### 5. Interactive SQL Console & Query Editor
- **Monospace SQL Workspace**: Supports `Tab` 2-space indentation and `Ctrl + Enter` / `Cmd + Enter` execution.
- **Starter Snippets & Session History**: One-click sample query snippets (`Products`, `Customer Spending`, `Product Revenue`, `Summary View`) and an automatic session **Query History** list (up to 50 recent queries) with execution duration.
- **Multi-Result-Set & Paginated Output**: Executes multi-statement SQL via heap-allocated `iterateStatements`, supports switching between multiple result sets (`Result 1`, `Result 2`, ...), and paginates query output with **50, 100, 250, or 500** rows per page (default 100).
- **Direct Result Export**: Export the active query result set directly to CSV, JSON, or Excel (`.xlsx`).

### 6. Record CRUD Editor & Keyless Table Support
- **Add, Edit & Delete Records**: Schema-driven modals for inserting, updating, and deleting rows with type coercion (`INTEGER`, `REAL`/`FLOAT`/`DOUBLE`/`NUMERIC`/`DECIMAL`) and `NULL` toggle checkboxes.
- **`_rowid_` Fallback for Keyless Tables**: Queries include `_rowid_` when available (`includeRowId: true`) so tables without a primary key (or with BLOB primary keys) can update and delete individual rows without collapsing duplicate records; falls back to non-BLOB column matching for `WITHOUT ROWID` tables.
- **Safe Read-Only Guards**: Preserves binary `BLOB` fields and oversized text values (> 200,000 characters) as read-only in the Edit modal so they are never accidentally corrupted.
- **Unsaved Changes & Reset**: Tracks modifications in the top bar, bottom status bar, and `beforeunload` prompt, with one-click **Reset** to the original uploaded state when reset caching is enabled.

### 7. Streaming & Formatted Export Suite
- **Streaming CSV Export**: Streams table rows in 5,000-row chunks via `Database.streamTableData` (or 2,000-row chunks for in-memory query results), producing RFC 4180 compliant CSV with UTF-8 BOM. Supports exporting `All records`, `Filtered results` (honoring active search, filters, and sort), or `Current page`.
- **Streaming JSON Export**: Streams table rows in 1,000-row chunks into formatted JSON arrays, serializing binary `BLOB` values to chunked Base64 objects (`{ _type: "BLOB", _encoding: "base64", _value: "..." }`) and preserving large non-safe integers as strings.
- **Styled Excel (`.xlsx`) Export**: Powered by SheetJS, supporting single-table exports, query-result exports, and full multi-sheet database workbooks with an optional `Summary` worksheet, styled yellow headers (`#FFD600`), auto-fitted column widths, frozen header row, active AutoFilter, alternating row shading (capped at 5,000 rows to prevent memory bloat), 32,767-character cell truncation, 1,048,575 data-row limit guard, and duplicate >31-character sheet name deduplication.
- **SQLite Binary (`.db`) Download**: Exports the current in-memory SQLite database via `db.export()` as `<filename>_modified.<ext>`.

### 8. Native `<dialog>` Modals, Accessibility & Responsive UI
- **Native `<dialog>` Modal System**: Uses `<dialog id="app-dialog">` with `showModal()`, `closedby` (`any` for informational dialogs, `closerequest` for forms) plus pointer light-dismiss fallback, smart autofocus (first enabled form field, or safe `Cancel` button on warning/danger confirmations), and `overscroll-behavior: contain`.
- **Top-Layer Toast Notifications**: Uses the HTML Popover API (`popover="manual"`) when supported so notifications remain visible above modal dialogs, caps visible toasts at 5, and pauses auto-dismiss on hover or focus.
- **Accessible Navigation & Responsive Layout**: Semantic `<button>` sidebar items (`aria-current`), skip-to-main-content link, keyboard-scrollable table regions (`tabindex="0" role="region"`), responsive mobile drawer and wrapping header/status bars down to 375px viewports, `@media (pointer: coarse)` touch targets, `@media (prefers-reduced-motion: reduce)`, and `@media (forced-colors: active)`.
- **Pure Inline SVG Iconography**: Clean inline SVG icons with `aria-hidden="true"` and zero UI emojis.

---

## Data Flow Diagrams

### Level 0: Context Diagram

```mermaid
flowchart LR
    User["User"]
    LocalFS["Local File System"]
    Downloads["Browser Download Manager"]
    System["0.0 DB File Explorer Web App (In-Browser WASM)"]

    LocalFS -->|"Binary .db/.sqlite or .sql File"| System
    User -->|"File Selection, SQL Queries, Filters, CRUD Edits"| System
    System -->|"Schema, Data Grid, Query Results, Notifications"| User
    System -->|"Exported CSV, JSON, XLSX, or _modified.db"| Downloads
```

### Level 1: System Overview

```mermaid
flowchart TD
    User["User"]
    LocalFS["Local File System"]
    Downloads["Browser Download Manager"]

    P1["1.0 File Ingestion & Header Detection (app.js, detector.js)"]
    P2["2.0 SQLite WASM Engine & Stream Parser (database.js, sql-wasm.wasm)"]
    P3["3.0 Data Grid, Filter & CRUD Editor (table-view.js, search-filter.js, record-editor.js)"]
    P4["4.0 SQL Query Console (query-editor.js)"]
    P5["5.0 Export & Serialization Pipeline (export-manager.js, xlsx.full.min.js)"]

    D1[("D1: In-Memory SQLite WASM DB")]
    D2[("D2: Original Snapshot Cache")]
    D3[("D3: Session Query History")]

    LocalFS -->|"512-byte Header & File Stream/Buffer"| P1
    User -->|"Load File / Sample DB / Reset"| P1
    P1 -->|"Validated File or Sample Trigger"| P2
    P2 -->|"Create / Mutate / Reset DB"| D1
    P2 -->|"Store Bytes if Eligible"| D2
    D2 -->|"Restore Bytes on Reset"| P2

    User -->|"Search, Sort, Filter, CRUD Actions"| P3
    P3 -->|"Parameterized Queries & _rowid_ Edits"| P2
    D1 -->|"Paginated Rows, RowIDs, Schema"| P3
    P3 -->|"Rendered Grid & Modals"| User

    User -->|"SQL Statements & Snippet Selection"| P4
    P4 -->|"classifySQL & executeSQL"| P2
    P2 -->|"Multi-Result Sets & Timing"| P4
    P4 -->|"Save / Load Recent SQL"| D3
    D3 -->|"History Entries"| P4
    P4 -->|"Paginated Query Output"| User

    User -->|"Export Scope & Format Request"| P5
    P3 -->|"Table Query Options or Page Rows"| P5
    P4 -->|"Active Query Result Set"| P5
    P2 -->|"streamTableData / exportDatabase"| P5
    P5 -->|"Sanitized Blob / Workbook Download"| Downloads
```

### Level 2: Large-File Ingestion & Streaming Export Decomposition

```mermaid
flowchart TD
    subgraph P2["Process 2.0: Large-File Ingestion & Heap Execution"]
        P21["2.1 Inspect First 512 Bytes & Validate Format (detector.js)"]
        P22["2.2 Read .sql in 1 MB Chunks & Decode UTF-8 (executeSqlStream)"]
        P23["2.3 Single-Pass State Parser & Dialect Normalizer (createSqlStreamParser)"]
        P24["2.4 Heap-Allocated Execution via iterateStatements (1000-Stmt Batches)"]
        P25["2.5 Binary ArrayBuffer Load & Lazy Snapshot Gate (>100MB .db / >25MB .sql)"]

        P21 -->|".sql Script"| P22
        P22 -->|"Text Chunks"| P23
        P23 -->|"Normalized SQL Statements"| P24
        P21 -->|".db SQLite Binary"| P25
    end

    subgraph P5["Process 5.0: Streaming Export & Sanitization"]
        P51["5.1 Single-Prepared-Statement Stream (streamTableData: 5000 CSV / 1000 JSON)"]
        P52["5.2 Formula Neutralizer & Prototype-Safe Formatter (neutralizeFormula, Object.create null)"]
        P53["5.3 Chunked Blob / SheetJS Workbook Builder & Filename Sanitizer"]

        P51 -->|"Bounded Row Chunks"| P52
        P52 -->|"Safe CSV / JSON / XLSX Cells"| P53
    end

    D1[("D1: In-Memory SQLite WASM DB")]
    D2[("D2: Original Snapshot Cache")]
    Downloads["Browser Download Manager"]

    P24 -->|"Populate Tables & Indexes"| D1
    P25 -->|"Instantiate SQL.Database"| D1
    P25 -->|"Cache if Within Size Threshold"| D2
    D1 -->|"Step Prepared Statement"| P51
    P53 -->|"Sanitized File Download"| Downloads
```

---

## Supported File Formats

| Format | File Extensions | Header Signature | Support Level |
|---|---|---|---|
| SQLite 3 Database | `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3` | `SQLite format 3\0` (16 bytes) + valid page size | Full read, write, query, edit, and export |
| SQL Script / Dump | `.sql` | Text (SQL keywords or comments, no NUL bytes) | Stream-parsed into in-memory SQLite database |
| Sample Database | Built-in | Pre-generated in-memory `sample_ecommerce.db` | Full read, write, query, edit, and export |
| Microsoft Access | `.mdb`, `.accdb` | `0x00 0x01 0x00 0x00` (`Standard ACE DB` for `.accdb`) | Detection with unsupported notice |
| Berkeley DB | `.db` | Magic bytes `0x00053162` (BE or LE at offset 12) | Detection with unsupported notice |
| H2 Database | `.db`, `.h2.db` | Contains `-- H2` or `H2 Database` in header | Detection with unsupported notice |

---

## Architecture & Directory Structure

DB File Explorer is a pure, zero-build static web application with no build step, bundler, or `node_modules` runtime dependency.

```
db/
├── index.html              # HTML5 shell, CSP & referrer meta, vendored scripts
├── css/
│   └── style.css           # Vanilla CSS3 design system, <dialog>/popover styles, responsive rules
├── js/
│   ├── notifications.js    # Accessible toast notification system with Popover API top-layer sync
│   ├── detector.js         # Magic byte analyzer and format/header validator
│   ├── database.js         # SQL.js WASM wrapper, 1MB .sql streamer, heap query runner, CRUD & streamTableData
│   ├── export-manager.js   # Streaming CSV/JSON, SheetJS Excel (.xlsx), formula neutralization, .db download
│   ├── search-filter.js    # Column-aware filter builder and numeric/range input validation
│   ├── record-editor.js    # CRUD modal forms, _rowid_ fallback, __proto__ safety, NULL/BLOB guards
│   ├── table-view.js       # Paginated data grid, accessible sorting, quick search, schema/record modals
│   ├── query-editor.js     # Heap SQL console, snippets, history, multi-result paginated viewer
│   └── app.js              # Coordinator, routing, drag-and-drop, <dialog> modal manager, DOMContentLoaded bootstrap
├── lib/
│   ├── sql-wasm.js         # SQL.js JavaScript loader
│   ├── sql-wasm.wasm       # Compiled SQLite WebAssembly binary
│   └── xlsx.full.min.js    # SheetJS standalone library for Excel workbooks
├── workers/                # Reserved directory for future background workers
├── db-editing.md           # Persistent coding agent project memory
└── README.md               # Project documentation
```

### Module Responsibilities

- **`index.html`**: Defines the `#app` container, `no-referrer` and Content Security Policy `<meta>` tags, Google Fonts links, `css/style.css`, and ordered script tags for `lib/` and `js/`. Contains zero inline scripts.
- **`js/notifications.js`**: Renders up to 5 concurrent `success`, `error`, `warning`, and `info` toasts with `aria-live="polite"`, `role="alert"`/`status`, hover/focus timer pause, and `popover="manual"` top-layer synchronization.
- **`js/detector.js`**: Inspects header bytes without reading entire unsupported files into memory. Prioritizes binary SQLite magic signatures, validates SQLite page sizes, detects `.sql` scripts (handling UTF-8 BOM and NUL-byte checks), and identifies Access, Berkeley DB, and H2 files.
- **`js/database.js`**: Manages SQL.js initialization and database lifecycle. Supports `File`/`Blob`/`ArrayBuffer`/`Uint8Array` inputs, 1 MB chunked `.sql` streaming (`executeSqlStream` + `createSqlStreamParser`), MySQL/MariaDB normalization (`cleanCreateTable`, `convertAlterTableKeys`, `normalizeSqlStringEscapes`), heap-allocated `iterateStatements` execution (`execHeapStatement`, `execHeapQuery`), parameterized `buildWhereClause`, `streamTableData`, lazy reset snapshots, and multi-statement/CTE/backslash-safe `classifySQL`.
- **`js/table-view.js`**: Renders the table toolbar, incremental grid updates, pagination (`25/50/100/250`), `aria-sort` column sorting, Record Inspector modal, Table Schema modal, and filtered/page/full export modal.
- **`js/search-filter.js`**: Builds and validates compound text and numeric column filter rules (`contains`, `exact`, `starts_with`, `eq`, `gt`, `lt`, `between`, `is_null`, `not_null`).
- **`js/query-editor.js`**: Runs arbitrary SQL via `Database.executeSQL`, prompts confirmation for destructive operations (`DROP`, `DELETE`, `TRUNCATE`, `ALTER`), renders multi-result-set paginated tables (`50/100/250/500`), maintains up to 50 history items, and exports query results.
- **`js/record-editor.js`**: Builds Insert, Edit, and Delete modals from `PRAGMA table_info`, uses `_rowid_` fallback for keyless tables, protects BLOB and >200 KB text values as read-only, and uses `Object.create(null)` + `Object.defineProperty` for `__proto__`-safe field maps.
- **`js/export-manager.js`**: Provides streaming `exportTableCSV` / `exportTableJSON`, in-memory `exportCSV` / `exportJSON`, styled single/multi-table `exportExcel` / `exportMultiTableExcel`, `downloadDatabase`, `neutralizeFormula`, and `sanitizeFilename`.
- **`js/app.js`**: Coordinates navigation (`Overview`, `Tables`, `SQL Query Editor`, `Search & Filter`, `Export Centre`, `Database Info`), drag-and-drop and file picker ingestion, large-file size warnings and progress views, native `<dialog>` modals, status bar updates, `beforeunload` protection, and `DOMContentLoaded` bootstrap.

---

## Getting Started

Because DB File Explorer instantiates WebAssembly (`lib/sql-wasm.wasm`), modern browsers require serving the project over `http://` or `https://` rather than opening `index.html` directly via `file:///`.

### Prerequisites
A modern web browser with WebAssembly support:
- Google Chrome / Chromium 57+
- Mozilla Firefox 52+
- Apple Safari 11+
- Microsoft Edge 79+

### Running Locally

Serve the repository directory using any static HTTP server:

#### Option 1: Node.js (`serve` or `http-server`)
```bash
npx serve .
# Or specify a port:
npx http-server . -p 3000
```

#### Option 2: Python 3
```bash
python -m http.server 3000
```

#### Option 3: PHP
```bash
php -S localhost:3000
```

#### Option 4: VS Code Live Server
1. Open the project folder in VS Code.
2. Start **Go Live** from the status bar.

Open the served URL (for example `http://localhost:3000`) in your browser.

---

## Usage Guide

### 1. Opening a Database
- **Drag and Drop**: Drag any supported `.db`, `.sqlite`, `.sqlite3`, `.db3`, `.s3db`, `.sl3`, or `.sql` file onto the welcome dropzone or main application area.
- **File Picker**: Click **Open Database** in the top bar or **Browse Files** on the welcome screen.
- **Sample Database**: Click **Sample DB** in the top bar or **Load Demo E-Commerce Database** on the welcome screen to load `sample_ecommerce.db`.

### 2. Exploring Schema & Records
- Switch views using the left sidebar: **Overview**, **Tables**, **SQL Query Editor**, **Search & Filter**, **Export Centre**, and **Database Info**.
- In **Tables**, click any column header button to toggle ascending/descending sort, type in **Search records...** to filter across non-BLOB columns, or change **Rows per page** (`25`, `50`, `100`, `250`).
- Click the info icon button in the table header to inspect column constraints and the `CREATE TABLE` SQL, or click the eye icon on any row to open the **Record Inspector** modal.

### 3. Filtering Records
1. Click **Filters** in the table toolbar (or open **Search & Filter** in the sidebar to switch tables from a dropdown).
2. Click **Add Filter**, choose a column and operator, and enter filter value(s).
3. Add multiple rules as needed; click **Clear All** or the remove button on any row to clear filters.

### 4. Editing and Modifying Data
- **Add Record**: Click **Add Record**, enter field values (or check **NULL** for nullable columns; auto-increment integer primary keys can be left empty), and click **Insert Record**.
- **Edit Record**: Click the edit button on a row, update fields, and click **Save Changes**.
- **Delete Record**: Click the delete button on a row and confirm in the modal.
- **Save or Reset**: Watch for the `Unsaved changes` indicator in the top bar and footer status bar. Click **Save Database** to download `<name>_modified.<ext>`, or click the reset icon button to revert (available for `.db` files <= 100 MB and `.sql` files <= 25 MB).

### 5. Running Custom SQL Queries
1. Open **SQL Query Editor** from the sidebar.
2. Enter SQL or click a starter snippet (`Products`, `Customer Spending`, `Product Revenue`, `Summary View`), or click an entry in **Query History**.
3. Press `Ctrl + Enter` (or `Cmd + Enter`) or click **Run Query**.
4. Destructive statements (`DROP`, `DELETE`, `TRUNCATE`, `ALTER`, including inside multi-statement batches or `WITH` CTEs) prompt a confirmation dialog before execution.
5. Browse paginated results (`50`, `100`, `250`, `500` rows per page), switch between multiple result sets if returned, and click **Export Results** to save as CSV, JSON, or Excel.

### 6. Exporting Data
- **From a Table**: Click **Export** in the table header, choose **All records**, **Filtered results** (when active), or **Current page**, and select CSV, JSON, or Excel (`.xlsx`).
- **From Export Centre**: Export any table as CSV or JSON (streamed), export a single table or **All tables (multi-sheet)** to Excel with an optional summary sheet, or click **Download .db File**.

---

## Keyboard Shortcuts

| Shortcut | Context | Action |
|---|---|---|
| `Ctrl + Enter` / `Cmd + Enter` | SQL Query Editor | Execute SQL query |
| `Tab` | SQL Query Editor | Insert 2-space indentation |
| `Escape` | Native `<dialog>` / Mobile Drawer | Close open dialog or mobile sidebar |
| `Enter` / `Space` | Welcome Dropzone | Open native file chooser |

---

## Security & Privacy

DB File Explorer is designed around strict client-side isolation and defensive coding practices:
- **Zero Server Uploads**: All database files and `.sql` dumps are read via local browser `File`/`Blob` and `Uint8Array` APIs and processed strictly in browser WebAssembly memory.
- **Content Security Policy & Referrer Control**: `index.html` enforces `<meta name="referrer" content="no-referrer">` and `<meta http-equiv="Content-Security-Policy">` (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' data: blob:; object-src 'none'; base-uri 'self';`), with zero inline scripts or inline event handlers.
- **Offline Operation**: Once loaded, all database parsing, querying, editing, and exporting operate completely offline. External requests to Google Fonts are used only for optional Inter and JetBrains Mono typography with system font fallbacks.
- **Complete HTML & Attribute Escaping**: `App.escapeHTML` and `TableView.escapeHTML` escape `&`, `<`, `>`, `"`, and `'`, while modal titles, buttons, error messages, and inspector cells use `textContent` to prevent DOM XSS from untrusted database filenames, table/column names, or cell contents.
- **Parameterized Queries & Identifier Escaping**: `buildWhereClause`, `queryTable`, `getAllTableData`, `streamTableData`, `insertRecord`, `updateRecord`, and `deleteRecord` bind values as SQLite parameters, allowlist sort directions (`ASC` / `DESC`), and quote identifiers via `escapeIdentifier` (with empty and NUL-byte guards).
- **Destructive SQL Detection**: `classifySQL` and `isWriteOperation` parse all statements in multi-statement SQL inputs, unwrap `WITH (...)` CTEs, and set `backslashEscapes: false` for SQLite query classification to block `SELECT 'x\'; DROP ...` and CTE bypasses.
- **Spreadsheet Formula Injection Defense (CWE-1236)**: `ExportManager.neutralizeFormula` prefixes a leading `'` on both headers and string cells in CSV and Excel exports whenever values start with `=`, `+`, `-`, `@`, `\t`, `\r`, or `\n` (including after leading whitespace, control characters, Unicode spaces, or BOM).
- **Prototype Safety & Download Hygiene**: `exportJSON`, `exportTableJSON`, and `RecordEditor` construct field maps with `Object.create(null)` and `Object.defineProperty` so columns named `__proto__` never trigger prototype collisions. Download filenames are sanitized via `sanitizeFilename` and Blob links use `rel="noopener noreferrer"` with delayed `URL.revokeObjectURL`.

---

## Developer Attribution

Developed by [Atul Sah](https://atulsah.in)

---

## Third-Party Libraries & Licenses

DB File Explorer bundles open-source libraries locally in the `lib/` directory:
- **SQL.js**: Port of SQLite to WebAssembly (`lib/sql-wasm.js`, `lib/sql-wasm.wasm`). Licensed under the MIT License; SQLite itself is in the public domain.
- **SheetJS (xlsx)**: Standalone spreadsheet generator (`lib/xlsx.full.min.js`).
- **Inter & JetBrains Mono**: Web typography loaded via Google Fonts with local system fallbacks. Licensed under the SIL Open Font License (OFL).
