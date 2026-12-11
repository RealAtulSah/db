/**
 * record-editor.js - Add, Edit, Delete record forms
 */
const RecordEditor = (() => {
  const MAX_EDITABLE_TEXT_LENGTH = 200000;

  /**
   * Show the Add Record form.
   */
  function showAddForm(tableName, columns, onComplete) {
    let bodyHtml = '<form id="add-record-form">';

    for (const col of columns) {
      const colType = col.type || 'ANY';
      const isAutoIncPK = col.primaryKey && colType.toUpperCase().includes('INTEGER');
      const required = col.notNull && col.defaultValue === null && !isAutoIncPK;
      const safeColName = TableView.escapeHTML(col.name);
      const safeColType = TableView.escapeHTML(colType);

      bodyHtml += `
        <div class="form-group">
          <label class="form-label" for="add-field-${col.cid}">
            ${safeColName}
            <span class="form-label__type">${safeColType}</span>
            ${col.primaryKey ? '<span class="form-label__type" style="color:var(--clr-primary);">PK</span>' : ''}
            ${required ? '<span class="form-label__required">*</span>' : ''}
          </label>
          ${isAutoIncPK ? `
            <input type="text" class="form-input form-input--mono" id="add-field-${col.cid}" data-column="${safeColName}" placeholder="Auto-generated (leave empty)" aria-label="${safeColName}">
            <div class="form-hint">Auto-increment primary key. Leave empty to auto-generate.</div>
          ` : `
            <div style="display:flex;gap:var(--sp-2);align-items:center;">
              <input type="text" class="form-input form-input--mono" id="add-field-${col.cid}"
                data-column="${safeColName}"
                ${col.defaultValue !== null ? `placeholder="Default: ${TableView.escapeHTML(String(col.defaultValue))}"` : `placeholder="${col.notNull ? 'Required' : 'NULL if empty'}"`}
                ${required ? 'required' : ''}
                aria-label="${safeColName}">
              ${!col.notNull ? `
                <label class="form-checkbox" style="flex-shrink:0;">
                  <input type="checkbox" class="null-checkbox" data-field="add-field-${col.cid}" aria-label="Set ${safeColName} to NULL">
                  NULL
                </label>
              ` : ''}
            </div>
            ${col.defaultValue !== null ? `<div class="form-hint">Default: ${TableView.escapeHTML(String(col.defaultValue))}</div>` : ''}
          `}
        </div>
      `;
    }

    bodyHtml += '</form>';

    App.showModal({
      title: `Add Record: ${tableName}`,
      icon: 'primary',
      iconSvg: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
      body: bodyHtml,
      size: 'lg',
      buttons: [
        { label: 'Cancel', class: 'btn btn--ghost', close: true },
        {
          label: 'Insert Record', class: 'btn btn--primary', action: () => {
            performInsert(tableName, columns, onComplete);
          }
        }
      ]
    });

    bindNullCheckboxes();
  }

  /**
   * Show the Edit Record form.
   */
  function showEditForm(tableName, columns, rowValues, colNames, onComplete, rowId = null) {
    let bodyHtml = '<form id="edit-record-form">';

    for (let i = 0; i < colNames.length; i++) {
      const col = columns.find(c => c.name === colNames[i]);
      if (!col) continue;

      const val = rowValues[i];
      const isBinary = val instanceof Uint8Array || val instanceof ArrayBuffer;
      const isNull = val === null || val === undefined;
      const rawStr = (!isBinary && !isNull) ? String(val) : '';
      const isOversized = !isBinary && !isNull && rawStr.length > MAX_EDITABLE_TEXT_LENGTH;
      const isMultiline = !isBinary && !isNull && !isOversized && (rawStr.includes('\n') || rawStr.length > 100);
      const safeColName = TableView.escapeHTML(col.name);
      const safeColType = TableView.escapeHTML(col.type || 'ANY');

      let fieldHtml;
      if (isBinary) {
        const byteLen = val instanceof Uint8Array ? val.length : val.byteLength;
        fieldHtml = `<input type="text" class="form-input form-input--mono" id="edit-field-${col.cid}" data-column="${safeColName}" value="${TableView.escapeHTML(`[BLOB ${TableView.formatBytes(byteLen)} - read-only]`)}" disabled aria-label="${safeColName}">`;
      } else if (isOversized) {
        const preview = rawStr.slice(0, 1000) + '\n... [truncated - exceeds 200 KB inline edit limit]';
        fieldHtml = `<textarea class="form-textarea" id="edit-field-${col.cid}" data-column="${safeColName}" disabled aria-label="${safeColName}">${TableView.escapeHTML(preview)}</textarea>`;
      } else if (isMultiline) {
        fieldHtml = `<textarea class="form-textarea" id="edit-field-${col.cid}" data-column="${safeColName}" aria-label="${safeColName}">${TableView.escapeHTML(rawStr)}</textarea>`;
      } else {
        fieldHtml = `<input type="text" class="form-input form-input--mono" id="edit-field-${col.cid}" data-column="${safeColName}" value="${TableView.escapeHTML(rawStr)}" aria-label="${safeColName}">`;
      }

      bodyHtml += `
        <div class="form-group">
          <label class="form-label" for="edit-field-${col.cid}">
            ${safeColName}
            <span class="form-label__type">${safeColType}</span>
            ${col.primaryKey ? '<span class="form-label__type" style="color:var(--clr-primary);">PK</span>' : ''}
          </label>
          <div style="display:flex;gap:var(--sp-2);align-items:flex-start;">
            ${fieldHtml}
            ${!col.notNull && !isBinary && !isOversized ? `
              <label class="form-checkbox" style="flex-shrink:0;padding-top:var(--sp-2);">
                <input type="checkbox" class="null-checkbox" data-field="edit-field-${col.cid}" ${isNull ? 'checked' : ''} aria-label="Set ${safeColName} to NULL">
                NULL
              </label>
            ` : ''}
          </div>
          ${isOversized ? `<div class="form-hint">Value length (${rawStr.length.toLocaleString()} chars) exceeds inline edit limit and will be preserved unchanged.</div>` : ''}
        </div>
      `;
    }

    bodyHtml += '</form>';

    App.showModal({
      title: `Edit Record: ${tableName}`,
      icon: 'primary',
      iconSvg: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
      body: bodyHtml,
      size: 'lg',
      buttons: [
        { label: 'Cancel', class: 'btn btn--ghost', close: true },
        {
          label: 'Save Changes', class: 'btn btn--primary', action: () => {
            performUpdate(tableName, columns, rowValues, colNames, onComplete, rowId);
          }
        }
      ]
    });

    bindNullCheckboxes();
  }

  /**
   * Confirm and delete a record.
   */
  function confirmDelete(tableName, columns, rowValues, colNames, onComplete, rowId = null) {
    const pkColumns = columns.filter(c => c.primaryKey);
    let summary = '';

    if (pkColumns.length > 0) {
      summary = pkColumns.map(pk => {
        const idx = colNames.indexOf(pk.name);
        const val = idx >= 0 ? rowValues[idx] : '?';
        return `${pk.name} = ${formatSummaryValue(val)}`;
      }).join(', ');
    } else if (rowId !== null && rowId !== undefined) {
      const previewCols = colNames.slice(0, 3).map((c, i) => `${c} = ${formatSummaryValue(rowValues[i])}`).join(', ');
      summary = `_rowid_ = ${rowId}${previewCols ? ` (${previewCols})` : ''}`;
    } else {
      summary = colNames.slice(0, 3).map((c, i) => `${c} = ${formatSummaryValue(rowValues[i])}`).join(', ');
    }

    App.showModal({
      title: 'Delete Record',
      icon: 'danger',
      iconSvg: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
      body: `
        <p style="margin-bottom:var(--sp-3);">Are you sure you want to delete this record?</p>
        <div class="schema-block" style="max-height:80px;font-size:var(--fs-xs);">${TableView.escapeHTML(summary)}</div>
        <p style="margin-top:var(--sp-3);color:var(--clr-error);font-size:var(--fs-sm);">This action cannot be undone.</p>
      `,
      size: 'sm',
      buttons: [
        { label: 'Cancel', class: 'btn btn--ghost', close: true },
        {
          label: 'Delete Record', class: 'btn btn--danger', action: () => {
            performDelete(tableName, columns, rowValues, colNames, onComplete, rowId);
            App.closeModal();
          }
        }
      ]
    });
  }

  // --- Internal ---

  function formatSummaryValue(val) {
    if (val === null || val === undefined) return 'NULL';
    if (val instanceof Uint8Array || val instanceof ArrayBuffer) {
      const len = val instanceof Uint8Array ? val.length : val.byteLength;
      return `[BLOB ${TableView.formatBytes(len)}]`;
    }
    const str = String(val);
    return str.length > 100 ? str.slice(0, 100) + '...' : str;
  }

  function setSafeProp(obj, key, value) {
    Object.defineProperty(obj, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true
    });
  }

  function buildWhereClause(columns, rowValues, colNames, rowId) {
    const where = Object.create(null);
    const pkColumns = columns.filter(c => c.primaryKey);

    if (pkColumns.length > 0) {
      for (const pk of pkColumns) {
        const idx = colNames.indexOf(pk.name);
        if (idx >= 0) {
          const val = rowValues[idx];
          if (!(val instanceof Uint8Array) && !(val instanceof ArrayBuffer)) {
            setSafeProp(where, pk.name, val === undefined ? null : val);
          } else if (rowId !== null && rowId !== undefined) {
            setSafeProp(where, '_rowid_', rowId);
            return where;
          }
        }
      }
      if (Object.keys(where).length > 0) return where;
    }

    if (rowId !== null && rowId !== undefined) {
      setSafeProp(where, '_rowid_', rowId);
      return where;
    }

    for (let i = 0; i < colNames.length; i++) {
      const val = rowValues[i];
      if (!(val instanceof Uint8Array) && !(val instanceof ArrayBuffer)) {
        setSafeProp(where, colNames[i], val === undefined ? null : val);
      }
    }

    return where;
  }

  function performInsert(tableName, columns, onComplete) {
    const data = Object.create(null);
    let hasError = false;

    for (const col of columns) {
      const input = document.getElementById(`add-field-${col.cid}`);
      if (!input) continue;

      const nullCheckbox = document.querySelector(`.null-checkbox[data-field="add-field-${col.cid}"]`);
      const isNull = nullCheckbox && nullCheckbox.checked;
      const isEmpty = input.value.trim() === '';

      const isAutoIncPK = col.primaryKey && (col.type || '').toUpperCase().includes('INTEGER');

      if (isAutoIncPK && isEmpty) {
        continue;
      }

      if (isNull) {
        setSafeProp(data, col.name, null);
      } else if (isEmpty) {
        if (col.notNull && col.defaultValue === null && !isAutoIncPK) {
          Notifications.error('Validation error', `${col.name} is required and cannot be empty.`);
          input.focus();
          hasError = true;
          break;
        }
        if (col.defaultValue !== null) {
          continue;
        }
        if (!col.notNull) {
          setSafeProp(data, col.name, null);
        }
      } else {
        setSafeProp(data, col.name, coerceValue(input.value, col.type));
      }
    }

    if (hasError) return;

    if (Object.keys(data).length === 0) {
      Notifications.warning('No data', 'Please fill in at least one field.');
      return;
    }

    try {
      const result = Database.insertRecord(tableName, data);
      Notifications.success('Record inserted', `${result.changes} row${result.changes !== 1 ? 's' : ''} added.`);
      App.closeModal();
      App.updateTopBar();
      App.refreshSidebar();
      if (onComplete) onComplete();
    } catch (e) {
      Notifications.error('Insert failed', e.message);
    }
  }

  function performUpdate(tableName, columns, originalRow, colNames, onComplete, rowId = null) {
    const data = Object.create(null);
    const where = buildWhereClause(columns, originalRow, colNames, rowId);

    if (Object.keys(where).length === 0) {
      Notifications.error('Update failed', 'Cannot uniquely identify this record (no primary key, rowid, or non-BLOB columns).');
      return;
    }

    for (let i = 0; i < colNames.length; i++) {
      const col = columns.find(c => c.name === colNames[i]);
      if (!col) continue;

      const input = document.getElementById(`edit-field-${col.cid}`);
      if (!input || input.disabled) continue;

      const nullCheckbox = document.querySelector(`.null-checkbox[data-field="edit-field-${col.cid}"]`);
      const isNull = nullCheckbox && nullCheckbox.checked;

      if (isNull) {
        setSafeProp(data, col.name, null);
      } else {
        setSafeProp(data, col.name, coerceValue(input.value, col.type));
      }
    }

    if (Object.keys(data).length === 0) {
      Notifications.warning('No changes', 'No editable fields were modified.');
      return;
    }

    try {
      const result = Database.updateRecord(tableName, data, where);
      if (result.changes === 0) {
        Notifications.warning('No rows affected', 'The record may have been modified or deleted by another operation.');
      } else if (result.changes > 1) {
        Notifications.warning('Multiple rows updated', `${result.changes} rows were updated. This may happen when the table has no unique primary key.`);
      } else {
        Notifications.success('Record updated', 'The record has been saved.');
      }
      App.closeModal();
      App.updateTopBar();
      if (onComplete) onComplete();
    } catch (e) {
      Notifications.error('Update failed', e.message);
    }
  }

  function performDelete(tableName, columns, rowValues, colNames, onComplete, rowId = null) {
    const where = buildWhereClause(columns, rowValues, colNames, rowId);

    if (Object.keys(where).length === 0) {
      Notifications.error('Delete failed', 'Cannot uniquely identify this record (no primary key, rowid, or non-BLOB columns).');
      return;
    }

    try {
      const result = Database.deleteRecord(tableName, where);
      Notifications.success('Record deleted', `${result.changes} row${result.changes !== 1 ? 's' : ''} removed.`);
      App.updateTopBar();
      App.refreshSidebar();
      if (onComplete) onComplete();
    } catch (e) {
      Notifications.error('Delete failed', e.message);
    }
  }

  function coerceValue(str, type) {
    const t = (type || '').toUpperCase();
    const trimmed = str.trim();
    if (t.includes('INT')) {
      if (/^-?\d+$/.test(trimmed)) {
        const n = Number(trimmed);
        if (Number.isSafeInteger(n)) return n;
      }
      return str;
    }
    if (t.includes('REAL') || t.includes('FLOAT') || t.includes('DOUBLE') || t.includes('NUMERIC') || t.includes('DECIMAL')) {
      if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        if (Number.isFinite(n)) return n;
      }
      return str;
    }
    return str;
  }

  function bindNullCheckboxes() {
    document.querySelectorAll('.null-checkbox').forEach(cb => {
      cb.addEventListener('change', () => {
        const fieldId = cb.dataset.field;
        const input = document.getElementById(fieldId);
        if (input) {
          if (cb.checked) {
            input.value = '';
            input.disabled = true;
            input.placeholder = 'NULL';
          } else {
            input.disabled = false;
            input.placeholder = '';
          }
        }
      });

      if (cb.checked) {
        const fieldId = cb.dataset.field;
        const input = document.getElementById(fieldId);
        if (input) { input.disabled = true; input.placeholder = 'NULL'; }
      }
    });
  }

  return { showAddForm, showEditForm, confirmDelete };
})();
