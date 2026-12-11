/**
 * database.js - SQLite database adapter using SQL.js
 *
 * Manages database lifecycle: open, query, modify, export, close.
 * Supports streaming .sql script ingestion and memory-safe large .db handling.
 */
const Database = (() => {
  const SQL_CHUNK_BYTES = 1024 * 1024; // 1 MB streaming read/decode chunks
  const SQL_TX_BATCH_SIZE = 1000;      // statements per transaction during .sql import
  const MAX_DB_RESET_CACHE_BYTES = 100 * 1024 * 1024;  // 100 MB
  const MAX_SQL_RESET_CACHE_BYTES = 25 * 1024 * 1024;  // 25 MB
  const WRITE_KEYWORDS = new Set([
    'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'CREATE',
    'REPLACE', 'TRUNCATE', 'REINDEX', 'VACUUM', 'ATTACH',
    'DETACH', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE'
  ]);
  const DESTRUCTIVE_KEYWORDS = new Set(['DROP', 'DELETE', 'TRUNCATE', 'ALTER']);

  let db = null;
  let originalBytes = null;
  let sqlSnapshotEligible = false;
  let filename = '';
  let fileSize = 0;
  let format = null;
  let modified = false;
  let SQL = null;

  /**
   * Initialise SQL.js (load WASM).
   */
  async function initSqlJs() {
    if (SQL) return;
    if (typeof initSqlJs_loader !== 'function') {
      throw new Error('SQL.js loader is not initialized.');
    }
    SQL = await initSqlJs_loader({
      locateFile: file => `lib/${file}`
    });
  }

  /**
   * Yield to the browser event loop during long streaming imports so UI stays responsive.
   */
  function yieldToMain() {
    return new Promise(resolve => setTimeout(resolve, 0));
  }

  function emitProgress(onProgress, phase, percent, loaded, total, message) {
    if (typeof onProgress !== 'function') return;
    try {
      onProgress({
        phase,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        loaded,
        total,
        message
      });
    } catch (_) {}
  }

  /**
   * Open a database from a File, Blob, ArrayBuffer, or TypedArray.
   * @param {File|Blob|ArrayBuffer|ArrayBufferView} input
   * @param {string} [name]
   * @param {{ onProgress?: Function }} [options]
   */
  async function open(input, name, options = {}) {
    await initSqlJs();

    const onProgress = options && typeof options.onProgress === 'function' ? options.onProgress : null;
    const isBlob = typeof Blob !== 'undefined' && input instanceof Blob;
    const resolvedName = (typeof name === 'string' && name)
      ? name
      : (input && typeof input.name === 'string' && input.name ? input.name : 'database.db');

    let totalSize = 0;
    let bytes = null;
    let headerBytes = null;

    if (isBlob) {
      totalSize = input.size;
      if (totalSize === 0) {
        throw new Error('The selected file is empty (0 bytes).');
      }
      emitProgress(onProgress, 'reading', 2, 0, totalSize, 'Inspecting file header...');
      const headerSlice = input.slice(0, Math.min(512, totalSize));
      headerBytes = new Uint8Array(await headerSlice.arrayBuffer());
    } else if (input instanceof ArrayBuffer) {
      totalSize = input.byteLength;
      bytes = new Uint8Array(input);
      headerBytes = bytes.subarray(0, Math.min(512, bytes.length));
    } else if (ArrayBuffer.isView(input)) {
      totalSize = input.byteLength;
      bytes = input instanceof Uint8Array
        ? input
        : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      headerBytes = bytes.subarray(0, Math.min(512, bytes.length));
    } else {
      throw new Error('Unsupported file input. Expected File, Blob, ArrayBuffer, or Uint8Array.');
    }

    if (!headerBytes || headerBytes.length === 0) {
      throw new Error('The selected file is empty (0 bytes).');
    }

    // Detect format using header bytes only (avoids reading huge unsupported files into memory)
    const detectedFormat = FormatDetector.detect(headerBytes, resolvedName);
    if (!detectedFormat.supported) {
      throw new Error(`Unsupported format: ${detectedFormat.name}. ${detectedFormat.info}`);
    }

    const isSql = Boolean(detectedFormat.isSqlScript || resolvedName.toLowerCase().endsWith('.sql'));
    if (!isSql) {
      const validation = FormatDetector.validateSQLiteHeader(headerBytes);
      if (!validation.valid) {
        throw new Error(`Invalid SQLite file: ${validation.reason}`);
      }
    }

    close();

    // Handle .sql script / dump files via chunked streaming
    if (isSql) {
      try {
        db = new SQL.Database();
        const stats = await executeSqlStream(isBlob ? input : bytes, totalSize, onProgress);

        filename = resolvedName;
        fileSize = totalSize;
        format = {
          name: 'SQL Script (.sql)',
          supported: true,
          info: `SQL script loaded and converted into in-memory SQLite database (${stats.successCount.toLocaleString()} statements executed).`
        };
        // Defer db.export() until first write (and skip for >25MB .sql to avoid doubling memory)
        originalBytes = null;
        sqlSnapshotEligible = totalSize <= MAX_SQL_RESET_CACHE_BYTES;
        modified = false;

        emitProgress(onProgress, 'ready', 100, totalSize, totalSize, 'Database ready');
        return getInfo();
      } catch (e) {
        close();
        throw new Error(`Failed to load SQL file: ${e.message}`);
      }
    }

    // Handle binary SQLite database files
    try {
      if (isBlob) {
        emitProgress(onProgress, 'reading', 15, 0, totalSize, 'Reading SQLite database file...');
        const buf = await input.arrayBuffer();
        bytes = new Uint8Array(buf);
      }

      emitProgress(onProgress, 'initializing', 65, totalSize, totalSize, 'Loading SQLite database into WebAssembly...');
      db = new SQL.Database(bytes);
    } catch (e) {
      close();
      const msg = e && e.message ? e.message : String(e);
      if (/memory|bounds|rangeerror|allocation|oom/i.test(msg)) {
        throw new Error(`Unable to load database into browser memory (file size may exceed WebAssembly limits): ${msg}`);
      }
      throw new Error(`Failed to open database: ${msg}`);
    }

    // SQL.Database(bytes) copies bytes into MEMFS internally without mutating input.
    // Avoid duplicating huge buffers with bytes.slice(); drop reset cache for >100MB files so GC can reclaim bytes.
    originalBytes = bytes.length <= MAX_DB_RESET_CACHE_BYTES ? bytes : null;
    sqlSnapshotEligible = false;
    filename = resolvedName;
    fileSize = bytes.length;
    format = detectedFormat;
    modified = false;

    emitProgress(onProgress, 'ready', 100, totalSize, totalSize, 'Database ready');
    return getInfo();
  }

  /**
   * Load a rich sample e-commerce database for instant interactive exploration.
   */
  async function loadSampleDatabase() {
    await initSqlJs();
    close();

    db = new SQL.Database();

    const sampleSQL = `
      CREATE TABLE categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        description TEXT
      );

      INSERT INTO categories (id, name, slug, description) VALUES
      (1, 'Electronics', 'electronics', 'Smart devices, computer hardware and peripherals'),
      (2, 'Audio & Video', 'audio-video', 'Studio headphones, speakers and audio equipment'),
      (3, 'Office Furniture', 'office-furniture', 'Ergonomic seating, height-adjustable desks and lighting'),
      (4, 'Accessories', 'accessories', 'Cables, high-speed docks, chargers and laptop stands'),
      (5, 'Books & Guides', 'books-guides', 'Software architecture, database design and AI textbooks');

      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        category_id INTEGER,
        sku TEXT UNIQUE NOT NULL,
        price REAL NOT NULL,
        stock INTEGER NOT NULL,
        rating REAL DEFAULT 4.5,
        is_active INTEGER DEFAULT 1,
        FOREIGN KEY (category_id) REFERENCES categories(id)
      );

      INSERT INTO products (id, name, category_id, sku, price, stock, rating, is_active) VALUES
      (1, 'UltraWide 38" Curved Monitor', 1, 'MON-UW-38', 899.99, 14, 4.8, 1),
      (2, 'Mechanical Keyboard (Linear Switches)', 1, 'KB-MECH-RGB', 149.50, 42, 4.7, 1),
      (3, 'Precision Ergonomic Mouse', 1, 'MOU-ERG-PR', 79.99, 65, 4.6, 1),
      (4, 'Thunderbolt 4 Docking Station', 1, 'DCK-TB4-PRO', 249.00, 28, 4.9, 1),
      (5, '4K Ultra HD Streaming Webcam', 1, 'CAM-4K-UHD', 129.99, 35, 4.5, 1),
      (6, 'Active Noise-Cancelling Headphones', 2, 'AUD-ANC-HP', 299.95, 22, 4.9, 1),
      (7, 'Studio Desktop Reference Monitors', 2, 'AUD-SPK-STD', 189.00, 18, 4.6, 1),
      (8, 'USB-C Cardioid Condenser Microphone', 2, 'MIC-USB-CRD', 119.50, 40, 4.7, 1),
      (9, 'Wireless Earbuds with Transparency', 2, 'AUD-BUD-WL', 159.00, 50, 4.4, 1),
      (10, 'Ergonomic Mesh Task Chair', 3, 'CHR-MSH-PRO', 449.00, 12, 4.8, 1),
      (11, 'Dual-Motor Standing Desk (160x80cm)', 3, 'DSK-SIT-STD', 599.00, 8, 4.9, 1),
      (12, 'Anti-Fatigue Standing Mat', 3, 'MAT-ERG-60', 49.99, 75, 4.5, 1),
      (13, 'LED Monitor Light Bar', 3, 'LGT-BAR-MN', 69.95, 60, 4.7, 1),
      (14, 'Braided 100W USB-C Cable (2m)', 4, 'CAB-USBC-2M', 18.99, 120, 4.8, 1),
      (15, 'Aluminum Laptop Riser Stand', 4, 'ACC-STD-ALU', 39.99, 85, 4.6, 1),
      (16, 'MagSafe Dual Wireless Charger', 4, 'CHG-MAG-2IN1', 59.50, 45, 4.3, 1),
      (17, 'Cable Management Routing Kit', 4, 'ACC-CBL-MGT', 24.99, 110, 4.5, 1),
      (18, 'Designing Data-Intensive Applications', 5, 'BK-DDIA-ORE', 44.99, 30, 4.9, 1),
      (19, 'Database Internals: Storage Engines', 5, 'BK-DBINT-ORE', 49.50, 25, 4.8, 1),
      (20, 'System Design Interview Handbook', 5, 'BK-SYS-DSN', 39.00, 40, 4.7, 1);

      CREATE TABLE customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT,
        city TEXT,
        country TEXT,
        status TEXT DEFAULT 'active',
        created_at TEXT DEFAULT '2026-02-15 10:00:00'
      );

      INSERT INTO customers (id, name, email, phone, city, country, status, created_at) VALUES
      (1, 'Alex Rivera', 'alex.rivera@example.com', '+1-555-0101', 'San Francisco', 'United States', 'active', '2026-01-15 10:20:00'),
      (2, 'Sophie Dubois', 'sophie.dubois@example.fr', '+33-1-4005-0102', 'Paris', 'France', 'active', '2026-01-20 14:35:00'),
      (3, 'Kenji Takahashi', 'kenji.takahashi@example.jp', '+81-3-5555-0103', 'Tokyo', 'Japan', 'active', '2026-02-01 09:15:00'),
      (4, 'Elena Rostov', 'elena.rostov@example.de', '+49-30-5555-0104', 'Berlin', 'Germany', 'active', '2026-02-05 11:45:00'),
      (5, 'Marcus Vance', 'marcus.vance@example.co.uk', '+44-20-7946-0105', 'London', 'United Kingdom', 'active', '2026-02-10 16:20:00'),
      (6, 'Priya Sharma', 'priya.sharma@example.in', '+91-22-5555-0106', 'Bengaluru', 'India', 'active', '2026-02-15 13:10:00'),
      (7, 'Liam O''Connor', 'liam.oconnor@example.ie', '+353-1-496-0107', 'Dublin', 'Ireland', 'active', '2026-02-20 17:00:00'),
      (8, 'Camila Santos', 'camila.santos@example.br', '+55-11-5555-0108', 'Sao Paulo', 'Brazil', 'active', '2026-02-25 10:50:00'),
      (9, 'Lucas Meyer', 'lucas.meyer@example.ch', '+41-22-5555-0109', 'Zurich', 'Switzerland', 'inactive', '2026-03-01 08:30:00'),
      (10, 'Hanna Lindqvist', 'hanna.l@example.se', '+46-8-5555-0110', 'Stockholm', 'Sweden', 'active', '2026-03-05 15:40:00'),
      (11, 'David Chen', 'david.chen@example.ca', '+1-416-555-0111', 'Toronto', 'Canada', 'active', '2026-03-10 12:25:00'),
      (12, 'Fatima Al-Mansoor', 'fatima.m@example.ae', '+971-4-555-0112', 'Dubai', 'UAE', 'active', '2026-03-12 18:05:00'),
      (13, 'Matteo Rossi', 'matteo.rossi@example.it', '+39-06-5555-0113', 'Milan', 'Italy', 'active', '2026-03-15 11:15:00'),
      (14, 'Chloe Zhang', 'chloe.zhang@example.sg', '+65-6555-0114', 'Singapore', 'Singapore', 'active', '2026-03-18 14:50:00'),
      (15, 'Diego Morales', 'diego.m@example.mx', '+52-55-5555-0115', 'Mexico City', 'Mexico', 'active', '2026-03-22 09:40:00');

      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_id INTEGER NOT NULL,
        order_date TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('completed', 'shipped', 'processing', 'pending', 'cancelled')),
        total_amount REAL NOT NULL,
        payment_method TEXT NOT NULL,
        shipping_city TEXT,
        FOREIGN KEY (customer_id) REFERENCES customers(id)
      );

      INSERT INTO orders (id, customer_id, order_date, status, total_amount, payment_method, shipping_city) VALUES
      (1, 1, '2026-03-01', 'completed', 1049.49, 'Credit Card', 'San Francisco'),
      (2, 2, '2026-03-02', 'completed', 299.95, 'PayPal', 'Paris'),
      (3, 3, '2026-03-03', 'shipped', 678.99, 'Credit Card', 'Tokyo'),
      (4, 4, '2026-03-04', 'completed', 899.99, 'Wire Transfer', 'Berlin'),
      (5, 5, '2026-03-05', 'shipped', 129.99, 'Credit Card', 'London'),
      (6, 6, '2026-03-06', 'completed', 169.49, 'Credit Card', 'Bengaluru'),
      (7, 7, '2026-03-07', 'processing', 648.99, 'Apple Pay', 'Dublin'),
      (8, 8, '2026-03-08', 'shipped', 79.99, 'Credit Card', 'Sao Paulo'),
      (9, 10, '2026-03-09', 'completed', 449.00, 'Credit Card', 'Stockholm'),
      (10, 11, '2026-03-10', 'processing', 267.99, 'PayPal', 'Toronto'),
      (11, 12, '2026-03-11', 'shipped', 94.49, 'Credit Card', 'Dubai'),
      (12, 13, '2026-03-12', 'pending', 599.00, 'Wire Transfer', 'Milan'),
      (13, 14, '2026-03-13', 'completed', 389.00, 'Credit Card', 'Singapore'),
      (14, 15, '2026-03-14', 'cancelled', 899.99, 'Credit Card', 'Mexico City'),
      (15, 1, '2026-03-15', 'completed', 149.50, 'Apple Pay', 'San Francisco'),
      (16, 2, '2026-03-16', 'shipped', 39.99, 'PayPal', 'Paris'),
      (17, 3, '2026-03-17', 'completed', 119.50, 'Credit Card', 'Tokyo'),
      (18, 5, '2026-03-18', 'completed', 44.99, 'Credit Card', 'London'),
      (19, 6, '2026-03-19', 'shipped', 249.00, 'Credit Card', 'Bengaluru'),
      (20, 11, '2026-03-20', 'processing', 159.00, 'PayPal', 'Toronto');

      CREATE TABLE order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        quantity INTEGER NOT NULL,
        unit_price REAL NOT NULL,
        FOREIGN KEY (order_id) REFERENCES orders(id),
        FOREIGN KEY (product_id) REFERENCES products(id)
      );

      INSERT INTO order_items (id, order_id, product_id, quantity, unit_price) VALUES
      (1, 1, 1, 1, 899.99),
      (2, 1, 2, 1, 149.50),
      (3, 2, 6, 1, 299.95),
      (4, 3, 11, 1, 599.00),
      (5, 3, 3, 1, 79.99),
      (6, 4, 1, 1, 899.99),
      (7, 5, 5, 1, 129.99),
      (8, 6, 2, 1, 149.50),
      (9, 6, 14, 1, 18.99),
      (10, 7, 11, 1, 599.00),
      (11, 7, 12, 1, 49.99),
      (12, 8, 3, 1, 79.99),
      (13, 9, 10, 1, 449.00),
      (14, 10, 4, 1, 249.00),
      (15, 10, 14, 1, 18.99),
      (16, 11, 13, 1, 69.95),
      (17, 11, 17, 1, 24.99),
      (18, 12, 11, 1, 599.00),
      (19, 13, 6, 1, 299.95),
      (20, 13, 15, 1, 39.99),
      (21, 13, 18, 1, 44.99),
      (22, 14, 1, 1, 899.99),
      (23, 15, 2, 1, 149.50),
      (24, 16, 15, 1, 39.99),
      (25, 17, 8, 1, 119.50),
      (26, 18, 18, 1, 44.99),
      (27, 19, 4, 1, 249.00),
      (28, 20, 9, 1, 159.00);

      CREATE INDEX idx_products_category ON products(category_id);
      CREATE INDEX idx_orders_customer ON orders(customer_id);
      CREATE INDEX idx_orders_date ON orders(order_date);
      CREATE INDEX idx_order_items_order ON order_items(order_id);

      CREATE VIEW v_customer_order_summary AS
      SELECT
        c.id AS customer_id,
        c.name AS customer_name,
        c.email,
        c.country,
        COUNT(o.id) AS total_orders,
        ROUND(COALESCE(SUM(o.total_amount), 0), 2) AS total_spent
      FROM customers c
      LEFT JOIN orders o ON c.id = o.customer_id
      GROUP BY c.id, c.name, c.email, c.country
      ORDER BY total_spent DESC;
    `;

    db.exec(sampleSQL);

    originalBytes = db.export();
    sqlSnapshotEligible = false;
    filename = 'sample_ecommerce.db';
    fileSize = originalBytes.length;
    format = { name: 'SQLite 3.x', supported: true, info: 'In-memory sample store database' };
    modified = false;

    return getInfo();
  }

  /**
   * Close the current database and release memory.
   */
  function close() {
    if (db) {
      try { db.close(); } catch (_) {}
      db = null;
    }
    originalBytes = null;
    sqlSnapshotEligible = false;
    filename = '';
    fileSize = 0;
    format = null;
    modified = false;
  }

  function isLoaded() {
    return db !== null;
  }

  function isModified() {
    return modified;
  }

  function markModified() {
    ensureOriginalSnapshot();
    modified = true;
  }

  function getInfo() {
    if (!db) return null;
    return {
      filename,
      fileSize,
      format: format ? format.name : 'Unknown',
      formatInfo: format ? format.info : '',
      modified,
      canReset: Boolean(originalBytes || sqlSnapshotEligible)
    };
  }

  /**
   * Lazily capture originalBytes before the first write mutation for eligible .sql databases.
   */
  function ensureOriginalSnapshot() {
    if (originalBytes || !sqlSnapshotEligible || !db) return;
    sqlSnapshotEligible = false;
    try {
      originalBytes = db.export();
    } catch (_) {
      originalBytes = null;
    }
  }

  /**
   * Get all user tables.
   */
  function getTables() {
    if (!db) return [];
    const result = db.exec(`
      SELECT name FROM sqlite_master
      WHERE type='table' AND name NOT LIKE 'sqlite_%'
      ORDER BY name
    `);
    if (!result.length) return [];
    return result[0].values.map(r => r[0]);
  }

  /**
   * Get all views.
   */
  function getViews() {
    if (!db) return [];
    const result = db.exec(`
      SELECT name FROM sqlite_master
      WHERE type='view'
      ORDER BY name
    `);
    if (!result.length) return [];
    return result[0].values.map(r => r[0]);
  }

  /**
   * Get all indexes.
   */
  function getIndexes() {
    if (!db) return [];
    const result = db.exec(`
      SELECT name, tbl_name FROM sqlite_master
      WHERE type='index' AND name NOT LIKE 'sqlite_%'
      ORDER BY tbl_name, name
    `);
    if (!result.length) return [];
    return result[0].values.map(r => ({ name: r[0], table: r[1] }));
  }

  /**
   * Get table column info.
   */
  function getTableInfo(tableName) {
    if (!db) return [];
    const safeName = escapeIdentifier(tableName);
    const result = db.exec(`PRAGMA table_info(${safeName})`);
    if (!result.length) return [];
    return result[0].values.map(r => ({
      cid: r[0],
      name: r[1],
      type: r[2] || 'ANY',
      notNull: r[3] === 1,
      defaultValue: r[4],
      primaryKey: r[5] > 0,
      pkOrder: r[5]
    }));
  }

  /**
   * Get row count for a table.
   */
  function getRowCount(tableName) {
    if (!db) return 0;
    const safeName = escapeIdentifier(tableName);
    const result = db.exec(`SELECT COUNT(*) FROM ${safeName}`);
    if (!result.length) return 0;
    return result[0].values[0][0];
  }

  /**
   * Get table creation SQL.
   */
  function getTableSQL(tableName) {
    if (!db) return '';
    const result = db.exec(`SELECT sql FROM sqlite_master WHERE name = ?`, [tableName]);
    if (!result.length || !result[0].values.length) return '';
    return result[0].values[0][0] || '';
  }

  /**
   * Get full schema SQL.
   */
  function getFullSchema() {
    if (!db) return '';
    const result = db.exec(`SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name`);
    if (!result.length) return '';
    return result[0].values.map(r => r[0]).join(';\n\n') + ';';
  }

  /**
   * Build parameterized WHERE clause from structured search and filters.
   */
  function buildWhereClause({ search = '', searchColumns = [], filters = [] } = {}) {
    const conditions = [];
    const params = [];

    if (search && Array.isArray(searchColumns) && searchColumns.length > 0) {
      const searchStr = String(search);
      const pattern = `%${escapeLike(searchStr)}%`;
      const searchConds = [];
      for (const col of searchColumns) {
        if (typeof col !== 'string' || !col) continue;
        params.push(pattern);
        searchConds.push(`${escapeIdentifier(col)} LIKE ? ESCAPE '\\'`);
      }
      if (searchConds.length > 0) {
        conditions.push(`(${searchConds.join(' OR ')})`);
      }
    }

    if (Array.isArray(filters)) {
      for (const f of filters) {
        if (!f || typeof f.column !== 'string' || !f.column) continue;
        const colId = escapeIdentifier(f.column);
        switch (f.operator) {
          case 'contains': {
            if (f.value === undefined || f.value === null || String(f.value) === '') break;
            params.push(`%${escapeLike(String(f.value))}%`);
            conditions.push(`${colId} LIKE ? ESCAPE '\\'`);
            break;
          }
          case 'exact': {
            if (f.value === undefined || f.value === null || String(f.value) === '') break;
            params.push(String(f.value));
            conditions.push(`${colId} = ?`);
            break;
          }
          case 'starts_with': {
            if (f.value === undefined || f.value === null || String(f.value) === '') break;
            params.push(`${escapeLike(String(f.value))}%`);
            conditions.push(`${colId} LIKE ? ESCAPE '\\'`);
            break;
          }
          case 'eq':
          case 'gt':
          case 'lt': {
            if (f.value === undefined || f.value === null || String(f.value).trim() === '') break;
            const num = Number(f.value);
            if (!Number.isFinite(num)) break;
            const op = f.operator === 'eq' ? '=' : (f.operator === 'gt' ? '>' : '<');
            params.push(num);
            conditions.push(`${colId} ${op} ?`);
            break;
          }
          case 'between': {
            if (f.valueMin === undefined || f.valueMin === null || String(f.valueMin).trim() === '') break;
            if (f.valueMax === undefined || f.valueMax === null || String(f.valueMax).trim() === '') break;
            const min = Number(f.valueMin);
            const max = Number(f.valueMax);
            if (!Number.isFinite(min) || !Number.isFinite(max)) break;
            params.push(min, max);
            conditions.push(`${colId} BETWEEN ? AND ?`);
            break;
          }
          case 'is_null':
            conditions.push(`${colId} IS NULL`);
            break;
          case 'not_null':
            conditions.push(`${colId} IS NOT NULL`);
            break;
        }
      }
    }

    return {
      whereClause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
      params
    };
  }

  function sanitizeNonNegativeInt(val, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return fallback;
    return Math.floor(n);
  }

  /**
   * Execute a SELECT-like query with pagination.
   */
  function queryTable(tableName, {
    offset = 0,
    limit = 50,
    orderBy = null,
    orderDir = 'ASC',
    search = '',
    searchColumns = [],
    filters = [],
    includeRowId = false
  } = {}) {
    if (!db) {
      return includeRowId
        ? { columns: [], rows: [], total: 0, rowids: null }
        : { columns: [], rows: [], total: 0 };
    }

    const safeName = escapeIdentifier(tableName);
    const safeLimit = sanitizeNonNegativeInt(limit, 50);
    const safeOffset = sanitizeNonNegativeInt(offset, 0);
    const { whereClause, params } = buildWhereClause({ search, searchColumns, filters });

    const countResult = db.exec(`SELECT COUNT(*) FROM ${safeName} ${whereClause}`, params);
    const total = countResult.length ? countResult[0].values[0][0] : 0;

    let orderClause = '';
    if (orderBy) {
      const dir = orderDir === 'DESC' ? 'DESC' : 'ASC';
      orderClause = `ORDER BY ${escapeIdentifier(orderBy)} ${dir}`;
    }

    const dataParams = [...params, safeLimit, safeOffset];

    const runSelect = (selectPrefix, stripFirstCol) => {
      const dataSQL = `${selectPrefix} FROM ${safeName} ${whereClause} ${orderClause} LIMIT ? OFFSET ?`;
      const stmt = db.prepare(dataSQL);
      try {
        stmt.bind(dataParams);
        const allCols = stmt.getColumnNames();
        const columns = stripFirstCol ? allCols.slice(1) : allCols;
        const rows = [];
        const rowids = stripFirstCol ? [] : null;
        while (stmt.step()) {
          const row = stmt.get();
          if (stripFirstCol) {
            rowids.push(row[0]);
            rows.push(row.slice(1));
          } else {
            rows.push(row);
          }
        }
        return { columns, rows, rowids };
      } finally {
        stmt.free();
      }
    };

    try {
      if (includeRowId) {
        try {
          const res = runSelect('SELECT _rowid_ AS "__db_rowid__", *', true);
          return { columns: res.columns, rows: res.rows, total, rowids: res.rowids };
        } catch (_) {
          // Table is WITHOUT ROWID or a VIEW
          const res = runSelect('SELECT *', false);
          return { columns: res.columns, rows: res.rows, total, rowids: null };
        }
      }

      const res = runSelect('SELECT *', false);
      return { columns: res.columns, rows: res.rows, total };
    } catch (e) {
      throw new Error(`Query error: ${e.message}`);
    }
  }

  /**
   * Execute arbitrary SQL via heap-allocated iterateStatements (avoids WASM stack overflow).
   * Returns { results: [...], changes: number, duration: number }
   */
  function executeSQL(sql) {
    if (!db) throw new Error('No database loaded.');
    if (typeof sql !== 'string') throw new Error('SQL input must be a string.');

    const start = performance.now();
    const isWrite = isWriteOperation(sql);
    if (isWrite) {
      ensureOriginalSnapshot();
    }

    let results = [];
    let changes = 0;
    let error = null;

    try {
      results = execHeapQuery(db, sql);
      try {
        changes = db.getRowsModified();
      } catch (_) {}
    } catch (e) {
      error = e;
    }

    const duration = performance.now() - start;

    if (error) {
      throw new Error(error.message);
    }

    if (isWrite) {
      modified = true;
    }

    return { results, changes, duration };
  }

  /**
   * Insert a record into a table.
   */
  function insertRecord(tableName, data) {
    if (!db) throw new Error('No database loaded.');
    if (!data || typeof data !== 'object') throw new Error('Record data is required.');

    const columns = Object.keys(data);
    if (columns.length === 0) throw new Error('At least one column value is required.');
    const values = columns.map(c => data[c]);
    const safeName = escapeIdentifier(tableName);
    const colList = columns.map(c => escapeIdentifier(c)).join(', ');
    const placeholders = columns.map(() => '?').join(', ');

    const sql = `INSERT INTO ${safeName} (${colList}) VALUES (${placeholders})`;

    ensureOriginalSnapshot();
    try {
      db.run(sql, values);
      modified = true;
      return { success: true, changes: db.getRowsModified() };
    } catch (e) {
      throw new Error(`Insert failed: ${e.message}`);
    }
  }

  /**
   * Update a record.
   * @param {string} tableName
   * @param {Object} data - column: value pairs to set
   * @param {Object} where - column: value pairs for WHERE (primary key or _rowid_)
   */
  function updateRecord(tableName, data, where) {
    if (!db) throw new Error('No database loaded.');
    if (!data || typeof data !== 'object' || Object.keys(data).length === 0) {
      throw new Error('At least one field to update is required.');
    }
    if (!where || typeof where !== 'object' || Object.keys(where).length === 0) {
      throw new Error('WHERE condition is required to update a record.');
    }

    const safeName = escapeIdentifier(tableName);
    const setClauses = [];
    const setValues = [];
    for (const col of Object.keys(data)) {
      setClauses.push(`${escapeIdentifier(col)} = ?`);
      setValues.push(data[col]);
    }

    const whereClauses = [];
    const whereValues = [];
    for (const col of Object.keys(where)) {
      const val = where[col];
      if (val === null || val === undefined) {
        whereClauses.push(`${escapeIdentifier(col)} IS NULL`);
      } else {
        whereClauses.push(`${escapeIdentifier(col)} = ?`);
        whereValues.push(val);
      }
    }

    const sql = `UPDATE ${safeName} SET ${setClauses.join(', ')} WHERE ${whereClauses.join(' AND ')}`;
    const params = [...setValues, ...whereValues];

    ensureOriginalSnapshot();
    try {
      db.run(sql, params);
      const changes = db.getRowsModified();
      if (changes > 0) modified = true;
      return { success: true, changes };
    } catch (e) {
      throw new Error(`Update failed: ${e.message}`);
    }
  }

  /**
   * Delete record(s).
   */
  function deleteRecord(tableName, where) {
    if (!db) throw new Error('No database loaded.');
    if (!where || typeof where !== 'object' || Object.keys(where).length === 0) {
      throw new Error('WHERE condition is required to delete a record.');
    }

    const safeName = escapeIdentifier(tableName);
    const whereClauses = [];
    const whereValues = [];
    for (const col of Object.keys(where)) {
      const val = where[col];
      if (val === null || val === undefined) {
        whereClauses.push(`${escapeIdentifier(col)} IS NULL`);
      } else {
        whereClauses.push(`${escapeIdentifier(col)} = ?`);
        whereValues.push(val);
      }
    }

    const sql = `DELETE FROM ${safeName} WHERE ${whereClauses.join(' AND ')}`;

    ensureOriginalSnapshot();
    try {
      db.run(sql, whereValues);
      const changes = db.getRowsModified();
      if (changes > 0) modified = true;
      return { success: true, changes };
    } catch (e) {
      throw new Error(`Delete failed: ${e.message}`);
    }
  }

  /**
   * Export the current database as a Uint8Array.
   */
  function exportDatabase() {
    if (!db) throw new Error('No database loaded.');
    try {
      return db.export();
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      throw new Error(`Failed to export database (may exceed browser memory limits): ${msg}`);
    }
  }

  /**
   * Reset database to the original uploaded state.
   */
  function resetToOriginal() {
    if (!originalBytes) {
      throw new Error('Original database snapshot is unavailable (disabled for large files to conserve memory). Please re-open the file to reset.');
    }
    if (db) {
      try { db.close(); } catch (_) {}
    }
    db = new SQL.Database(originalBytes);
    modified = false;
  }

  /**
   * Get data from a table (for export), using parameterized filters and allowlisted sorting.
   * @param {string} tableName
   * @param {Object} [opts]
   * @returns {{ columns: string[], rows: any[][] }}
   */
  function getAllTableData(tableName, opts = {}) {
    if (!db) return { columns: [], rows: [] };

    const safeName = escapeIdentifier(tableName);
    const { whereClause, params } = buildWhereClause({
      search: opts.search || '',
      searchColumns: opts.searchColumns || [],
      filters: opts.filters || []
    });

    let sql = `SELECT * FROM ${safeName}`;
    if (whereClause) sql += ` ${whereClause}`;

    if (opts.orderBy) {
      const dir = opts.orderDir === 'DESC' ? 'DESC' : 'ASC';
      sql += ` ORDER BY ${escapeIdentifier(opts.orderBy)} ${dir}`;
    }

    if (opts.limit !== undefined && opts.limit !== null) {
      const safeLimit = sanitizeNonNegativeInt(opts.limit, 0);
      sql += ` LIMIT ?`;
      params.push(safeLimit);
      if (opts.offset !== undefined && opts.offset !== null) {
        const safeOffset = sanitizeNonNegativeInt(opts.offset, 0);
        sql += ` OFFSET ?`;
        params.push(safeOffset);
      }
    }

    const stmt = db.prepare(sql);
    try {
      if (params.length > 0) stmt.bind(params);
      const columns = stmt.getColumnNames();
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.get());
      }
      if (columns.length === 0) {
        const colInfo = getTableInfo(tableName);
        return { columns: colInfo.map(c => c.name), rows: [] };
      }
      return { columns, rows };
    } finally {
      stmt.free();
    }
  }

  /**
   * Stream table rows in bounded chunks using a single prepared statement (O(N)).
   * @param {string} tableName
   * @param {Object} opts
   * @param {(chunk: { columns: string[], rows: any[][], offset: number, chunkIndex: number }) => void|Promise<void>} onChunk
   */
  function streamTableData(tableName, opts = {}, onChunk) {
    if (!db || typeof onChunk !== 'function') return Promise.resolve();

    const safeName = escapeIdentifier(tableName);
    const chunkSize = Math.max(1, sanitizeNonNegativeInt(opts.chunkSize, 5000));
    const { whereClause, params } = buildWhereClause({
      search: opts.search || '',
      searchColumns: opts.searchColumns || [],
      filters: opts.filters || []
    });

    let sql = `SELECT * FROM ${safeName}`;
    if (whereClause) sql += ` ${whereClause}`;

    if (opts.orderBy) {
      const dir = opts.orderDir === 'DESC' ? 'DESC' : 'ASC';
      sql += ` ORDER BY ${escapeIdentifier(opts.orderBy)} ${dir}`;
    }

    const stmt = db.prepare(sql);
    let columns = [];
    let batch = [];
    let offset = 0;
    let chunkIndex = 0;

    const resumeAsync = async (pendingPromise) => {
      try {
        await pendingPromise;
        offset += batch.length;
        chunkIndex++;
        batch = [];

        while (stmt.step()) {
          batch.push(stmt.get());
          if (batch.length >= chunkSize) {
            await onChunk({ columns, rows: batch, offset, chunkIndex });
            offset += batch.length;
            chunkIndex++;
            batch = [];
          }
        }

        if (batch.length > 0 || chunkIndex === 0) {
          await onChunk({ columns, rows: batch, offset, chunkIndex });
        }
      } finally {
        stmt.free();
      }
    };

    try {
      if (params.length > 0) stmt.bind(params);
      columns = stmt.getColumnNames();
      if (columns.length === 0) {
        columns = getTableInfo(tableName).map(c => c.name);
      }

      while (stmt.step()) {
        batch.push(stmt.get());
        if (batch.length >= chunkSize) {
          const res = onChunk({ columns, rows: batch, offset, chunkIndex });
          if (res && typeof res.then === 'function') {
            return resumeAsync(res);
          }
          offset += batch.length;
          chunkIndex++;
          batch = [];
        }
      }

      if (batch.length > 0 || chunkIndex === 0) {
        const res = onChunk({ columns, rows: batch, offset, chunkIndex });
        if (res && typeof res.then === 'function') {
          return res.finally(() => { stmt.free(); });
        }
      }
      stmt.free();
      return Promise.resolve();
    } catch (e) {
      stmt.free();
      return Promise.reject(e);
    }
  }

  // --- WASM Heap-Safe SQL Execution Helpers ---

  /**
   * Execute SQL using iterateStatements (allocates SQL buffer on WASM heap, never WASM stack).
   */
  function execHeapStatement(dbInstance, sql) {
    const it = dbInstance.iterateStatements(sql);
    try {
      while (true) {
        const res = it.next();
        if (res.done) break;
        const stmt = res.value;
        while (stmt.step()) {}
      }
    } finally {
      try {
        while (!it.next().done) {}
      } catch (_) {}
    }
  }

  /**
   * Execute SQL and collect result sets in db.exec() format via heap-allocated iterateStatements.
   */
  function execHeapQuery(dbInstance, sql) {
    const results = [];
    const it = dbInstance.iterateStatements(sql);
    try {
      while (true) {
        const res = it.next();
        if (res.done) break;
        const stmt = res.value;
        let entry = null;
        while (stmt.step()) {
          if (entry === null) {
            entry = { columns: stmt.getColumnNames(), values: [] };
            results.push(entry);
          }
          entry.values.push(stmt.get());
        }
      }
    } finally {
      try {
        while (!it.next().done) {}
      } catch (_) {}
    }
    return results;
  }

  // --- Streaming SQL Script Parser & Batched Runner ---

  /**
   * Stream-parse and execute a .sql file (Blob or Uint8Array) without loading the whole text into memory.
   */
  async function executeSqlStream(source, totalSize, onProgress) {
    if (!db) throw new Error('Database not initialized');

    const isBlob = typeof Blob !== 'undefined' && source instanceof Blob;
    const decoder = new TextDecoder('utf-8', { fatal: false });

    let successCount = 0;
    let lastErr = null;
    let inTx = false;
    let txStmtCount = 0;

    function beginTx() {
      if (inTx) return;
      try {
        db.run('BEGIN');
        inTx = true;
        txStmtCount = 0;
      } catch (_) {}
    }

    function commitTx() {
      if (!inTx) return;
      try {
        db.run('COMMIT');
      } catch (_) {
        try { db.run('ROLLBACK'); } catch (_) {}
      }
      inTx = false;
      txStmtCount = 0;
    }

    function handleStatement(rawStmt) {
      const normalized = processParsedStatement(rawStmt);
      if (!normalized) return;

      if (normalized.type === 'indexes') {
        // Run DDL outside or inside tx cleanly
        for (const idxSql of normalized.statements) {
          try {
            beginTx();
            execHeapStatement(db, idxSql);
            successCount++;
            txStmtCount++;
          } catch (_) {}
        }
      } else {
        try {
          beginTx();
          execHeapStatement(db, normalized.sql);
          successCount++;
          txStmtCount++;
        } catch (stmtErr) {
          lastErr = stmtErr;
        }
      }

      if (inTx && txStmtCount >= SQL_TX_BATCH_SIZE) {
        commitTx();
      }
    }

    const parser = createSqlStreamParser(handleStatement);

    let offset = 0;
    let firstChunk = true;
    while (offset < totalSize) {
      const end = Math.min(offset + SQL_CHUNK_BYTES, totalSize);
      const chunkBytes = isBlob
        ? new Uint8Array(await source.slice(offset, end).arrayBuffer())
        : source.subarray(offset, end);

      let textChunk = decoder.decode(chunkBytes, { stream: end < totalSize });
      if (firstChunk) {
        firstChunk = false;
        if (textChunk.charCodeAt(0) === 0xFEFF) {
          textChunk = textChunk.slice(1);
        }
      }

      if (textChunk.length > 0) {
        parser.feed(textChunk);
      }

      offset = end;
      if (onProgress) {
        const pct = totalSize > 0 ? Math.min(98, (offset / totalSize) * 95 + 3) : 95;
        emitProgress(
          onProgress,
          'parsing',
          pct,
          offset,
          totalSize,
          `Executing SQL (${Math.round((offset / totalSize) * 100)}%)...`
        );
      }
      if (offset < totalSize) {
        await yieldToMain();
      }
    }

    const tail = decoder.decode();
    if (tail.length > 0) {
      parser.feed(tail);
    }
    parser.finish();
    commitTx();

    const tables = getTables();
    if (tables.length === 0 && successCount === 0) {
      throw new Error(`Could not parse SQL statements: ${lastErr ? lastErr.message : 'No valid statements executed'}`);
    }

    return { successCount };
  }

  /**
   * Single-pass quote-, identifier-, and comment-aware streaming SQL statement splitter.
   * Never concatenates char-by-char and preserves strings containing comment tokens.
   */
  function createSqlStreamParser(onStatement, options = {}) {
    const backslashEscapes = options.backslashEscapes !== false;
    let state = 'NORMAL';
    let inCondComment = false;
    let skippingCondDigits = false;
    let escaped = false;
    let pendingDash = false;
    let pendingSlash = false;
    let pendingSlashStar = false;
    let pendingStar = false;

    let stmtParts = [];
    let isTrigger = false;
    let seenCreate = false;
    let seenObjectType = false;
    let blockDepth = 0;
    let wordBuf = '';

    function flushWord() {
      if (!wordBuf) return;
      const upper = wordBuf.toUpperCase();
      wordBuf = '';

      if (!seenCreate && !seenObjectType && upper === 'CREATE') {
        seenCreate = true;
      } else if (seenCreate && !seenObjectType) {
        if (upper === 'TRIGGER') {
          seenObjectType = true;
          isTrigger = true;
        } else if (upper === 'TABLE' || upper === 'VIEW' || upper === 'INDEX' || upper === 'VIRTUAL') {
          seenObjectType = true;
        }
      } else if (isTrigger) {
        if (upper === 'BEGIN' || upper === 'CASE') {
          blockDepth++;
        } else if (upper === 'END' && blockDepth > 0) {
          blockDepth--;
        }
      }
    }

    function emitCurrentStatement() {
      flushWord();
      if (stmtParts.length === 0) return;
      const sql = stmtParts.join('').trim();
      stmtParts = [];
      isTrigger = false;
      seenCreate = false;
      seenObjectType = false;
      blockDepth = 0;
      if (sql) {
        onStatement(sql);
      }
    }

    function isWordChar(code) {
      return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) ||
             (code >= 48 && code <= 57) || code === 95;
    }

    function feed(chunk) {
      const len = chunk.length;
      let sliceStart = 0;

      const pushSlice = (endIdx) => {
        if (endIdx > sliceStart) {
          stmtParts.push(chunk.slice(sliceStart, endIdx));
        }
      };

      for (let i = 0; i < len; i++) {
        const ch = chunk[i];
        const code = chunk.charCodeAt(i);

        if (state === 'LINE_COMMENT') {
          if (ch === '\n' || ch === '\r') {
            state = 'NORMAL';
            stmtParts.push(' ');
            sliceStart = i + 1;
          }
          continue;
        }

        if (state === 'BLOCK_COMMENT') {
          if (pendingStar) {
            pendingStar = false;
            if (ch === '/') {
              state = 'NORMAL';
              stmtParts.push(' ');
              sliceStart = i + 1;
              continue;
            }
          }
          if (ch === '*') {
            pendingStar = true;
          }
          continue;
        }

        if (state === 'SINGLE_QUOTE') {
          if (backslashEscapes && escaped) {
            escaped = false;
          } else if (backslashEscapes && ch === '\\') {
            escaped = true;
          } else if (ch === "'") {
            state = 'NORMAL';
          }
          continue;
        }

        if (state === 'DOUBLE_QUOTE') {
          if (backslashEscapes && escaped) {
            escaped = false;
          } else if (backslashEscapes && ch === '\\') {
            escaped = true;
          } else if (ch === '"') {
            state = 'NORMAL';
          }
          continue;
        }

        if (state === 'BACKTICK') {
          if (ch === '`') {
            state = 'NORMAL';
          }
          continue;
        }

        if (state === 'BRACKET') {
          if (ch === ']') {
            state = 'NORMAL';
          }
          continue;
        }

        // NORMAL state (including inside unwrapped /*!40101 ... */ conditional comments)
        if (skippingCondDigits) {
          if (code >= 48 && code <= 57) {
            sliceStart = i + 1;
            continue;
          }
          skippingCondDigits = false;
        }

        if (pendingSlashStar) {
          pendingSlashStar = false;
          if (ch === '!') {
            inCondComment = true;
            skippingCondDigits = true;
            stmtParts.push(' ');
            sliceStart = i + 1;
            continue;
          }
          state = 'BLOCK_COMMENT';
          pendingStar = (ch === '*');
          continue;
        }

        if (pendingSlash) {
          pendingSlash = false;
          if (ch === '*') {
            flushWord();
            pendingSlashStar = true;
            sliceStart = i + 1;
            continue;
          }
          stmtParts.push('/');
        }

        if (pendingDash) {
          pendingDash = false;
          if (ch === '-') {
            flushWord();
            state = 'LINE_COMMENT';
            sliceStart = i + 1;
            continue;
          }
          stmtParts.push('-');
        }

        if (inCondComment) {
          if (pendingStar) {
            pendingStar = false;
            if (ch === '/') {
              flushWord();
              inCondComment = false;
              stmtParts.push(' ');
              sliceStart = i + 1;
              continue;
            }
            stmtParts.push('*');
          }
          if (ch === '*') {
            pushSlice(i);
            pendingStar = true;
            sliceStart = i + 1;
            continue;
          }
        }

        if (ch === "'") {
          flushWord();
          state = 'SINGLE_QUOTE';
          escaped = false;
          continue;
        }
        if (ch === '"') {
          flushWord();
          state = 'DOUBLE_QUOTE';
          escaped = false;
          continue;
        }
        if (ch === '`') {
          flushWord();
          state = 'BACKTICK';
          continue;
        }
        if (ch === '[') {
          flushWord();
          state = 'BRACKET';
          continue;
        }
        if (ch === '#') {
          flushWord();
          pushSlice(i);
          state = 'LINE_COMMENT';
          sliceStart = i + 1;
          continue;
        }
        if (ch === '-') {
          pushSlice(i);
          pendingDash = true;
          sliceStart = i + 1;
          continue;
        }
        if (ch === '/') {
          pushSlice(i);
          pendingSlash = true;
          sliceStart = i + 1;
          continue;
        }

        if (ch === ';' && (!isTrigger || blockDepth === 0)) {
          pushSlice(i);
          emitCurrentStatement();
          sliceStart = i + 1;
          continue;
        }

        if (isWordChar(code)) {
          wordBuf += ch;
        } else {
          flushWord();
        }
      }

      if (state === 'NORMAL' || state === 'SINGLE_QUOTE' || state === 'DOUBLE_QUOTE' ||
          state === 'BACKTICK' || state === 'BRACKET') {
        pushSlice(len);
      }
    }

    function finish() {
      if (pendingDash) {
        stmtParts.push('-');
        pendingDash = false;
      }
      if (pendingSlash) {
        stmtParts.push('/');
        pendingSlash = false;
      }
      if (pendingSlashStar) {
        stmtParts.push('/*');
        pendingSlashStar = false;
      }
      if (pendingStar && inCondComment) {
        stmtParts.push('*');
        pendingStar = false;
      }
      emitCurrentStatement();
    }

    return { feed, finish };
  }

  /**
   * Filter, translate MySQL/PostgreSQL dump syntax, and normalize a single SQL statement for SQLite.
   */
  function processParsedStatement(rawStmt) {
    let stmt = rawStmt.trim();
    if (!stmt) return null;

    // Skip directives unsupported or managed by transaction batching
    if (/^(SET|LOCK|UNLOCK|USE|DELIMITER|CREATE\s+DATABASE|DROP\s+DATABASE|ALTER\s+DATABASE|COMMIT|ROLLBACK|START\s+TRANSACTION|BEGIN\s+TRANSACTION|BEGIN\b|CHARACTER\s+SET|NAMES)\b/i.test(stmt)) {
      return null;
    }

    // Handle ALTER TABLE statements
    if (/^ALTER\s+TABLE\b/i.test(stmt)) {
      if (/^ALTER\s+TABLE\s+\S+\s+(?:DISABLE|ENABLE)\s+KEYS\b/i.test(stmt) ||
          /^ALTER\s+TABLE\s+\S+\s+(?:MODIFY|CHANGE|ADD\s+CONSTRAINT|DROP\s+FOREIGN\s+KEY)\b/i.test(stmt)) {
        return null;
      }
      const idxStatements = convertAlterTableKeys(stmt);
      if (idxStatements.length > 0) {
        return { type: 'indexes', statements: idxStatements };
      }
      if (/\bADD\s+PRIMARY\s+KEY\b/i.test(stmt)) {
        return null;
      }
    }

    if (/^CREATE\s+(?:TEMPORARY\s+)?TABLE\b/i.test(stmt)) {
      stmt = cleanCreateTable(stmt);
    } else if (/^INSERT\s+IGNORE\s+INTO\b/i.test(stmt)) {
      stmt = stmt.replace(/^INSERT\s+IGNORE\s+INTO\b/i, 'INSERT OR IGNORE INTO');
    }

    stmt = normalizeSqlStringEscapes(stmt);
    return { type: 'sql', sql: stmt };
  }

  /**
   * Convert MySQL `ALTER TABLE tbl ADD [UNIQUE] KEY idx (col1(191), col2)` to SQLite CREATE INDEX statements.
   */
  function convertAlterTableKeys(stmt) {
    const tblMatch = stmt.match(/^ALTER\s+TABLE\s+(`[^`]+`|"[^"]+"|\[[^\]]+\]|[^\s(]+)\s+ADD\s+([\s\S]*)$/i);
    if (!tblMatch) return [];

    const tblName = unquoteIdentifier(tblMatch[1]);
    const addPart = tblMatch[2];
    const statements = [];

    // Scan ADD clauses for KEY / UNIQUE KEY / INDEX / UNIQUE INDEX
    const keyRegex = /(UNIQUE\s+)?(?:KEY|INDEX)\s+(?:(`[^`]+`|"[^"]+"|[A-Za-z0-9_]+)\s*)?\(/gi;
    let match;
    while ((match = keyRegex.exec(addPart)) !== null) {
      const isUnique = Boolean(match[1]);
      const rawIdxName = match[2] || `idx_${tblName}_${statements.length + 1}`;
      const idxName = unquoteIdentifier(rawIdxName);
      const openParenIdx = keyRegex.lastIndex - 1;
      const closeParenIdx = findMatchingParen(addPart, openParenIdx);
      if (closeParenIdx < 0) break;

      const colsRaw = addPart.slice(openParenIdx + 1, closeParenIdx);
      const colList = splitTopLevelComma(colsRaw)
        .map(colSpec => {
          const cleanedSpec = colSpec.trim().replace(/\(\s*\d+\s*\)/g, '').trim();
          const dirMatch = cleanedSpec.match(/^([\s\S]+?)\s+(ASC|DESC)$/i);
          if (dirMatch) {
            return `${escapeIdentifier(unquoteIdentifier(dirMatch[1]))} ${dirMatch[2].toUpperCase()}`;
          }
          return escapeIdentifier(unquoteIdentifier(cleanedSpec));
        })
        .filter(Boolean);

      if (colList.length > 0) {
        statements.push(
          `CREATE ${isUnique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${escapeIdentifier(idxName)} ON ${escapeIdentifier(tblName)} (${colList.join(', ')});`
        );
      }
      keyRegex.lastIndex = closeParenIdx + 1;
    }

    return statements;
  }

  /**
   * Convert MySQL backslash escapes inside single-quoted string literals safely in a single pass.
   * Handles \' -> '', \\ -> \, \" -> ", \n, \r, \t, \0 without corrupting 'foo\\' or double-quoted identifiers.
   */
  function normalizeSqlStringEscapes(sql) {
    if (sql.indexOf('\\') === -1) return sql;

    const out = [];
    let sliceStart = 0;
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;

    for (let i = 0; i < sql.length; i++) {
      const ch = sql[i];

      if (inBacktick) {
        if (ch === '`') inBacktick = false;
        continue;
      }

      if (inDouble) {
        if (ch === '\\' && i + 1 < sql.length) {
          out.push(sql.slice(sliceStart, i));
          const next = sql[i + 1];
          if (next === '"') out.push('""');
          else out.push(next);
          i++;
          sliceStart = i + 1;
          continue;
        }
        if (ch === '"') inDouble = false;
        continue;
      }

      if (inSingle) {
        if (ch === '\\' && i + 1 < sql.length) {
          out.push(sql.slice(sliceStart, i));
          const next = sql[i + 1];
          if (next === "'") out.push("''");
          else if (next === '"') out.push('"');
          else if (next === '\\') out.push('\\');
          else if (next === 'n') out.push('\n');
          else if (next === 'r') out.push('\r');
          else if (next === 't') out.push('\t');
          else if (next === 'b') out.push('\b');
          else if (next === 'Z') out.push('\x1a');
          else if (next === '0') { /* strip NUL inside SQL text literals */ }
          else out.push(next);
          i++;
          sliceStart = i + 1;
          continue;
        }
        if (ch === "'") {
          if (i + 1 < sql.length && sql[i + 1] === "'") {
            i++; // skip SQL-escaped ''
          } else {
            inSingle = false;
          }
        }
        continue;
      }

      if (ch === "'") inSingle = true;
      else if (ch === '"') inDouble = true;
      else if (ch === '`') inBacktick = true;
    }

    if (sliceStart === 0) return sql;
    out.push(sql.slice(sliceStart));
    return out.join('');
  }

  /**
   * Clean MySQL and non-standard options from CREATE TABLE statements using balanced-paren parsing.
   */
  function cleanCreateTable(sql) {
    const openIdx = findFirstTopLevelChar(sql, '(');
    if (openIdx < 0) return sql;

    const closeIdx = findMatchingParen(sql, openIdx);
    if (closeIdx < 0) return sql;

    const prefix = sql.slice(0, openIdx).replace(/\bTEMPORARY\s+TABLE\b/i, 'TABLE');
    const body = sql.slice(openIdx + 1, closeIdx);
    const items = splitTopLevelComma(body);
    const cleanedItems = [];

    for (const rawItem of items) {
      const item = rawItem.trim();
      if (!item) continue;

      // Drop MySQL non-unique inline KEY/INDEX definitions
      if (/^(?:FULLTEXT\s+|SPATIAL\s+)?(?:KEY|INDEX)\b/i.test(item)) {
        continue;
      }

      // Convert UNIQUE KEY/INDEX name (cols) -> UNIQUE (cols)
      if (/^UNIQUE\s+(?:KEY|INDEX)\b/i.test(item)) {
        const keyOpen = findFirstTopLevelChar(item, '(');
        const keyClose = keyOpen >= 0 ? findMatchingParen(item, keyOpen) : -1;
        if (keyOpen >= 0 && keyClose > keyOpen) {
          const cols = stripIndexPrefixLengths(item.slice(keyOpen + 1, keyClose));
          cleanedItems.push(`UNIQUE (${cols})`);
        }
        continue;
      }

      // Preserve table-level constraints (PRIMARY KEY, UNIQUE, FOREIGN KEY, CHECK, CONSTRAINT)
      if (/^(?:PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK|CONSTRAINT)\b/i.test(item)) {
        if (/^CONSTRAINT\b[\s\S]*\bCHECK\s*\(\s*json_valid\b/i.test(item) ||
            /^CHECK\s*\(\s*json_valid\b/i.test(item)) {
          continue;
        }
        let cleanedConstraint = item
          .replace(/\bUSING\s+(?:BTREE|HASH)\b/gi, '')
          .replace(/\(\s*\d+\s*\)/g, (m, offset, str) => {
            // Only strip numeric prefix lengths inside key column lists, not CHECK(...)
            const before = str.slice(0, offset);
            return /\bCHECK\b/i.test(before) ? m : '';
          });
        cleanedItems.push(cleanedConstraint.trim());
        continue;
      }

      // Column definition
      const cleanedCol = cleanColumnDefinition(item);
      if (cleanedCol) cleanedItems.push(cleanedCol);
    }

    return `${prefix.trim()} (\n  ${cleanedItems.join(',\n  ')}\n)`;
  }

  function cleanColumnDefinition(colDef) {
    // Extract first identifier (column name) so we never rewrite a column named "date" or "json"
    const colMatch = colDef.match(/^(`(?:[^`]|``)+`|"(?:[^"]|"")+"|\[[^\]]+\]|[A-Za-z_][A-Za-z0-9_$]*)\s+([\s\S]+)$/);
    if (!colMatch) return colDef;

    const colName = colMatch[1];
    let rest = colMatch[2];

    // Strip COMMENT '...' outside quotes safely
    rest = stripSqlClauseWithQuotedArg(rest, 'COMMENT');

    // Replace ENUM(...) / SET(...) outside quotes
    rest = replaceFuncTypeWithText(rest, 'ENUM');
    rest = replaceFuncTypeWithText(rest, 'SET');

    // Strip CHECK (json_valid(...))
    rest = rest.replace(/\bCHECK\s*\(\s*json_valid\s*\([^)]*\)\s*\)/gi, '');

    // Strip MySQL column options outside single-quoted literals
    rest = transformOutsideSingleQuotes(rest, seg => {
      let s = seg;
      s = s.replace(/\bCHARACTER\s+SET\s+[A-Za-z0-9_]+\b/gi, '');
      s = s.replace(/\bCOLLATE\s+[A-Za-z0-9_]+\b/gi, '');
      s = s.replace(/\bDEFAULT\s+current_timestamp\s*\(\s*\)/gi, 'DEFAULT CURRENT_TIMESTAMP');
      s = s.replace(/\bDEFAULT\s+current_date\s*\(\s*\)/gi, 'DEFAULT CURRENT_DATE');
      s = s.replace(/\bDEFAULT\s+current_time\s*\(\s*\)/gi, 'DEFAULT CURRENT_TIME');
      s = s.replace(/\bON\s+UPDATE\s+current_timestamp(?:\s*\(\s*\))?/gi, '');
      s = s.replace(/\bAUTO_INCREMENT\b/gi, '');
      s = s.replace(/\b(?:UNSIGNED|ZEROFILL)\b/gi, '');
      s = s.replace(/\b(?:tinyint|smallint|mediumint|int|bigint)(?:\s*\(\s*\d+\s*\))?\b/gi, 'INTEGER');
      s = s.replace(/\b(?:varchar|nvarchar|char|nchar|tinytext|mediumtext|longtext)(?:\s*\(\s*\d+\s*\))?\b/gi, 'TEXT');
      s = s.replace(/\b(?:datetime|timestamp|date|time|year)(?:\s*\(\s*\d+\s*\))?\b/gi, 'TEXT');
      s = s.replace(/\b(?:float|double|decimal|numeric)(?:\s*\(\s*\d+(?:\s*,\s*\d+)?\s*\))?\b/gi, 'REAL');
      s = s.replace(/\bjson\b/gi, 'TEXT');
      s = s.replace(/\b(?:tinyblob|mediumblob|longblob|blob|varbinary|binary)(?:\s*\(\s*\d+\s*\))?\b/gi, 'BLOB');
      s = s.replace(/\b(?:bool|boolean|bit)(?:\s*\(\s*\d+\s*\))?\b/gi, 'INTEGER');
      return s;
    });

    return `${colName} ${rest.replace(/\s+/g, ' ').trim()}`;
  }

  function transformOutsideSingleQuotes(sql, fn) {
    let out = '';
    let sliceStart = 0;
    let inSingle = false;

    for (let i = 0; i < sql.length; i++) {
      const ch = sql[i];
      if (inSingle) {
        if (ch === '\\' && i + 1 < sql.length) {
          i++;
          continue;
        }
        if (ch === "'") {
          if (i + 1 < sql.length && sql[i + 1] === "'") {
            i++;
          } else {
            out += sql.slice(sliceStart, i + 1);
            sliceStart = i + 1;
            inSingle = false;
          }
        }
      } else if (ch === "'") {
        if (i > sliceStart) {
          out += fn(sql.slice(sliceStart, i));
        }
        sliceStart = i;
        inSingle = true;
      }
    }

    if (sliceStart < sql.length) {
      out += inSingle ? sql.slice(sliceStart) : fn(sql.slice(sliceStart));
    }
    return out;
  }

  function stripSqlClauseWithQuotedArg(sql, keyword) {
    const regex = new RegExp(`\\b${keyword}\\s+'`, 'gi');
    let result = '';
    let lastIdx = 0;
    let match;

    while ((match = regex.exec(sql)) !== null) {
      // Check if match.index is inside single quotes
      if (isInsideSingleQuotes(sql, match.index)) continue;
      result += sql.slice(lastIdx, match.index);
      let i = regex.lastIndex;
      while (i < sql.length) {
        if (sql[i] === '\\' && i + 1 < sql.length) {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          if (i + 1 < sql.length && sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      lastIdx = i;
      regex.lastIndex = i;
    }

    result += sql.slice(lastIdx);
    return result;
  }

  function replaceFuncTypeWithText(sql, typeName) {
    const regex = new RegExp(`\\b${typeName}\\s*\\(`, 'gi');
    let result = '';
    let lastIdx = 0;
    let match;

    while ((match = regex.exec(sql)) !== null) {
      if (isInsideSingleQuotes(sql, match.index)) continue;
      const openIdx = regex.lastIndex - 1;
      const closeIdx = findMatchingParen(sql, openIdx);
      if (closeIdx < 0) break;
      result += sql.slice(lastIdx, match.index) + 'TEXT';
      lastIdx = closeIdx + 1;
      regex.lastIndex = lastIdx;
    }

    result += sql.slice(lastIdx);
    return result;
  }

  function isInsideSingleQuotes(str, targetIdx) {
    let inSingle = false;
    for (let i = 0; i < targetIdx; i++) {
      const ch = str[i];
      if (inSingle) {
        if (ch === '\\' && i + 1 < targetIdx) {
          i++;
          continue;
        }
        if (ch === "'") {
          if (i + 1 < targetIdx && str[i + 1] === "'") {
            i++;
          } else {
            inSingle = false;
          }
        }
      } else if (ch === "'") {
        inSingle = true;
      }
    }
    return inSingle;
  }

  function findFirstTopLevelChar(str, targetChar) {
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inSingle) {
        if (ch === '\\') { i++; continue; }
        if (ch === "'") {
          if (str[i + 1] === "'") i++;
          else inSingle = false;
        }
      } else if (inDouble) {
        if (ch === '\\') { i++; continue; }
        if (ch === '"') inDouble = false;
      } else if (inBacktick) {
        if (ch === '`') inBacktick = false;
      } else {
        if (ch === "'") inSingle = true;
        else if (ch === '"') inDouble = true;
        else if (ch === '`') inBacktick = true;
        else if (ch === targetChar) return i;
      }
    }
    return -1;
  }

  function findMatchingParen(str, openIdx, backslashEscapes = true) {
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;

    for (let i = openIdx; i < str.length; i++) {
      const ch = str[i];
      if (inSingle) {
        if (backslashEscapes && ch === '\\') { i++; continue; }
        if (ch === "'") {
          if (str[i + 1] === "'") i++;
          else inSingle = false;
        }
      } else if (inDouble) {
        if (backslashEscapes && ch === '\\') { i++; continue; }
        if (ch === '"') inDouble = false;
      } else if (inBacktick) {
        if (ch === '`') inBacktick = false;
      } else {
        if (ch === "'") inSingle = true;
        else if (ch === '"') inDouble = true;
        else if (ch === '`') inBacktick = true;
        else if (ch === '(') depth++;
        else if (ch === ')') {
          depth--;
          if (depth === 0) return i;
        }
      }
    }
    return -1;
  }

  function splitTopLevelComma(str) {
    const parts = [];
    let start = 0;
    let depth = 0;
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inSingle) {
        if (ch === '\\') { i++; continue; }
        if (ch === "'") {
          if (str[i + 1] === "'") i++;
          else inSingle = false;
        }
      } else if (inDouble) {
        if (ch === '\\') { i++; continue; }
        if (ch === '"') inDouble = false;
      } else if (inBacktick) {
        if (ch === '`') inBacktick = false;
      } else {
        if (ch === "'") inSingle = true;
        else if (ch === '"') inDouble = true;
        else if (ch === '`') inBacktick = true;
        else if (ch === '(') depth++;
        else if (ch === ')' && depth > 0) depth--;
        else if (ch === ',' && depth === 0) {
          parts.push(str.slice(start, i));
          start = i + 1;
        }
      }
    }
    parts.push(str.slice(start));
    return parts;
  }

  function stripIndexPrefixLengths(colsStr) {
    return splitTopLevelComma(colsStr)
      .map(c => c.trim().replace(/\(\s*\d+\s*\)/g, '').trim())
      .filter(Boolean)
      .join(', ');
  }

  function unquoteIdentifier(raw) {
    const trimmed = String(raw || '').trim();
    if (trimmed.length >= 2) {
      const first = trimmed[0];
      const last = trimmed[trimmed.length - 1];
      if (first === '`' && last === '`') {
        return trimmed.slice(1, -1).replace(/``/g, '`');
      }
      if (first === '"' && last === '"') {
        return trimmed.slice(1, -1).replace(/""/g, '"');
      }
      if (first === '[' && last === ']') {
        return trimmed.slice(1, -1);
      }
    }
    return trimmed;
  }

  // --- SQL Classification & Escaping Helpers ---

  /**
   * Escape a SQL identifier (table/column name) with double quotes.
   */
  function escapeIdentifier(name) {
    if (typeof name !== 'string' || name.length === 0) {
      throw new Error('Invalid SQL identifier.');
    }
    const clean = name.replace(/\0/g, '');
    if (clean.length === 0) {
      throw new Error('Invalid SQL identifier.');
    }
    return `"${clean.replace(/"/g, '""')}"`;
  }

  /**
   * Escape LIKE pattern special characters.
   */
  function escapeLike(str) {
    return String(str).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
  }

  /**
   * Analyze all statements in a SQL string (handling multi-statement inputs and WITH CTEs).
   * @returns {string[]} primary verb keyword per statement
   */
  function extractStatementVerbs(sql) {
    if (typeof sql !== 'string' || !sql.trim()) return [];
    const verbs = [];

    const parser = createSqlStreamParser(stmt => {
      const verb = getStatementPrimaryVerb(stmt, false);
      if (verb) verbs.push(verb);
    }, { backslashEscapes: false });
    parser.feed(sql);
    parser.finish();
    return verbs;
  }

  /**
   * Determine the primary verb of a single statement, unwrapping WITH (...) CTE prefixes.
   */
  function getStatementPrimaryVerb(stmt, backslashEscapes = true) {
    const tokens = [];
    let i = 0;
    const len = stmt.length;

    while (i < len) {
      const ch = stmt[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        const quote = ch;
        i++;
        while (i < len) {
          if (backslashEscapes && stmt[i] === '\\' && quote !== '`' && i + 1 < len) {
            i += 2;
            continue;
          }
          if (stmt[i] === quote) {
            if (stmt[i + 1] === quote) {
              i += 2;
              continue;
            }
            i++;
            break;
          }
          i++;
        }
        tokens.push('__LITERAL__');
        continue;
      }
      if (ch === '(') {
        const close = findMatchingParen(stmt, i, backslashEscapes);
        i = close >= 0 ? close + 1 : len;
        tokens.push('__PARENS__');
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let end = i + 1;
        while (end < len && /[A-Za-z0-9_]/.test(stmt[end])) end++;
        tokens.push(stmt.slice(i, end).toUpperCase());
        i = end;
        continue;
      }
      tokens.push(ch);
      i++;
    }

    if (tokens.length === 0) return '';

    // Handle WITH [RECURSIVE] cte AS (...), cte2 AS (...) <VERB>
    if (tokens[0] === 'WITH') {
      for (let t = 1; t < tokens.length; t++) {
        const tok = tokens[t];
        if (tok === 'SELECT' || tok === 'INSERT' || tok === 'UPDATE' ||
            tok === 'DELETE' || tok === 'REPLACE') {
          return tok;
        }
      }
      return 'WITH';
    }

    return tokens[0];
  }

  /**
   * Classify whether any statement in a SQL string is a write operation.
   */
  function isWriteOperation(sql) {
    const verbs = extractStatementVerbs(sql);
    return verbs.some(v => WRITE_KEYWORDS.has(v));
  }

  /**
   * Classify SQL across all statements for destructive/write operation warning.
   * Returns { destructive: boolean, type: string, isWrite?: boolean }
   */
  function classifySQL(sql) {
    const verbs = extractStatementVerbs(sql);
    if (verbs.length === 0) return { destructive: false, type: 'unknown' };

    for (const verb of verbs) {
      if (DESTRUCTIVE_KEYWORDS.has(verb)) {
        return { destructive: true, type: verb };
      }
    }

    for (const verb of verbs) {
      if (WRITE_KEYWORDS.has(verb)) {
        return { destructive: false, type: verb, isWrite: true };
      }
    }

    return { destructive: false, type: verbs[0] };
  }

  return {
    open, close, isLoaded, isModified, markModified, getInfo,
    loadSampleDatabase,
    getTables, getViews, getIndexes,
    getTableInfo, getRowCount, getTableSQL, getFullSchema,
    queryTable, executeSQL,
    insertRecord, updateRecord, deleteRecord,
    exportDatabase, resetToOriginal,
    getAllTableData, streamTableData,
    classifySQL, escapeIdentifier,
    get db() { return db; }
  };
})();

// SQL.js loader reference (set by the global initSqlJs)
let initSqlJs_loader = null;
