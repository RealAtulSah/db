/**
 * export-manager.js - CSV, JSON, and Excel export functionality
 */
const ExportManager = (() => {
  const MAX_EXCEL_ROWS = 1048575; // 1,048,576 total rows including header
  const MAX_EXCEL_CELL_CHARS = 32767;
  const EXCEL_STYLE_ROW_LIMIT = 5000;
  const CSV_CHUNK_SIZE = 2000;
  const JSON_CHUNK_SIZE = 1000;
  const FORMULA_START_RE = /^[=+\-@\t\r\n]/;
  const FORMULA_AFTER_WS_RE = /^[\s\u0000-\u001F\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]+[=+\-@\t\r\n]/;

  /**
   * Neutralize spreadsheet formula injection (CWE-1236) on string values.
   */
  function neutralizeFormula(str) {
    if (FORMULA_START_RE.test(str) || FORMULA_AFTER_WS_RE.test(str)) {
      return "'" + str;
    }
    return str;
  }

  /**
   * Sanitize a download filename to prevent path traversal and invalid OS characters.
   */
  function sanitizeFilename(filename, defaultBase = 'export') {
    const raw = String(filename || '').trim();
    const cleaned = raw
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
      .replace(/^\.+/, '')
      .trim();
    return cleaned || defaultBase;
  }

  /**
   * Export data to CSV using chunked Blob parts to avoid single-string memory spikes.
   * @param {{ columns: string[], rows: any[][] }} data
   * @param {string} filename
   * @param {{ bom?: boolean }} options
   */
  function exportCSV(data, filename, options = {}) {
    const columns = Array.isArray(data && data.columns) ? data.columns : [];
    const rows = Array.isArray(data && data.rows) ? data.rows : [];
    const parts = [];

    if (options.bom !== false) {
      parts.push('\uFEFF');
    }

    // Header (also formula-sanitized)
    parts.push(columns.map(c => csvQuote(neutralizeFormula(String(c ?? '')))).join(',') + '\r\n');

    // Data rows in chunks to keep peak string allocations low
    for (let start = 0; start < rows.length; start += CSV_CHUNK_SIZE) {
      const end = Math.min(start + CSV_CHUNK_SIZE, rows.length);
      const chunkLines = new Array(end - start);

      for (let r = start; r < end; r++) {
        const row = rows[r];
        const cellCount = columns.length || row.length;
        const cells = new Array(cellCount);
        for (let c = 0; c < cellCount; c++) {
          const val = row[c];
          if (val === null || val === undefined) {
            cells[c] = '';
          } else if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
            cells[c] = '[BLOB]';
          } else if (typeof val === 'number') {
            cells[c] = Number.isFinite(val) ? String(val) : '';
          } else {
            cells[c] = csvQuote(neutralizeFormula(String(val)));
          }
        }
        chunkLines[r - start] = cells.join(',');
      }

      parts.push(chunkLines.join('\r\n') + '\r\n');
    }

    const blob = new Blob(parts, { type: 'text/csv;charset=utf-8' });
    const safeName = sanitizeFilename(filename, 'export');
    downloadBlob(blob, safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`);
  }

  /**
   * Properly quote a CSV field.
   */
  function csvQuote(val) {
    const str = String(val);
    // Must quote if contains comma, double-quote, newline, or leading/trailing whitespace
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')
        || str !== str.trim()) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  /**
   * Export data to JSON using chunked serialization to avoid OOM on large datasets.
   * @param {{ columns: string[], rows: any[][] }} data
   * @param {string} filename
   * @param {{ pretty?: boolean }} options
   */
  function exportJSON(data, filename, options = {}) {
    const columns = Array.isArray(data && data.columns) ? data.columns : [];
    const rows = Array.isArray(data && data.rows) ? data.rows : [];
    const pretty = options.pretty !== false;
    const parts = [];

    if (rows.length === 0) {
      parts.push('[]');
    } else {
      parts.push(pretty ? '[\n' : '[');

      for (let start = 0; start < rows.length; start += JSON_CHUNK_SIZE) {
        const end = Math.min(start + JSON_CHUNK_SIZE, rows.length);
        const chunkStrings = new Array(end - start);

        for (let r = start; r < end; r++) {
          const row = rows[r];
          // Use null-prototype object to prevent prototype pollution from column names like __proto__
          const obj = Object.create(null);
          for (let i = 0; i < columns.length; i++) {
            const col = columns[i];
            let val = row[i];
            if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
              val = { _type: 'BLOB', _encoding: 'base64', _value: uint8ToBase64(val) };
            } else if (typeof val === 'number' && !Number.isSafeInteger(val) && Number.isInteger(val)) {
              val = String(val);
            }
            Object.defineProperty(obj, col, {
              value: val === undefined ? null : val,
              enumerable: true,
              configurable: true,
              writable: true
            });
          }

          if (pretty) {
            const itemJson = JSON.stringify(obj, null, 2);
            chunkStrings[r - start] = '  ' + itemJson.replace(/\n/g, '\n  ');
          } else {
            chunkStrings[r - start] = JSON.stringify(obj);
          }
        }

        const prefix = start > 0 ? (pretty ? ',\n' : ',') : '';
        parts.push(prefix + chunkStrings.join(pretty ? ',\n' : ','));
      }

      parts.push(pretty ? '\n]' : ']');
    }

    const blob = new Blob(parts, { type: 'application/json;charset=utf-8' });
    const safeName = sanitizeFilename(filename, 'export');
    downloadBlob(blob, safeName.toLowerCase().endsWith('.json') ? safeName : `${safeName}.json`);
  }

  /**
   * Export data to a formatted Excel workbook.
   * @param {{ columns: string[], rows: any[][] }} data
   * @param {string} sheetName
   * @param {string} filename
   */
  function exportExcel(data, sheetName, filename) {
    if (typeof XLSX === 'undefined') {
      throw new Error('SheetJS (XLSX) library is not loaded.');
    }

    const wb = XLSX.utils.book_new();
    addSheetToWorkbook(wb, data, sanitizeSheetName(sheetName));

    const safeName = sanitizeFilename(filename, 'export');
    XLSX.writeFile(wb, safeName.toLowerCase().endsWith('.xlsx') ? safeName : `${safeName}.xlsx`);
  }

  /**
   * Export multiple tables to a single Excel workbook.
   * @param {Array<{ name: string, data: { columns: string[], rows: any[][] } }>} tables
   * @param {string} filename
   * @param {{ includeSummary?: boolean }} options
   */
  function exportMultiTableExcel(tables, filename, options = {}) {
    if (typeof XLSX === 'undefined') {
      throw new Error('SheetJS (XLSX) library is not loaded.');
    }

    const wb = XLSX.utils.book_new();
    const usedNames = new Set();

    // Optional summary sheet
    if (options.includeSummary) {
      const summaryData = {
        columns: ['Table Name', 'Columns', 'Rows'],
        rows: tables.map(t => [t.name, t.data.columns.length, t.data.rows.length])
      };
      addSheetToWorkbook(wb, summaryData, 'Summary');
      usedNames.add('Summary');
    }

    for (const table of tables) {
      const base = sanitizeSheetName(table.name);
      let name = base;
      // Handle duplicate names while respecting Excel's 31-char limit
      if (usedNames.has(name)) {
        let counter = 2;
        while (true) {
          const suffix = `_${counter}`;
          const candidate = base.slice(0, 31 - suffix.length) + suffix;
          if (!usedNames.has(candidate)) {
            name = candidate;
            break;
          }
          counter++;
        }
      }
      usedNames.add(name);
      addSheetToWorkbook(wb, table.data, name);
    }

    const safeName = sanitizeFilename(filename, 'export');
    XLSX.writeFile(wb, safeName.toLowerCase().endsWith('.xlsx') ? safeName : `${safeName}.xlsx`);
  }

  /**
   * Add a formatted sheet to a workbook.
   */
  function addSheetToWorkbook(wb, data, sheetName) {
    const columns = Array.isArray(data && data.columns) ? data.columns : [];
    const rows = Array.isArray(data && data.rows) ? data.rows : [];

    if (rows.length > MAX_EXCEL_ROWS) {
      throw new Error(`Excel (.xlsx) supports at most ${MAX_EXCEL_ROWS.toLocaleString()} data rows per sheet. Please export as CSV or JSON instead.`);
    }

    // Build array of arrays without spread operator to avoid stack/allocation overhead
    const aoa = new Array(rows.length + 1);
    aoa[0] = columns.map(col => formatExcelCell(col));

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const outRow = new Array(columns.length || row.length);
      for (let c = 0; c < outRow.length; c++) {
        outRow[c] = formatExcelCell(row[c]);
      }
      aoa[r + 1] = outRow;
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    // Column widths - auto-fit based on sample of content without stringifying BLOBs
    const sampleLimit = Math.min(rows.length, 100);
    const colWidths = columns.map((col, i) => {
      let maxLen = String(col ?? '').length;
      for (let r = 0; r < sampleLimit; r++) {
        const val = rows[r][i];
        let len = 4;
        if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
          len = 6; // [BLOB]
        } else if (val !== null && val !== undefined) {
          len = typeof val === 'string' ? Math.min(val.length, 50) : String(val).length;
        }
        if (len > maxLen) maxLen = len;
      }
      return { wch: Math.min(Math.max(maxLen + 2, 8), 50) };
    });
    ws['!cols'] = colWidths;

    // Freeze header row
    ws['!freeze'] = { xSplit: 0, ySplit: 1 };

    // Auto filter
    if (columns.length > 0 && rows.length > 0) {
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: columns.length - 1 } }) };
    }

    // Style header cells
    const headerStyle = {
      font: { bold: true, color: { rgb: '111111' } },
      fill: { fgColor: { rgb: 'FFD600' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: {
        bottom: { style: 'thin', color: { rgb: 'E5E5E5' } }
      }
    };

    for (let c = 0; c < columns.length; c++) {
      const addr = XLSX.utils.encode_cell({ r: 0, c });
      if (!ws[addr]) continue;
      ws[addr].s = headerStyle;
    }

    // Alternating row shading only up to threshold to avoid OOM on huge tables
    if (rows.length <= EXCEL_STYLE_ROW_LIMIT) {
      const evenRowStyle = { fill: { fgColor: { rgb: 'F7F7F5' } } };
      for (let r = 1; r <= rows.length; r++) {
        if (r % 2 === 0) {
          for (let c = 0; c < columns.length; c++) {
            const addr = XLSX.utils.encode_cell({ r, c });
            if (!ws[addr]) ws[addr] = { v: '', t: 's' };
            if (!ws[addr].s) {
              ws[addr].s = evenRowStyle;
            } else {
              ws[addr].s = { ...ws[addr].s, fill: evenRowStyle.fill };
            }
          }
        }
      }
    }

    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }

  /**
   * Format and sanitize a single cell value for Excel output.
   */
  function formatExcelCell(cell) {
    if (cell === null || cell === undefined) return null;
    if (cell instanceof Uint8Array || cell instanceof ArrayBuffer) return '[BLOB]';
    if (typeof cell === 'number') {
      return Number.isFinite(cell) ? cell : String(cell);
    }
    let str = neutralizeFormula(String(cell));
    if (str.length > MAX_EXCEL_CELL_CHARS) {
      str = str.slice(0, MAX_EXCEL_CELL_CHARS - 14) + '...[truncated]';
    }
    return str;
  }

  /**
   * Sanitize a worksheet name for Excel.
   * Max 31 chars, no [ ] * ? / \ :
   */
  function sanitizeSheetName(name) {
    let clean = String(name || '').replace(/[[\]*?/\\:]/g, '_').trim();
    if (clean.length > 31) clean = clean.substring(0, 31);
    if (clean.length === 0) clean = 'Sheet';
    return clean;
  }

  /**
   * Download a modified database file.
   */
  function downloadDatabase(dbBytes, filename) {
    const blob = new Blob([dbBytes], { type: 'application/x-sqlite3' });
    const safeName = sanitizeFilename(filename, 'database.db');
    const name = /\.\w+$/.test(safeName)
      ? safeName.replace(/(\.\w+)$/, '_modified$1')
      : `${safeName}_modified.db`;
    downloadBlob(blob, name);
  }

  // --- Utility ---

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = sanitizeFilename(filename, 'download');
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10000);
  }

  /**
   * Encode Uint8Array or ArrayBuffer to Base64 in safe chunks without stack overflow.
   */
  function uint8ToBase64(uint8) {
    const arr = uint8 instanceof Uint8Array ? uint8 : new Uint8Array(uint8);
    const CHUNK = 0x4000; // 16 KB per chunk (well below call stack arg limits)
    const parts = [];
    for (let i = 0; i < arr.length; i += CHUNK) {
      const slice = arr.subarray(i, Math.min(i + CHUNK, arr.length));
      parts.push(String.fromCharCode.apply(null, slice));
    }
    return btoa(parts.join(''));
  }

  /**
   * Stream a table directly from Database to CSV using bounded-memory chunks.
   */
  async function exportTableCSV(tableName, queryOpts, filename, options = {}) {
    if (typeof Database !== 'undefined' && typeof Database.streamTableData === 'function') {
      const parts = [];
      if (options.bom !== false) {
        parts.push('\uFEFF');
      }
      let hasHeader = false;

      await Database.streamTableData(tableName, { ...(queryOpts || {}), chunkSize: 5000 }, ({ columns, rows }) => {
        if (!hasHeader) {
          parts.push(columns.map(c => csvQuote(neutralizeFormula(String(c ?? '')))).join(',') + '\r\n');
          hasHeader = true;
        }
        if (rows.length > 0) {
          const lines = new Array(rows.length);
          const colCount = columns.length;
          for (let r = 0; r < rows.length; r++) {
            const row = rows[r];
            const cells = new Array(colCount);
            for (let c = 0; c < colCount; c++) {
              const val = row[c];
              if (val === null || val === undefined) {
                cells[c] = '';
              } else if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
                cells[c] = '[BLOB]';
              } else if (typeof val === 'number') {
                cells[c] = Number.isFinite(val) ? String(val) : '';
              } else {
                cells[c] = csvQuote(neutralizeFormula(String(val)));
              }
            }
            lines[r] = cells.join(',');
          }
          parts.push(lines.join('\r\n') + '\r\n');
        }
      });

      const blob = new Blob(parts, { type: 'text/csv;charset=utf-8' });
      const safeName = sanitizeFilename(filename, 'export');
      downloadBlob(blob, safeName.toLowerCase().endsWith('.csv') ? safeName : `${safeName}.csv`);
      return;
    }

    const data = Database.getAllTableData(tableName, queryOpts || {});
    exportCSV(data, filename, options);
  }

  /**
   * Stream a table directly from Database to JSON using bounded-memory chunks.
   */
  async function exportTableJSON(tableName, queryOpts, filename, options = {}) {
    if (typeof Database !== 'undefined' && typeof Database.streamTableData === 'function') {
      const pretty = options.pretty !== false;
      const parts = [pretty ? '[\n' : '['];
      let totalWritten = 0;

      await Database.streamTableData(tableName, { ...(queryOpts || {}), chunkSize: 1000 }, ({ columns, rows }) => {
        if (rows.length === 0) return;
        const chunkStrings = new Array(rows.length);
        for (let r = 0; r < rows.length; r++) {
          const row = rows[r];
          const obj = Object.create(null);
          for (let i = 0; i < columns.length; i++) {
            let val = row[i];
            if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
              val = { _type: 'BLOB', _encoding: 'base64', _value: uint8ToBase64(val) };
            } else if (typeof val === 'number' && !Number.isSafeInteger(val) && Number.isInteger(val)) {
              val = String(val);
            }
            Object.defineProperty(obj, columns[i], {
              value: val === undefined ? null : val,
              enumerable: true,
              configurable: true,
              writable: true
            });
          }
          if (pretty) {
            chunkStrings[r] = '  ' + JSON.stringify(obj, null, 2).replace(/\n/g, '\n  ');
          } else {
            chunkStrings[r] = JSON.stringify(obj);
          }
        }
        const prefix = totalWritten > 0 ? (pretty ? ',\n' : ',') : '';
        parts.push(prefix + chunkStrings.join(pretty ? ',\n' : ','));
        totalWritten += rows.length;
      });

      if (totalWritten === 0) {
        parts.length = 0;
        parts.push('[]');
      } else {
        parts.push(pretty ? '\n]' : ']');
      }

      const blob = new Blob(parts, { type: 'application/json;charset=utf-8' });
      const safeName = sanitizeFilename(filename, 'export');
      downloadBlob(blob, safeName.toLowerCase().endsWith('.json') ? safeName : `${safeName}.json`);
      return;
    }

    const data = Database.getAllTableData(tableName, queryOpts || {});
    exportJSON(data, filename, options);
  }

  return {
    exportCSV,
    exportJSON,
    exportTableCSV,
    exportTableJSON,
    exportExcel,
    exportMultiTableExcel,
    downloadDatabase,
    downloadBlob
  };
})();
