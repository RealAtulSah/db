/**
 * table-view.js - Data grid rendering, pagination, sorting, inline actions
 */
const TableView = (() => {
  let currentTable = '';
  let currentPage = 1;
  let pageSize = 50;
  let totalRows = 0;
  let sortColumn = null;
  let sortDir = 'ASC';
  let searchText = '';
  let columns = [];
  let tableData = { columns: [], rows: [], total: 0, rowids: null };
  let mountContainer = null;

  const MAX_INSPECTOR_CHARS = 200000;

  const SVG = {
    edit: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
    trash: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
    eye: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
    chevLeft: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`,
    chevRight: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
    search: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    sortAsc: `<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M8 4l4 5H4l4-5z"/></svg>`,
    sortDesc: `<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M8 12L4 7h8l-4 5z"/></svg>`,
    sortNone: `<svg aria-hidden="true" viewBox="0 0 16 16" fill="currentColor" width="12" height="12"><path d="M8 3l3.5 4h-7L8 3zm0 10L4.5 9h7L8 13z"/></svg>`
  };

  function getTextColumns() {
    return columns
      .filter(c => !(c.type || '').toUpperCase().includes('BLOB'))
      .map(c => c.name);
  }

  /**
   * Load and display a table.
   */
  function loadTable(tableName, opts = {}) {
    currentTable = tableName;
    currentPage = 1;
    sortColumn = null;
    sortDir = 'ASC';
    searchText = '';
    mountContainer = opts && opts.container ? opts.container : null;
    columns = Database.getTableInfo(tableName);
    refresh({ forceFullRender: true });
  }

  /**
   * Refresh data with current params.
   */
  function refresh(opts = {}) {
    if (!currentTable) return;

    const textColumns = getTextColumns();
    const activeFilters = SearchFilter.getActiveFilters();

    try {
      tableData = Database.queryTable(currentTable, {
        offset: (currentPage - 1) * pageSize,
        limit: pageSize,
        orderBy: sortColumn,
        orderDir: sortDir,
        search: searchText,
        searchColumns: textColumns,
        filters: activeFilters,
        includeRowId: true
      });
    } catch (e) {
      Notifications.error('Query failed', e.message);
      tableData = { columns: columns.map(c => c.name), rows: [], total: 0, rowids: null };
    }

    totalRows = tableData.total || 0;
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    if (currentPage > totalPages) {
      currentPage = totalPages;
      try {
        tableData = Database.queryTable(currentTable, {
          offset: (currentPage - 1) * pageSize,
          limit: pageSize,
          orderBy: sortColumn,
          orderDir: sortDir,
          search: searchText,
          searchColumns: textColumns,
          filters: activeFilters,
          includeRowId: true
        });
      } catch (_) {}
    }

    const existingRoot = document.getElementById('table-view-root');
    const isMounted = existingRoot && existingRoot.dataset.table === currentTable && !opts.forceFullRender;

    if (isMounted) {
      updateGridAndPagination(opts);
    } else {
      render();
    }

    App.updateStatusBar();
  }

  function render(targetContainer) {
    if (targetContainer) mountContainer = targetContainer;
    const container = (mountContainer && document.contains(mountContainer))
      ? mountContainer
      : document.getElementById('main-content');
    if (!container) return;

    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    if (currentPage > totalPages) currentPage = totalPages;

    const filterCount = SearchFilter.getActiveFilters().length;

    const html = `
      <div id="table-view-root" data-table="${escapeHTML(currentTable)}">
        <div class="section-header">
          <div class="section-header__icon section-header__icon--dark">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/></svg>
          </div>
          <div>
            <div class="section-header__title text-mono">${escapeHTML(currentTable)}</div>
            <div class="section-header__subtitle" id="table-subtitle">${columns.length} column${columns.length !== 1 ? 's' : ''} | ${totalRows.toLocaleString()} record${totalRows !== 1 ? 's' : ''}</div>
          </div>
          <div class="section-header__actions">
            <button type="button" class="btn btn--primary btn--sm" id="btn-add-record" aria-label="Add new record">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Record
            </button>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-export-table" aria-label="Export table">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Export
            </button>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-refresh-table" aria-label="Refresh table">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            </button>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-schema-info" aria-label="Show schema">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
            </button>
          </div>
        </div>

        <div class="data-grid-wrapper">
          <div class="data-grid-toolbar">
            <div class="data-grid-toolbar__search">
              ${SVG.search}
              <input type="text" id="table-search" placeholder="Search records..." value="${escapeHTML(searchText)}" aria-label="Search records">
            </div>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-toggle-filters">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
              Filters
              <span id="filter-count-badge" class="filter-panel__count${filterCount > 0 ? '' : ' hidden'}">${filterCount}</span>
            </button>
            <div class="pagination__size" style="margin-left:auto;">
              <label class="sr-only" for="page-size-select">Rows per page</label>
              <select id="page-size-select" aria-label="Rows per page">
                ${[25, 50, 100, 250].map(s => `<option value="${s}" ${s === pageSize ? 'selected' : ''}>${s} rows</option>`).join('')}
              </select>
            </div>
          </div>

          <div id="filter-panel-container"></div>

          <div id="table-sort-status" class="sr-only" role="status" aria-live="polite"></div>

          <div class="data-grid-container" id="data-grid-container" tabindex="0" role="region" aria-labelledby="table-grid-caption">
            ${renderGrid()}
          </div>

          <div class="pagination" id="table-pagination">
            ${renderPaginationHtml(totalPages)}
          </div>
        </div>
      </div>
    `;

    container.innerHTML = html;
    bindShellEvents();
    bindGridEvents();
    bindPaginationEvents();
  }

  function updateGridAndPagination(opts = {}) {
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    const subtitleEl = document.getElementById('table-subtitle');
    if (subtitleEl) {
      subtitleEl.textContent = `${columns.length} column${columns.length !== 1 ? 's' : ''} | ${totalRows.toLocaleString()} record${totalRows !== 1 ? 's' : ''}`;
    }

    const filterCount = SearchFilter.getActiveFilters().length;
    const badgeEl = document.getElementById('filter-count-badge');
    if (badgeEl) {
      badgeEl.textContent = String(filterCount);
      badgeEl.classList.toggle('hidden', filterCount === 0);
    }

    const gridContainer = document.getElementById('data-grid-container');
    if (gridContainer) {
      gridContainer.innerHTML = renderGrid();
      bindGridEvents();
    }

    const paginationEl = document.getElementById('table-pagination');
    if (paginationEl) {
      paginationEl.innerHTML = renderPaginationHtml(totalPages);
      bindPaginationEvents();
    }

    if (opts.announceSort && sortColumn) {
      const statusEl = document.getElementById('table-sort-status');
      if (statusEl) {
        const dirText = sortDir === 'ASC' ? 'ascending' : 'descending';
        statusEl.textContent = `Sorted by ${sortColumn}, ${dirText}, ${totalRows.toLocaleString()} records`;
      }
    }

    if (opts.focusSortColumn) {
      const targetBtn = Array.from(document.querySelectorAll('.data-grid__sort-btn'))
        .find(btn => btn.dataset.column === opts.focusSortColumn);
      if (targetBtn) targetBtn.focus();
    }
  }

  function renderPaginationHtml(totalPages) {
    return `
      <div class="pagination__info">
        Showing ${tableData.rows.length === 0 ? 0 : ((currentPage - 1) * pageSize + 1).toLocaleString()}-${Math.min(currentPage * pageSize, totalRows).toLocaleString()} of ${totalRows.toLocaleString()} records
      </div>
      <div class="pagination__controls">
        <button type="button" class="pagination__btn" id="page-first" ${currentPage <= 1 ? 'disabled' : ''} aria-label="First page">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg>
        </button>
        <button type="button" class="pagination__btn" id="page-prev" ${currentPage <= 1 ? 'disabled' : ''} aria-label="Previous page">${SVG.chevLeft}</button>
        ${renderPageNumbers(currentPage, totalPages)}
        <button type="button" class="pagination__btn" id="page-next" ${currentPage >= totalPages ? 'disabled' : ''} aria-label="Next page">${SVG.chevRight}</button>
        <button type="button" class="pagination__btn" id="page-last" ${currentPage >= totalPages ? 'disabled' : ''} aria-label="Last page">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg>
        </button>
      </div>
    `;
  }

  function renderGrid() {
    if (tableData.rows.length === 0) {
      return `
        <div class="empty-state" id="table-grid-caption">
          <div class="empty-state__icon">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="3" x2="9" y2="21"/></svg>
          </div>
          <div class="empty-state__title">No records found</div>
          <div class="empty-state__text">${searchText || SearchFilter.getActiveFilters().length ? 'Try adjusting your search or filters.' : 'This table is empty.'}</div>
        </div>
      `;
    }

    let html = `<table class="data-grid"><caption id="table-grid-caption" class="sr-only">${escapeHTML(currentTable)} table records</caption><thead><tr>`;
    html += '<th scope="col" style="width:96px;">Actions</th>';

    for (const col of tableData.columns) {
      const isSorted = sortColumn === col;
      const ariaSortAttr = isSorted ? ` aria-sort="${sortDir === 'ASC' ? 'ascending' : 'descending'}"` : '';
      const arrowClass = isSorted ? 'sort-arrow sort-arrow--active' : 'sort-arrow';
      const arrowSvg = isSorted ? (sortDir === 'ASC' ? SVG.sortAsc : SVG.sortDesc) : SVG.sortNone;
      html += `<th scope="col"${ariaSortAttr}>
        <button type="button" class="data-grid__sort-btn" data-column="${escapeHTML(col)}" aria-description="Sortable">
          <span>${escapeHTML(col)}</span>
          <span class="${arrowClass}" aria-hidden="true">${arrowSvg}</span>
        </button>
      </th>`;
    }
    html += '</tr></thead><tbody>';

    for (let ri = 0; ri < tableData.rows.length; ri++) {
      const row = tableData.rows[ri];
      html += `<tr data-row-index="${ri}">`;
      html += `<td>
        <div class="row-actions">
          <button type="button" class="row-action-btn" data-action="view" data-row="${ri}" title="View record" aria-label="View record ${ri + 1}">${SVG.eye}</button>
          <button type="button" class="row-action-btn" data-action="edit" data-row="${ri}" title="Edit record" aria-label="Edit record ${ri + 1}">${SVG.edit}</button>
          <button type="button" class="row-action-btn row-action-btn--danger" data-action="delete" data-row="${ri}" title="Delete record" aria-label="Delete record ${ri + 1}">${SVG.trash}</button>
        </div>
      </td>`;

      for (let ci = 0; ci < row.length; ci++) {
        html += renderCell(row[ci]);
      }
      html += '</tr>';
    }

    html += '</tbody></table>';
    return html;
  }

  function renderCell(val) {
    if (val === null || val === undefined) {
      return '<td class="cell-null" title="NULL">NULL</td>';
    }

    if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
      const size = val instanceof Uint8Array ? val.length : val.byteLength;
      return `<td class="cell-binary" title="Binary data (${size} bytes)">[BLOB ${formatBytes(size)}]</td>`;
    }

    const str = String(val);
    const isNumber = typeof val === 'number';
    const displayStr = str.length > 120 ? str.substring(0, 120) + '...' : str;
    const escaped = escapeHTML(displayStr);
    const title = str.length > 60 ? `title="${escapeHTML(str.substring(0, 200))}"` : '';

    return `<td class="${isNumber ? 'cell-number' : ''}" ${title}>${escaped}</td>`;
  }

  function renderPageNumbers(current, total) {
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => {
        const p = i + 1;
        return `<button type="button" class="pagination__btn ${p === current ? 'pagination__btn--active' : ''}" data-page="${p}" ${p === current ? 'aria-current="page"' : ''}>${p}</button>`;
      }).join('');
    }

    const pages = [];
    pages.push(1);
    if (current > 3) pages.push('...');
    for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) {
      pages.push(i);
    }
    if (current < total - 2) pages.push('...');
    pages.push(total);

    return pages.map(p => {
      if (p === '...') return '<span style="padding:0 4px;color:var(--clr-muted);" aria-hidden="true">...</span>';
      return `<button type="button" class="pagination__btn ${p === current ? 'pagination__btn--active' : ''}" data-page="${p}" ${p === current ? 'aria-current="page"' : ''}>${p}</button>`;
    }).join('');
  }

  function bindShellEvents() {
    const searchInput = document.getElementById('table-search');
    if (searchInput) {
      let debounce = null;
      searchInput.addEventListener('input', () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          searchText = searchInput.value;
          currentPage = 1;
          refresh();
        }, 300);
      });
    }

    const pageSizeSelect = document.getElementById('page-size-select');
    if (pageSizeSelect) {
      pageSizeSelect.addEventListener('change', () => {
        pageSize = parseInt(pageSizeSelect.value, 10) || 50;
        currentPage = 1;
        refresh();
      });
    }

    const btnAdd = document.getElementById('btn-add-record');
    if (btnAdd) {
      btnAdd.addEventListener('click', () => {
        RecordEditor.showAddForm(currentTable, columns, () => refresh());
      });
    }

    const btnExport = document.getElementById('btn-export-table');
    if (btnExport) {
      btnExport.addEventListener('click', () => showTableExportModal());
    }

    const btnRefresh = document.getElementById('btn-refresh-table');
    if (btnRefresh) {
      btnRefresh.addEventListener('click', () => refresh());
    }

    const btnSchema = document.getElementById('btn-schema-info');
    if (btnSchema) {
      btnSchema.addEventListener('click', () => showSchemaModal());
    }

    const btnFilters = document.getElementById('btn-toggle-filters');
    if (btnFilters) {
      btnFilters.addEventListener('click', () => {
        SearchFilter.togglePanel(currentTable, columns, () => {
          currentPage = 1;
          refresh();
        });
      });
    }
  }

  function bindGridEvents() {
    document.querySelectorAll('.data-grid__sort-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.column;
        if (sortColumn === col) {
          sortDir = sortDir === 'ASC' ? 'DESC' : 'ASC';
        } else {
          sortColumn = col;
          sortDir = 'ASC';
        }
        currentPage = 1;
        refresh({ announceSort: true, focusSortColumn: col });
      });
    });

    document.querySelectorAll('.row-action-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;
        const rowIndex = parseInt(btn.dataset.row, 10);
        const row = tableData.rows[rowIndex];
        if (!row) return;

        const colNames = tableData.columns;
        const rowId = Array.isArray(tableData.rowids) ? tableData.rowids[rowIndex] : null;

        if (action === 'view') {
          showCellInspector(row, colNames);
        } else if (action === 'edit') {
          RecordEditor.showEditForm(currentTable, columns, row, colNames, () => refresh(), rowId);
        } else if (action === 'delete') {
          RecordEditor.confirmDelete(currentTable, columns, row, colNames, () => refresh(), rowId);
        }
      });
    });
  }

  function bindPaginationEvents() {
    document.querySelectorAll('#table-pagination .pagination__btn[data-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentPage = parseInt(btn.dataset.page, 10) || 1;
        refresh();
      });
    });

    const pageFirst = document.getElementById('page-first');
    const pagePrev = document.getElementById('page-prev');
    const pageNext = document.getElementById('page-next');
    const pageLast = document.getElementById('page-last');
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));

    if (pageFirst) pageFirst.addEventListener('click', () => { currentPage = 1; refresh(); });
    if (pagePrev) pagePrev.addEventListener('click', () => { if (currentPage > 1) { currentPage--; refresh(); } });
    if (pageNext) pageNext.addEventListener('click', () => { if (currentPage < totalPages) { currentPage++; refresh(); } });
    if (pageLast) pageLast.addEventListener('click', () => { currentPage = totalPages; refresh(); });
  }

  function showCellInspector(row, colNames) {
    let bodyHtml = '<div class="cell-inspector">';
    for (let i = 0; i < colNames.length; i++) {
      const val = row[i];
      const colInfo = columns.find(c => c.name === colNames[i]);
      const typeName = colInfo ? (colInfo.type || 'ANY') : 'UNKNOWN';
      const isBinary = val instanceof Uint8Array || val instanceof ArrayBuffer;
      const isNull = val === null || val === undefined;

      bodyHtml += `
        <div class="form-group">
          <div class="form-label">
            ${escapeHTML(colNames[i])}
            <span class="form-label__type">${escapeHTML(typeName)}</span>
          </div>
          <div class="cell-inspector__content ${isNull ? 'text-muted' : ''} ${isBinary ? 'cell-binary' : ''}" id="cell-val-${i}"></div>
        </div>
      `;
    }
    bodyHtml += '</div>';

    App.showModal({
      title: 'Record Inspector',
      icon: 'primary',
      iconSvg: SVG.eye,
      body: bodyHtml,
      size: 'lg',
      buttons: [
        { label: 'Copy All', class: 'btn btn--ghost', action: () => {
          const text = colNames.map((c, i) => {
            const v = row[i];
            if (v === null || v === undefined) return `${c}: NULL`;
            if (v instanceof Uint8Array || v instanceof ArrayBuffer) {
              const len = v instanceof Uint8Array ? v.length : v.byteLength;
              return `${c}: [BLOB ${formatBytes(len)}]`;
            }
            return `${c}: ${String(v)}`;
          }).join('\n');

          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
              .then(() => Notifications.success('Copied', 'Record data copied to clipboard.'))
              .catch(() => Notifications.warning('Copy failed', 'Clipboard permission was denied.'));
          } else {
            Notifications.warning('Unavailable', 'Clipboard API is not available in this context.');
          }
        }},
        { label: 'Close', class: 'btn btn--primary', close: true }
      ]
    });

    for (let i = 0; i < colNames.length; i++) {
      const el = document.getElementById(`cell-val-${i}`);
      if (!el) continue;
      const val = row[i];
      if (val === null || val === undefined) {
        el.textContent = 'NULL';
      } else if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
        el.textContent = `[BLOB: ${formatBytes(val instanceof Uint8Array ? val.length : val.byteLength)}]`;
      } else {
        const str = String(val);
        if (str.length > MAX_INSPECTOR_CHARS) {
          el.textContent = str.slice(0, MAX_INSPECTOR_CHARS) + `\n... [truncated for display; total ${str.length.toLocaleString()} chars]`;
        } else {
          el.textContent = str;
        }
      }
    }
  }

  function showSchemaModal() {
    const sql = Database.getTableSQL(currentTable);
    const info = Database.getTableInfo(currentTable);

    let bodyHtml = `
      <div class="db-info__section">
        <div class="db-info__section-title">Column Details</div>
        <table class="data-grid" style="font-size:var(--fs-xs);">
          <thead><tr>
            <th scope="col">Name</th><th scope="col">Type</th><th scope="col">Not Null</th><th scope="col">Default</th><th scope="col">Primary Key</th>
          </tr></thead>
          <tbody>
    `;
    for (const col of info) {
      bodyHtml += `<tr>
        <td class="text-mono">${escapeHTML(col.name)}</td>
        <td class="text-mono text-muted">${escapeHTML(col.type)}</td>
        <td>${col.notNull ? 'Yes' : ''}</td>
        <td class="text-mono">${col.defaultValue !== null ? escapeHTML(String(col.defaultValue)) : '<span class="text-muted">-</span>'}</td>
        <td>${col.primaryKey ? `PK${col.pkOrder > 1 ? ' (' + col.pkOrder + ')' : ''}` : ''}</td>
      </tr>`;
    }
    bodyHtml += '</tbody></table></div>';

    bodyHtml += `
      <div class="db-info__section" style="border-bottom:none;">
        <div class="db-info__section-title">CREATE Statement</div>
        <div class="schema-block">${escapeHTML(sql || 'No schema available.')}</div>
      </div>
    `;

    App.showModal({
      title: `Schema: ${currentTable}`,
      icon: 'primary',
      iconSvg: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
      body: bodyHtml,
      size: 'lg',
      buttons: [
        { label: 'Close', class: 'btn btn--primary', close: true }
      ]
    });
  }

  function showTableExportModal() {
    const isFiltered = Boolean(searchText || SearchFilter.getActiveFilters().length > 0);
    const bodyHtml = `
      <div style="display:flex;flex-direction:column;gap:var(--sp-3);">
        <div class="form-group">
          <label class="form-label" for="export-scope">Export scope</label>
          <select class="form-select" id="export-scope">
            ${isFiltered ? `<option value="filtered">Filtered results (${totalRows.toLocaleString()})</option>` : ''}
            <option value="all">${isFiltered ? 'All records in table' : `All records (${totalRows.toLocaleString()})`}</option>
            <option value="page">Current page (${tableData.rows.length})</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="export-format">Format</label>
          <select class="form-select" id="export-format">
            <option value="csv">CSV (.csv)</option>
            <option value="json">JSON (.json)</option>
            <option value="xlsx">Excel (.xlsx)</option>
          </select>
        </div>
      </div>
    `;

    App.showModal({
      title: `Export: ${currentTable}`,
      icon: 'primary',
      iconSvg: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
      body: bodyHtml,
      buttons: [
        { label: 'Cancel', class: 'btn btn--ghost', close: true },
        {
          label: 'Export', class: 'btn btn--primary', action: () => {
            const scopeEl = document.getElementById('export-scope');
            const formatEl = document.getElementById('export-format');
            const scope = scopeEl ? scopeEl.value : 'all';
            const format = formatEl ? formatEl.value : 'csv';
            App.closeModal();
            performTableExport(scope, format);
          }
        }
      ]
    });
  }

  async function performTableExport(scope, format) {
    try {
      const baseName = `${currentTable}_export`;

      if (scope === 'page') {
        const data = { columns: tableData.columns, rows: tableData.rows };
        switch (format) {
          case 'csv': ExportManager.exportCSV(data, baseName); break;
          case 'json': ExportManager.exportJSON(data, baseName); break;
          case 'xlsx': ExportManager.exportExcel(data, currentTable, baseName); break;
        }
      } else {
        const queryOpts = scope === 'filtered' ? {
          search: searchText,
          searchColumns: getTextColumns(),
          filters: SearchFilter.getActiveFilters(),
          orderBy: sortColumn,
          orderDir: sortDir
        } : {
          orderBy: sortColumn,
          orderDir: sortDir
        };

        switch (format) {
          case 'csv':
            await ExportManager.exportTableCSV(currentTable, queryOpts, baseName);
            break;
          case 'json':
            await ExportManager.exportTableJSON(currentTable, queryOpts, baseName);
            break;
          case 'xlsx': {
            const data = Database.getAllTableData(currentTable, queryOpts);
            ExportManager.exportExcel(data, currentTable, baseName);
            break;
          }
        }
      }

      Notifications.success('Export complete', `${currentTable} exported as ${format.toUpperCase()}.`);
    } catch (e) {
      Notifications.error('Export failed', e.message);
    }
  }

  // -- Getters --
  function getCurrentTable() { return currentTable; }
  function getTotalRows() { return totalRows; }
  function getPageSize() { return pageSize; }
  function getCurrentPage() { return currentPage; }
  function getSearchText() { return searchText; }
  function getCurrentData() { return tableData; }

  // -- Helpers --
  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  return {
    loadTable, refresh, render,
    getCurrentTable, getTotalRows, getPageSize, getCurrentPage,
    getSearchText, getCurrentData,
    escapeHTML, formatBytes
  };
})();
