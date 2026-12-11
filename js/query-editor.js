/**
 * query-editor.js - SQL query editor with history, paginated results, and export
 */
const QueryEditor = (() => {
  let history = [];
  const MAX_HISTORY = 50;
  let allResultSets = [];
  let activeResultIndex = 0;
  let lastResults = null;
  let resultPage = 1;
  let resultPageSize = 100;

  function render(container) {
    container.innerHTML = `
      <div class="section-header">
        <div class="section-header__icon section-header__icon--dark">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
        </div>
        <div>
          <div class="section-header__title">SQL Query Editor</div>
          <div class="section-header__subtitle">Execute SQL queries against the loaded database</div>
        </div>
      </div>

      <div class="sql-editor">
        <div class="sql-editor__input-wrap">
          <label class="sr-only" for="sql-input">SQL query input</label>
          <textarea class="sql-editor__textarea" id="sql-input"
            placeholder="Enter your SQL query here...&#10;&#10;Examples:&#10;  SELECT * FROM table_name;&#10;  SELECT name, email FROM users WHERE id > 10;&#10;  INSERT INTO users (name) VALUES ('Atul Sah');"
            spellcheck="false"></textarea>
          <div class="sql-editor__toolbar">
            <button type="button" class="btn btn--primary btn--sm" id="btn-run-query">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
              Run Query
            </button>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-clear-query">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              Clear
            </button>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-export-results" disabled>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Export Results
            </button>
            <div class="sql-editor__shortcut">
              <kbd>Ctrl</kbd>+<kbd>Enter</kbd> to run
            </div>
          </div>
          <div class="sql-snippets" style="display:flex;flex-wrap:wrap;gap:var(--sp-2);align-items:center;padding:var(--sp-2) var(--sp-3);background:var(--clr-surface);border-top:1px solid var(--clr-border);">
            <span style="font-size:var(--fs-xs);color:var(--clr-muted);font-weight:var(--fw-medium);">Snippets:</span>
            <button type="button" class="btn btn--ghost btn--sm sql-snippet-btn" data-sql="SELECT * FROM products LIMIT 20;">Products</button>
            <button type="button" class="btn btn--ghost btn--sm sql-snippet-btn" data-sql="SELECT c.name, c.country, count(o.id) AS orders_count, round(sum(o.total_amount), 2) AS total_spent FROM customers c JOIN orders o ON c.id = o.customer_id GROUP BY c.id ORDER BY total_spent DESC;">Customer Spending</button>
            <button type="button" class="btn btn--ghost btn--sm sql-snippet-btn" data-sql="SELECT p.name, sum(oi.quantity) AS sold, round(sum(oi.quantity * oi.unit_price), 2) AS revenue FROM products p JOIN order_items oi ON p.id = oi.product_id GROUP BY p.id ORDER BY revenue DESC;">Product Revenue</button>
            <button type="button" class="btn btn--ghost btn--sm sql-snippet-btn" data-sql="SELECT * FROM v_customer_order_summary;">Summary View</button>
          </div>
        </div>

        <div id="query-result-area"></div>

        <div class="query-history" id="query-history" style="${history.length === 0 ? 'display:none;' : ''}">
          <div class="query-history__title">Query History</div>
          <div id="query-history-list">
            ${renderHistory()}
          </div>
        </div>
      </div>
    `;

    bindEvents();
  }

  function bindEvents() {
    const input = document.getElementById('sql-input');
    const btnRun = document.getElementById('btn-run-query');
    const btnClear = document.getElementById('btn-clear-query');
    const btnExport = document.getElementById('btn-export-results');

    btnRun.addEventListener('click', () => runQuery());

    btnClear.addEventListener('click', () => {
      input.value = '';
      input.focus();
    });

    btnExport.addEventListener('click', () => showExportResultsModal());

    input.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        runQuery();
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = input.selectionStart;
        const end = input.selectionEnd;
        input.value = input.value.substring(0, start) + '  ' + input.value.substring(end);
        input.selectionStart = input.selectionEnd = start + 2;
      }
    });

    bindHistoryEvents();

    document.querySelectorAll('.sql-snippet-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        input.value = btn.dataset.sql;
        input.focus();
      });
    });
  }

  function runQuery() {
    const input = document.getElementById('sql-input');
    if (!input) return;
    const sql = input.value.trim();
    if (!sql) {
      Notifications.warning('Empty query', 'Please enter a SQL query to execute.');
      return;
    }

    const classification = Database.classifySQL(sql);

    if (classification.destructive) {
      const safeType = TableView.escapeHTML(classification.type || 'DESTRUCTIVE');
      App.showModal({
        title: 'Destructive Operation',
        icon: 'danger',
        iconSvg: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
        body: `
          <p style="margin-bottom:var(--sp-3);">This query contains a <strong>${safeType}</strong> operation that could permanently modify or delete data.</p>
          <div class="schema-block" style="max-height:120px;">${TableView.escapeHTML(sql)}</div>
          <p style="margin-top:var(--sp-3);color:var(--clr-warning);font-size:var(--fs-sm);">This action cannot be undone. Are you sure you want to proceed?</p>
        `,
        size: 'sm',
        buttons: [
          { label: 'Cancel', class: 'btn btn--ghost', close: true },
          { label: `Execute ${safeType}`, class: 'btn btn--danger', action: () => { executeAndDisplay(sql); App.closeModal(); } }
        ]
      });
    } else {
      executeAndDisplay(sql);
    }
  }

  function executeAndDisplay(sql) {
    const resultArea = document.getElementById('query-result-area');
    if (!resultArea) return;
    const btnExport = document.getElementById('btn-export-results');

    try {
      const { results, changes, duration } = Database.executeSQL(sql);

      addToHistory(sql, duration);

      const classification = Database.classifySQL(sql);
      if (classification.destructive || classification.isWrite) {
        App.refreshSidebar();
        App.updateTopBar();
      }

      if (results.length === 0) {
        resultArea.innerHTML = `
          <div class="sql-editor__result">
            <div class="sql-editor__result-header">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;color:var(--clr-success);"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              Query executed successfully
              <div class="sql-editor__result-meta">${changes} row${changes !== 1 ? 's' : ''} affected | ${duration.toFixed(1)}ms</div>
            </div>
          </div>
        `;
        allResultSets = [];
        activeResultIndex = 0;
        lastResults = null;
        if (btnExport) btnExport.disabled = true;
      } else {
        allResultSets = results.map(r => ({
          columns: r.columns || [],
          rows: r.values || []
        }));
        activeResultIndex = 0;
        resultPage = 1;
        renderResultSet(resultArea, duration);
        if (btnExport) btnExport.disabled = false;
      }

      App.updateStatusBar();

    } catch (e) {
      resultArea.innerHTML = `
        <div class="sql-editor__error" role="alert">
          <strong>SQL Error:</strong> ${TableView.escapeHTML(e.message)}
        </div>
      `;
      allResultSets = [];
      activeResultIndex = 0;
      lastResults = null;
      if (btnExport) btnExport.disabled = true;
    }
  }

  function renderResultSet(resultArea, duration) {
    const active = allResultSets[activeResultIndex];
    if (!active) return;

    lastResults = active;
    const totalRows = active.rows.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / resultPageSize));
    if (resultPage > totalPages) resultPage = totalPages;
    if (resultPage < 1) resultPage = 1;

    const startIdx = (resultPage - 1) * resultPageSize;
    const endIdx = Math.min(startIdx + resultPageSize, totalRows);
    const displayRows = active.rows.slice(startIdx, endIdx);

    let tableHtml = `
      <div class="data-grid-container" tabindex="0" role="region" aria-labelledby="query-result-caption" style="max-height:420px;">
        <table class="data-grid">
          <caption id="query-result-caption" class="sr-only">SQL query results (${totalRows.toLocaleString()} rows)</caption>
          <thead><tr>`;
    for (const col of active.columns) {
      tableHtml += `<th scope="col">${TableView.escapeHTML(col)}</th>`;
    }
    tableHtml += '</tr></thead><tbody>';

    if (displayRows.length === 0) {
      const colSpan = Math.max(1, active.columns.length);
      tableHtml += `<tr><td colspan="${colSpan}" class="text-muted" style="text-align:center;padding:var(--sp-4);">Query returned 0 rows.</td></tr>`;
    } else {
      for (let r = 0; r < displayRows.length; r++) {
        const row = displayRows[r];
        tableHtml += '<tr>';
        for (let c = 0; c < active.columns.length; c++) {
          const val = row[c];
          if (val === null || val === undefined) {
            tableHtml += '<td class="cell-null">NULL</td>';
          } else if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
            const byteLen = val instanceof Uint8Array ? val.length : val.byteLength;
            tableHtml += `<td class="cell-binary" title="Binary data (${byteLen} bytes)">[BLOB ${TableView.formatBytes(byteLen)}]</td>`;
          } else {
            const str = String(val);
            const display = str.length > 120 ? str.substring(0, 120) + '...' : str;
            const titleAttr = str.length > 60 ? ` title="${TableView.escapeHTML(str.substring(0, 200))}"` : '';
            const numClass = typeof val === 'number' ? ' class="cell-number"' : '';
            tableHtml += `<td${numClass}${titleAttr}>${TableView.escapeHTML(display)}</td>`;
          }
        }
        tableHtml += '</tr>';
      }
    }
    tableHtml += '</tbody></table></div>';

    const resultSetSelector = allResultSets.length > 1 ? `
      <label class="sr-only" for="query-result-set-select">Result set</label>
      <select id="query-result-set-select" class="form-select" style="width:auto;padding:2px 8px;font-size:var(--fs-xs);" aria-label="Select result set">
        ${allResultSets.map((rs, idx) => `<option value="${idx}" ${idx === activeResultIndex ? 'selected' : ''}>Result ${idx + 1} (${rs.rows.length.toLocaleString()} rows)</option>`).join('')}
      </select>
    ` : '';

    const paginationHtml = `
      <div class="pagination">
        <div class="pagination__info">
          Showing ${totalRows === 0 ? 0 : (startIdx + 1).toLocaleString()}-${endIdx.toLocaleString()} of ${totalRows.toLocaleString()} rows
        </div>
        <div class="pagination__controls">
          <div class="pagination__size" style="margin-right:var(--sp-2);">
            <label class="sr-only" for="query-page-size">Query result rows per page</label>
            <select id="query-page-size" aria-label="Query result rows per page">
              ${[50, 100, 250, 500].map(s => `<option value="${s}" ${s === resultPageSize ? 'selected' : ''}>${s} rows</option>`).join('')}
            </select>
          </div>
          <button type="button" class="pagination__btn" id="qr-page-first" ${resultPage <= 1 ? 'disabled' : ''} aria-label="First result page">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg>
          </button>
          <button type="button" class="pagination__btn" id="qr-page-prev" ${resultPage <= 1 ? 'disabled' : ''} aria-label="Previous result page">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <span class="text-xs" style="padding:0 var(--sp-2);">Page ${resultPage.toLocaleString()} of ${totalPages.toLocaleString()}</span>
          <button type="button" class="pagination__btn" id="qr-page-next" ${resultPage >= totalPages ? 'disabled' : ''} aria-label="Next result page">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
          <button type="button" class="pagination__btn" id="qr-page-last" ${resultPage >= totalPages ? 'disabled' : ''} aria-label="Last result page">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg>
          </button>
        </div>
      </div>
    `;

    resultArea.innerHTML = `
      <div class="sql-editor__result">
        <div class="sql-editor__result-header">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px;color:var(--clr-success);"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          <span>Results: ${totalRows.toLocaleString()} row${totalRows !== 1 ? 's' : ''}</span>
          ${resultSetSelector}
          <div class="sql-editor__result-meta">${active.columns.length} columns${typeof duration === 'number' ? ` | ${duration.toFixed(1)}ms` : ''}</div>
        </div>
        ${tableHtml}
        ${paginationHtml}
      </div>
    `;

    bindResultEvents(resultArea, duration, totalPages);
  }

  function bindResultEvents(resultArea, duration, totalPages) {
    const rsSelect = document.getElementById('query-result-set-select');
    if (rsSelect) {
      rsSelect.addEventListener('change', () => {
        activeResultIndex = parseInt(rsSelect.value, 10) || 0;
        resultPage = 1;
        renderResultSet(resultArea, duration);
      });
    }

    const pageSizeSel = document.getElementById('query-page-size');
    if (pageSizeSel) {
      pageSizeSel.addEventListener('change', () => {
        resultPageSize = parseInt(pageSizeSel.value, 10) || 100;
        resultPage = 1;
        renderResultSet(resultArea, duration);
      });
    }

    const firstBtn = document.getElementById('qr-page-first');
    const prevBtn = document.getElementById('qr-page-prev');
    const nextBtn = document.getElementById('qr-page-next');
    const lastBtn = document.getElementById('qr-page-last');

    if (firstBtn) firstBtn.addEventListener('click', () => { resultPage = 1; renderResultSet(resultArea, duration); });
    if (prevBtn) prevBtn.addEventListener('click', () => { if (resultPage > 1) { resultPage--; renderResultSet(resultArea, duration); } });
    if (nextBtn) nextBtn.addEventListener('click', () => { if (resultPage < totalPages) { resultPage++; renderResultSet(resultArea, duration); } });
    if (lastBtn) lastBtn.addEventListener('click', () => { resultPage = totalPages; renderResultSet(resultArea, duration); });
  }

  function addToHistory(sql, duration) {
    history.unshift({
      sql: sql.trim(),
      time: new Date().toLocaleTimeString(),
      duration: duration.toFixed(1) + 'ms'
    });
    if (history.length > MAX_HISTORY) history.pop();

    const histEl = document.getElementById('query-history');
    const listEl = document.getElementById('query-history-list');
    if (histEl) histEl.style.display = '';
    if (listEl) {
      listEl.innerHTML = renderHistory();
      bindHistoryEvents();
    }
  }

  function renderHistory() {
    return history.map((h, i) => `
      <div class="query-history__item" data-hist-index="${i}" title="${TableView.escapeHTML(h.sql)}">
        <span class="query-history__sql">${TableView.escapeHTML(h.sql)}</span>
        <span class="query-history__time">${TableView.escapeHTML(h.duration)}</span>
      </div>
    `).join('');
  }

  function bindHistoryEvents() {
    document.querySelectorAll('.query-history__item').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.histIndex, 10);
        const input = document.getElementById('sql-input');
        if (input && history[idx]) {
          input.value = history[idx].sql;
          input.focus();
        }
      });
    });
  }

  function showExportResultsModal() {
    if (!lastResults) return;

    App.showModal({
      title: 'Export Query Results',
      icon: 'primary',
      iconSvg: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
      body: `
        <div class="form-group">
          <label class="form-label" for="result-export-format">Format</label>
          <select class="form-select" id="result-export-format">
            <option value="csv">CSV (.csv)</option>
            <option value="json">JSON (.json)</option>
            <option value="xlsx">Excel (.xlsx)</option>
          </select>
        </div>
        <p class="text-sm text-muted" style="margin-top:var(--sp-2);">Exporting ${lastResults.rows.length.toLocaleString()} rows.</p>
      `,
      buttons: [
        { label: 'Cancel', class: 'btn btn--ghost', close: true },
        {
          label: 'Export', class: 'btn btn--primary', action: () => {
            const formatEl = document.getElementById('result-export-format');
            const format = formatEl ? formatEl.value : 'csv';
            try {
              const baseName = 'query_results';
              switch (format) {
                case 'csv': ExportManager.exportCSV(lastResults, baseName); break;
                case 'json': ExportManager.exportJSON(lastResults, baseName); break;
                case 'xlsx': ExportManager.exportExcel(lastResults, 'Query Results', baseName); break;
              }
              Notifications.success('Export complete', `Query results exported as ${format.toUpperCase()}.`);
            } catch (e) {
              Notifications.error('Export failed', e.message);
            }
            App.closeModal();
          }
        }
      ]
    });
  }

  return { render, runQuery, history };
})();
