/**
 * search-filter.js - Column filter management
 */
const SearchFilter = (() => {
  let activeFilters = [];
  let panelVisible = false;
  let currentTable = '';
  let currentColumns = [];
  let onChangeCallback = null;

  const OPERATORS = {
    text: [
      { value: 'contains', label: 'Contains' },
      { value: 'exact', label: 'Exact match' },
      { value: 'starts_with', label: 'Starts with' },
      { value: 'is_null', label: 'Is NULL' },
      { value: 'not_null', label: 'Is NOT NULL' }
    ],
    number: [
      { value: 'eq', label: 'Equals' },
      { value: 'gt', label: 'Greater than' },
      { value: 'lt', label: 'Less than' },
      { value: 'between', label: 'Between' },
      { value: 'is_null', label: 'Is NULL' },
      { value: 'not_null', label: 'Is NOT NULL' }
    ]
  };

  function isValidNumberInput(val) {
    if (typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (trimmed === '') return false;
    const num = Number(trimmed);
    return Number.isFinite(num);
  }

  function validateFilter(f) {
    if (!f || !f.column) return { valid: false, error: '' };
    const colExists = currentColumns.some(c => c.name === f.column);
    if (!colExists) return { valid: false, error: '' };

    if (f.operator === 'is_null' || f.operator === 'not_null') {
      return { valid: true, error: '' };
    }

    const colType = getColumnType(f.column);
    if (f.operator === 'between') {
      const minStr = f.valueMin || '';
      const maxStr = f.valueMax || '';
      if (minStr.trim() === '' && maxStr.trim() === '') return { valid: false, error: '' };
      if (!isValidNumberInput(minStr) || !isValidNumberInput(maxStr)) {
        return { valid: false, error: 'Enter valid numbers for Min and Max.' };
      }
      if (Number(minStr.trim()) > Number(maxStr.trim())) {
        return { valid: false, error: 'Min must be less than or equal to Max.' };
      }
      return { valid: true, error: '' };
    }

    if (colType === 'number' && (f.operator === 'eq' || f.operator === 'gt' || f.operator === 'lt')) {
      const valStr = f.value || '';
      if (valStr.trim() === '') return { valid: false, error: '' };
      if (!isValidNumberInput(valStr)) {
        return { valid: false, error: 'Enter a valid number.' };
      }
      return { valid: true, error: '' };
    }

    if (typeof f.value !== 'string' || f.value.length === 0) {
      return { valid: false, error: '' };
    }
    return { valid: true, error: '' };
  }

  /**
   * Return only valid, complete filters safe for SQL query execution.
   */
  function getActiveFilters() {
    return activeFilters
      .filter(f => validateFilter(f).valid)
      .map(f => ({
        column: f.column,
        operator: f.operator,
        value: typeof f.value === 'string' ? f.value : '',
        valueMin: typeof f.valueMin === 'string' ? f.valueMin : '',
        valueMax: typeof f.valueMax === 'string' ? f.valueMax : ''
      }));
  }

  function togglePanel(tableName, columns, onChange) {
    currentTable = tableName;
    currentColumns = Array.isArray(columns) ? columns : [];
    onChangeCallback = onChange;

    if (panelVisible && document.getElementById('filter-panel')) {
      hidePanel();
    } else {
      showPanel();
    }
  }

  function showPanel() {
    panelVisible = true;
    const container = document.getElementById('filter-panel-container');
    if (!container) return;

    renderPanel(container);
  }

  function hidePanel() {
    panelVisible = false;
    const container = document.getElementById('filter-panel-container');
    if (container) container.innerHTML = '';
  }

  function renderPanel(container) {
    const validCount = getActiveFilters().length;
    let html = `
      <div class="filter-panel" id="filter-panel">
        <div class="filter-panel__header">
          <div class="filter-panel__title">Column Filters</div>
          <div style="display:flex;gap:var(--sp-2);align-items:center;">
            ${validCount > 0 ? `<span class="filter-panel__count">${validCount} active</span>` : ''}
            <button type="button" class="btn btn--ghost btn--sm" id="btn-clear-all-filters" ${activeFilters.length === 0 ? 'disabled' : ''}>Clear All</button>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-add-filter">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px;"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Filter
            </button>
          </div>
        </div>
        <div id="filter-rows">
    `;

    for (let i = 0; i < activeFilters.length; i++) {
      html += renderFilterRow(i, activeFilters[i]);
    }

    if (activeFilters.length === 0) {
      html += '<div class="text-sm text-muted" style="padding:var(--sp-2) 0;">No filters applied. Click "Add Filter" to add a column filter.</div>';
    }

    html += '</div></div>';
    container.innerHTML = html;

    bindFilterEvents();
  }

  function renderFilterRow(index, filter) {
    const colType = getColumnType(filter.column);
    const operators = colType === 'number' ? OPERATORS.number : OPERATORS.text;
    const needsValue = !['is_null', 'not_null'].includes(filter.operator);
    const needsRange = filter.operator === 'between';
    const validation = validateFilter(filter);
    const hasError = Boolean(validation.error);

    return `
      <div class="filter-row" data-filter-index="${index}">
        <select class="filter-col-select" data-index="${index}" aria-label="Filter column ${index + 1}">
          <option value="">Select column</option>
          ${currentColumns.map(c =>
            `<option value="${TableView.escapeHTML(c.name)}" ${filter.column === c.name ? 'selected' : ''}>${TableView.escapeHTML(c.name)} (${TableView.escapeHTML(c.type || 'ANY')})</option>`
          ).join('')}
        </select>
        <select class="filter-op-select" data-index="${index}" aria-label="Filter operator ${index + 1}">
          ${operators.map(op =>
            `<option value="${TableView.escapeHTML(op.value)}" ${filter.operator === op.value ? 'selected' : ''}>${TableView.escapeHTML(op.label)}</option>`
          ).join('')}
        </select>
        ${needsRange ? `
          <input type="text" inputmode="decimal" class="filter-value-min" data-index="${index}" placeholder="Min" value="${TableView.escapeHTML(filter.valueMin || '')}" aria-label="Minimum value ${index + 1}" ${hasError ? 'aria-invalid="true" style="border-color:var(--clr-error);"' : ''}>
          <input type="text" inputmode="decimal" class="filter-value-max" data-index="${index}" placeholder="Max" value="${TableView.escapeHTML(filter.valueMax || '')}" aria-label="Maximum value ${index + 1}" ${hasError ? 'aria-invalid="true" style="border-color:var(--clr-error);"' : ''}>
        ` : needsValue ? `
          <input type="text" ${colType === 'number' ? 'inputmode="decimal"' : ''} class="filter-value" data-index="${index}" placeholder="${colType === 'number' ? 'Number' : 'Value'}" value="${TableView.escapeHTML(filter.value || '')}" aria-label="Filter value ${index + 1}" ${hasError ? 'aria-invalid="true" style="border-color:var(--clr-error);"' : ''}>
        ` : ''}
        <button type="button" class="btn btn--ghost btn--sm filter-remove-btn" data-index="${index}" title="Remove filter" aria-label="Remove filter ${index + 1}">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px;"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        ${hasError ? `<div class="form-error" data-error-index="${index}" style="flex-basis:100%;margin-top:0;">${TableView.escapeHTML(validation.error)}</div>` : ''}
      </div>
    `;
  }

  function updateRowValidationUI(rowEl, idx) {
    if (!rowEl || !activeFilters[idx]) return;
    const validation = validateFilter(activeFilters[idx]);
    const inputs = rowEl.querySelectorAll('.filter-value, .filter-value-min, .filter-value-max');
    inputs.forEach(inp => {
      if (validation.error) {
        inp.setAttribute('aria-invalid', 'true');
        inp.style.borderColor = 'var(--clr-error)';
      } else {
        inp.removeAttribute('aria-invalid');
        inp.style.borderColor = '';
      }
    });

    let errEl = rowEl.querySelector(`[data-error-index="${idx}"]`);
    if (validation.error) {
      if (!errEl) {
        errEl = document.createElement('div');
        errEl.className = 'form-error';
        errEl.dataset.errorIndex = String(idx);
        errEl.style.flexBasis = '100%';
        errEl.style.marginTop = '0';
        rowEl.appendChild(errEl);
      }
      errEl.textContent = validation.error;
    } else if (errEl) {
      errEl.remove();
    }
  }

  function bindFilterEvents() {
    // Add filter
    const btnAdd = document.getElementById('btn-add-filter');
    if (btnAdd) {
      btnAdd.addEventListener('click', () => {
        const defaultCol = currentColumns[0]?.name || '';
        const defaultOps = getColumnType(defaultCol) === 'number' ? OPERATORS.number : OPERATORS.text;
        activeFilters.push({ column: defaultCol, operator: defaultOps[0].value, value: '', valueMin: '', valueMax: '' });
        refreshPanel();
      });
    }

    // Clear all
    const btnClear = document.getElementById('btn-clear-all-filters');
    if (btnClear) {
      btnClear.addEventListener('click', () => {
        activeFilters = [];
        refreshPanel();
        if (onChangeCallback) onChangeCallback();
      });
    }

    // Column selects
    document.querySelectorAll('.filter-col-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.dataset.index, 10);
        if (!activeFilters[idx]) return;
        activeFilters[idx].column = sel.value;
        const colType = getColumnType(sel.value);
        const ops = colType === 'number' ? OPERATORS.number : OPERATORS.text;
        if (!ops.find(o => o.value === activeFilters[idx].operator)) {
          activeFilters[idx].operator = ops[0].value;
        }
        refreshPanel();
        const nextSel = document.querySelector(`.filter-col-select[data-index="${idx}"]`);
        if (nextSel) nextSel.focus();
        if (onChangeCallback) onChangeCallback();
      });
    });

    // Operator selects (single unified handler)
    document.querySelectorAll('.filter-op-select').forEach(sel => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.dataset.index, 10);
        if (!activeFilters[idx]) return;
        const prevOp = activeFilters[idx].operator;
        activeFilters[idx].operator = sel.value;
        refreshPanel();
        const nextSel = document.querySelector(`.filter-op-select[data-index="${idx}"]`);
        if (nextSel) nextSel.focus();
        if (onChangeCallback && (sel.value === 'is_null' || sel.value === 'not_null' || prevOp === 'is_null' || prevOp === 'not_null' || validateFilter(activeFilters[idx]).valid)) {
          onChangeCallback();
        }
      });
    });

    // Value inputs
    document.querySelectorAll('.filter-value').forEach(inp => {
      let debounce = null;
      inp.addEventListener('input', () => {
        const idx = parseInt(inp.dataset.index, 10);
        if (!activeFilters[idx]) return;
        activeFilters[idx].value = inp.value;
        updateRowValidationUI(inp.closest('.filter-row'), idx);
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          if (onChangeCallback) onChangeCallback();
        }, 400);
      });
    });

    // Range inputs
    document.querySelectorAll('.filter-value-min, .filter-value-max').forEach(inp => {
      let debounce = null;
      inp.addEventListener('input', () => {
        const idx = parseInt(inp.dataset.index, 10);
        if (!activeFilters[idx]) return;
        if (inp.classList.contains('filter-value-min')) {
          activeFilters[idx].valueMin = inp.value;
        } else {
          activeFilters[idx].valueMax = inp.value;
        }
        updateRowValidationUI(inp.closest('.filter-row'), idx);
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          if (onChangeCallback) onChangeCallback();
        }, 400);
      });
    });

    // Remove buttons
    document.querySelectorAll('.filter-remove-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.index, 10);
        if (Number.isNaN(idx) || idx < 0 || idx >= activeFilters.length) return;
        activeFilters.splice(idx, 1);
        refreshPanel();
        if (onChangeCallback) onChangeCallback();
      });
    });
  }

  function refreshPanel() {
    const container = document.getElementById('filter-panel-container');
    if (container && panelVisible) renderPanel(container);
  }

  function getColumnType(colName) {
    const col = currentColumns.find(c => c.name === colName);
    if (!col) return 'text';
    const t = (col.type || '').toUpperCase();
    if (t.includes('INT') || t.includes('REAL') || t.includes('FLOAT') || t.includes('DOUBLE')
        || t.includes('NUMERIC') || t.includes('DECIMAL')) {
      return 'number';
    }
    return 'text';
  }

  function reset() {
    activeFilters = [];
    panelVisible = false;
  }

  return { getActiveFilters, togglePanel, showPanel, hidePanel, reset };
})();
