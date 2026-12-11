/**
 * app.js - Main application controller
 *
 * Manages navigation, database lifecycle, UI state, large-file loading, and native dialog modal system.
 */
const App = (() => {
  let currentSection = 'welcome';
  let sidebarOpen = false;
  let isOpening = false;

  const LARGE_FILE_WARN_BYTES = 100 * 1024 * 1024;    // 100 MB
  const LARGE_FILE_CONFIRM_BYTES = 300 * 1024 * 1024; // 300 MB

  // SVG icons used throughout the app (decorative: marked aria-hidden="true")
  const ICONS = {
    database: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>`,
    overview: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
    table: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/></svg>`,
    query: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
    search: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    export: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
    info: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    save: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>`,
    upload: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
    menu: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/></svg>`,
    close: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    tableIcon: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px;"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="3" x2="9" y2="21"/></svg>`,
    chevDown: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px;"><polyline points="6 9 12 15 18 9"/></svg>`,
    reset: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>`,
    openFile: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
    warning: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    error: `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`
  };

  /**
   * Escape text and HTML attribute values safely.
   */
  function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function nextPaint() {
    return new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }

  /**
   * Initialize the application.
   */
  async function init() {
    Notifications.init();
    renderShell();
    bindGlobalEvents();
    showSection('welcome');

    // Warn about unsaved changes
    window.addEventListener('beforeunload', (e) => {
      if (Database.isLoaded() && Database.isModified()) {
        e.preventDefault();
        e.returnValue = 'You have unsaved database changes. Are you sure you want to leave?';
      }
    });
  }

  /**
   * Render the main app shell.
   */
  function renderShell() {
    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="app-shell">
        <a href="#main-content" class="skip-link visually-hidden">Skip to main content</a>

        <!-- Top Bar -->
        <header class="topbar">
          <button type="button" class="btn btn--icon topbar__menu-btn" id="btn-toggle-sidebar" aria-label="Toggle sidebar menu" aria-expanded="false" aria-controls="sidebar">${ICONS.menu}</button>
          <div class="topbar__brand">
            <div class="topbar__logo">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#FFD600" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
            </div>
            <div class="topbar__title">DB <span>File</span> Explorer</div>
          </div>

          <div class="topbar__separator" aria-hidden="true"></div>

          <div class="topbar__file-info">
            <span class="topbar__filename" id="topbar-filename" title="No database loaded">No database loaded</span>
            <span class="topbar__filesize" id="topbar-filesize"></span>
            <div class="topbar__status topbar__status--idle" id="topbar-status" role="status">
              <span class="topbar__status-dot" aria-hidden="true"></span>
              <span id="topbar-status-text">Idle</span>
            </div>
          </div>

          <div class="topbar__actions">
            <button type="button" class="btn btn--secondary btn--sm" id="btn-open-db" aria-label="Open database file">
              ${ICONS.openFile}
              Open Database
            </button>
            <button type="button" class="btn btn--secondary btn--sm" id="btn-sample-db" aria-label="Load demo sample database">
              ${ICONS.database}
              Sample DB
            </button>
            <button type="button" class="btn btn--primary btn--sm hidden" id="btn-save-db" aria-label="Download modified database">
              ${ICONS.save}
              Save Database
            </button>
            <button type="button" class="btn btn--secondary btn--sm hidden" id="btn-reset-db" aria-label="Reset to original uploaded state" title="Reset to original uploaded state">
              ${ICONS.reset}
            </button>
          </div>
        </header>

        <!-- Mobile sidebar backdrop -->
        <div class="sidebar-backdrop" id="sidebar-backdrop" aria-hidden="true"></div>

        <!-- Sidebar -->
        <aside class="sidebar" id="sidebar" aria-label="Database navigation">
          <nav class="sidebar__nav" aria-label="Primary">
            <button type="button" class="sidebar__item sidebar__item--active" data-section="overview" aria-current="page">
              ${ICONS.overview}
              <span class="sidebar__item-text">Overview</span>
            </button>
            <button type="button" class="sidebar__item" data-section="tables">
              ${ICONS.table}
              <span class="sidebar__item-text">Tables</span>
              <span class="sidebar__item-badge" id="sidebar-table-count">0</span>
            </button>
            <button type="button" class="sidebar__item" data-section="query">
              ${ICONS.query}
              <span class="sidebar__item-text">SQL Query Editor</span>
            </button>
            <button type="button" class="sidebar__item" data-section="search">
              ${ICONS.search}
              <span class="sidebar__item-text">Search &amp; Filter</span>
            </button>
            <button type="button" class="sidebar__item" data-section="export">
              ${ICONS.export}
              <span class="sidebar__item-text">Export Centre</span>
            </button>
            <button type="button" class="sidebar__item" data-section="dbinfo">
              ${ICONS.info}
              <span class="sidebar__item-text">Database Info</span>
            </button>
          </nav>

          <div class="sidebar__divider" aria-hidden="true"></div>

          <div class="sidebar__section-label" id="sidebar-tables-label" style="display:none;">
            Tables ${ICONS.chevDown}
          </div>
          <div class="sidebar__tables" id="sidebar-tables" role="region" aria-label="Database tables"></div>
        </aside>

        <!-- Main -->
        <main class="main" id="main">
          <div class="main__content" id="main-content" tabindex="-1"></div>
        </main>

        <!-- Status Bar -->
        <footer class="statusbar" id="statusbar">
          <div class="statusbar__item" id="status-table">
            ${ICONS.tableIcon}
            <span id="status-table-text">No table selected</span>
          </div>
          <div class="statusbar__item" id="status-rows" style="display:none;">
            <span id="status-rows-text"></span>
          </div>
          <div class="statusbar__spacer"></div>
          <div class="statusbar__item statusbar__modified" id="status-modified" style="display:none;">
            <span>Unsaved changes</span>
          </div>
          <div class="statusbar__item">
            <span>Developed by <a href="https://atulsah.in" target="_blank" rel="noopener noreferrer" class="statusbar__link">Atul Sah</a></span>
          </div>
        </footer>
      </div>

      <!-- Native modal dialog -->
      <dialog class="modal" id="app-dialog" aria-labelledby="modal-title"></dialog>

      <!-- Hidden file input -->
      <input type="file" id="file-input" accept="${escapeHTML(FormatDetector.getAcceptedExtensions())}" style="display:none;" tabindex="-1" aria-hidden="true">
    `;
  }

  /**
   * Bind global event listeners.
   */
  function bindGlobalEvents() {
    // Sidebar navigation
    document.querySelectorAll('.sidebar__item[data-section]').forEach(item => {
      item.addEventListener('click', () => {
        if (isOpening) {
          Notifications.info('Please wait', 'A database file is currently loading.');
          return;
        }
        const section = item.dataset.section;
        if (!Database.isLoaded() && section !== 'welcome') {
          Notifications.warning('No database', 'Please open a database file first.');
          return;
        }
        showSection(section);
        closeSidebar();
      });
    });

    // Open DB buttons
    document.getElementById('btn-open-db').addEventListener('click', () => triggerFileOpen());
    document.getElementById('file-input').addEventListener('change', handleFileSelect);
    document.getElementById('btn-sample-db').addEventListener('click', handleLoadSampleDB);

    // Save DB
    document.getElementById('btn-save-db').addEventListener('click', downloadModifiedDB);

    // Reset DB
    document.getElementById('btn-reset-db').addEventListener('click', () => {
      const info = Database.getInfo();
      if (info && info.canReset === false) {
        Notifications.warning('Reset unavailable', 'Reset cache is disabled for large files to conserve browser memory.');
        return;
      }
      showModal({
        title: 'Reset Database',
        icon: 'warning',
        iconSvg: ICONS.reset,
        body: '<p>Reset the database to the original uploaded state? All modifications will be lost.</p>',
        size: 'sm',
        buttons: [
          { label: 'Cancel', class: 'btn btn--ghost', close: true },
          {
            label: 'Reset', class: 'btn btn--danger', action: () => {
              try {
                Database.resetToOriginal();
                Notifications.success('Database reset', 'Reverted to original state.');
                updateTopBar();
                refreshSidebar();
                updateStatusBar();
                showSection('overview');
              } catch (e) {
                Notifications.error('Reset failed', e.message);
              }
              closeModal();
            }
          }
        ]
      });
    });

    // Mobile sidebar toggle & backdrop
    document.getElementById('btn-toggle-sidebar').addEventListener('click', toggleSidebar);
    document.getElementById('sidebar-backdrop').addEventListener('click', closeSidebar);

    // Close mobile sidebar on Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebarOpen) {
        closeSidebar(true);
      }
    });

    // Native <dialog> events and light-dismiss fallback
    const dialog = document.getElementById('app-dialog');
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = dialog.open && dialog.getAttribute('closedby') === 'any' && isOutside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && dialog.open && dialog.getAttribute('closedby') === 'any' && isOutside(e)) {
          closeModal();
        }
        pressedOutside = false;
      });
    }

    // Drag-and-drop on main area
    const mainEl = document.getElementById('main');
    mainEl.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        e.stopPropagation();
      }
    });
    mainEl.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        handleFileDrop(e);
      }
    });
  }

  /**
   * Navigate to a section.
   */
  function showSection(section) {
    currentSection = section;

    // Update sidebar active state and aria-current
    document.querySelectorAll('.sidebar__item[data-section]').forEach(item => {
      const isActive = item.dataset.section === section;
      item.classList.toggle('sidebar__item--active', isActive);
      if (isActive) {
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });

    const container = document.getElementById('main-content');

    if (!Database.isLoaded()) {
      renderWelcome(container);
      return;
    }

    switch (section) {
      case 'overview': renderOverview(container); break;
      case 'tables':   renderTablesSection(container); break;
      case 'query':    QueryEditor.render(container); break;
      case 'search':   renderSearchSection(container); break;
      case 'export':   renderExportCentre(container); break;
      case 'dbinfo':   renderDBInfo(container); break;
      default:         renderOverview(container); break;
    }
  }

  // --- Section Renderers ---

  function renderWelcome(container) {
    container.innerHTML = `
      <div class="welcome">
        <div class="welcome__icon">${ICONS.database}</div>
        <h1 class="welcome__title">DB File Explorer</h1>
        <p class="welcome__subtitle">
          Open, inspect, query, edit and export SQLite database files directly in your browser. No installation required. All processing happens locally.
        </p>

        <div class="dropzone" id="dropzone" role="button" tabindex="0" aria-label="Drop database file here or press Enter to browse files">
          <div class="dropzone__icon">${ICONS.upload}</div>
          <div class="dropzone__text">Drop your database file here</div>
          <div class="dropzone__hint">.db, .sqlite, .sqlite3, .sql files supported</div>
          <div class="dropzone__or">or</div>
          <button type="button" class="btn btn--primary" id="btn-browse-files">Browse Files</button>
          <input type="file" id="dropzone-file-input" accept="${escapeHTML(FormatDetector.getAcceptedExtensions())}" style="display:none;" tabindex="-1" aria-hidden="true">
        </div>

        <div style="margin-top:var(--sp-4);display:flex;flex-direction:column;align-items:center;gap:var(--sp-2);">
          <div style="font-size:var(--fs-xs);color:var(--clr-muted);font-weight:var(--fw-medium);">Don't have a database file ready?</div>
          <button type="button" class="btn btn--secondary" id="btn-load-sample" style="color:var(--clr-black);border-color:var(--clr-border);background:var(--clr-white);">
            ${ICONS.database}
            Load Demo E-Commerce Database
          </button>
        </div>

        <p style="margin-top:var(--sp-5);font-size:var(--fs-xs);color:var(--clr-muted);max-width:380px;text-align:center;">
          All operations run entirely in-browser using WebAssembly. No data is sent to any server.
        </p>
        <p style="margin-top:var(--sp-2);font-size:var(--fs-xs);color:var(--clr-muted);text-align:center;">
          Developed by <a href="https://atulsah.in" target="_blank" rel="noopener noreferrer" class="welcome__attribution-link">Atul Sah</a>
        </p>
      </div>
    `;

    // Dropzone events
    const dropzone = document.getElementById('dropzone');
    const dzInput = document.getElementById('dropzone-file-input');
    const btnBrowse = document.getElementById('btn-browse-files');

    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dropzone--active'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dropzone--active'));
    dropzone.addEventListener('drop', (e) => { e.preventDefault(); dropzone.classList.remove('dropzone--active'); handleFileDrop(e); });
    dropzone.addEventListener('click', (e) => { if (e.target !== btnBrowse) dzInput.click(); });
    dropzone.addEventListener('keydown', (e) => {
      if (e.target !== dropzone) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        dzInput.click();
      } else if (e.key === ' ') {
        e.preventDefault();
      }
    });
    dropzone.addEventListener('keyup', (e) => {
      if (e.target === dropzone && e.key === ' ') {
        dzInput.click();
      }
    });

    btnBrowse.addEventListener('click', (e) => { e.stopPropagation(); dzInput.click(); });
    dzInput.addEventListener('change', handleFileSelect);

    const btnSample = document.getElementById('btn-load-sample');
    if (btnSample) {
      btnSample.addEventListener('click', handleLoadSampleDB);
    }
  }

  function renderLoadingView(filename, fileSize) {
    const container = document.getElementById('main-content');
    const sizeText = typeof fileSize === 'number' ? TableView.formatBytes(fileSize) : '';
    container.innerHTML = `
      <div class="welcome">
        <div class="loading-panel" role="region" aria-label="Loading database">
          <progress class="loading-spinner" aria-hidden="true"></progress>
          <div class="loading-panel__file">${escapeHTML(filename)}</div>
          ${sizeText ? `<div class="loading-panel__meta">${escapeHTML(sizeText)}</div>` : ''}
          <progress class="progress-bar" id="load-progress" aria-label="Loading database progress"></progress>
          <div class="loading-panel__stage">
            <span id="load-stage">Preparing file...</span>
            <span id="load-percent"></span>
          </div>
        </div>
      </div>
    `;
  }

  function updateLoadingProgress(progress) {
    if (!progress) return;
    const progressEl = document.getElementById('load-progress');
    const stageEl = document.getElementById('load-stage');
    const percentEl = document.getElementById('load-percent');

    if (stageEl && progress.message) {
      stageEl.textContent = progress.message;
    }

    if (progressEl) {
      if (typeof progress.percent === 'number' && Number.isFinite(progress.percent)) {
        const clamped = Math.max(0, Math.min(100, Math.round(progress.percent)));
        progressEl.max = 100;
        progressEl.value = clamped;
        if (percentEl) percentEl.textContent = `${clamped}%`;
        setTopBarStatus('loading', `Loading ${clamped}%`);
      } else {
        progressEl.removeAttribute('value');
        if (percentEl) percentEl.textContent = '';
      }
    }
  }

  function renderOverview(container) {
    const info = Database.getInfo();
    const tables = Database.getTables();
    const views = Database.getViews();
    const indexes = Database.getIndexes();

    // Get counts for each table (up to 50 tables, lazy for large DBs)
    const tableCounts = [];
    for (const t of tables) {
      try {
        const count = tables.length <= 50 ? Database.getRowCount(t) : null;
        const cols = Database.getTableInfo(t);
        tableCounts.push({ name: t, columns: cols.length, rows: count });
      } catch (_) {
        tableCounts.push({ name: t, columns: '?', rows: null });
      }
    }

    container.innerHTML = `
      <div class="section-header">
        <div class="section-header__icon section-header__icon--dark">${ICONS.overview}</div>
        <div>
          <h1 class="section-header__title">Database Overview</h1>
          <div class="section-header__subtitle">${escapeHTML(info.filename)}</div>
        </div>
      </div>

      <div class="dashboard-grid">
        <div class="dash-card dash-card--accent">
          <div class="dash-card__label">Format</div>
          <div class="dash-card__value">${escapeHTML(info.format)}</div>
        </div>
        <div class="dash-card dash-card--accent">
          <div class="dash-card__label">File Size</div>
          <div class="dash-card__value">${escapeHTML(TableView.formatBytes(info.fileSize))}</div>
        </div>
        <div class="dash-card dash-card--accent">
          <div class="dash-card__label">Tables</div>
          <div class="dash-card__value">${tables.length}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card__label">Views</div>
          <div class="dash-card__value">${views.length}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card__label">Indexes</div>
          <div class="dash-card__value">${indexes.length}</div>
        </div>
        <div class="dash-card">
          <div class="dash-card__label">Status</div>
          <div class="dash-card__value" style="font-size:var(--fs-md);color:${info.modified ? 'var(--clr-warning)' : 'var(--clr-success)'};">${info.modified ? 'Modified' : 'Unmodified'}</div>
        </div>
      </div>

      ${info.canReset === false ? `
        <div class="form-hint mb-4" role="note">
          Reset cache is disabled for this large file to conserve browser memory. Download a modified copy via Save Database or Export Centre.
        </div>
      ` : ''}

      ${tables.length > 0 ? `
        <div class="section-header" style="margin-top:var(--sp-6);">
          <div class="section-header__icon">${ICONS.table}</div>
          <div><h2 class="section-header__title">Tables</h2></div>
        </div>

        <div class="table-list">
          <div class="table-list__header">
            <div>Name</div>
            <div style="text-align:center;">Columns</div>
            <div style="text-align:center;">Rows</div>
            <div style="text-align:center;">Action</div>
          </div>
          ${tableCounts.map(t => `
            <div class="table-list__row" data-table-name="${escapeHTML(t.name)}">
              <div class="table-list__name">${escapeHTML(t.name)}</div>
              <div class="table-list__cols">${escapeHTML(t.columns)}</div>
              <div class="table-list__rows">${t.rows !== null ? t.rows.toLocaleString() : '-'}</div>
              <div class="table-list__action">
                <button type="button" class="btn btn--ghost btn--sm" data-open-table="${escapeHTML(t.name)}" aria-label="Open table ${escapeHTML(t.name)}">Open</button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="empty-state" style="margin-top:var(--sp-6);">
          <div class="empty-state__icon">${ICONS.table}</div>
          <div class="empty-state__title">No user tables</div>
          <div class="empty-state__text">This database does not contain any user tables.</div>
        </div>
      `}
    `;

    // Bind table open buttons
    document.querySelectorAll('[data-open-table]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openTable(btn.dataset.openTable);
      });
    });

    document.querySelectorAll('.table-list__row[data-table-name]').forEach(row => {
      row.addEventListener('click', () => openTable(row.dataset.tableName));
    });
  }

  function renderTablesSection(container) {
    const tables = Database.getTables();
    if (tables.length === 0) {
      container.innerHTML = `
        <div class="section-header">
          <div class="section-header__icon section-header__icon--dark">${ICONS.table}</div>
          <div><h1 class="section-header__title">Tables</h1></div>
        </div>
        <div class="empty-state">
          <div class="empty-state__icon">${ICONS.table}</div>
          <div class="empty-state__title">No tables</div>
          <div class="empty-state__text">This database has no user tables.</div>
        </div>
      `;
      return;
    }

    if (TableView.getCurrentTable() && tables.includes(TableView.getCurrentTable())) {
      TableView.refresh({ forceFullRender: true });
    } else {
      openTable(tables[0]);
    }
  }

  function renderSearchSection(container) {
    const tables = Database.getTables();
    if (tables.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon">${ICONS.search}</div>
          <div class="empty-state__title">No tables available</div>
          <div class="empty-state__text">Open a database with tables to use search and filter.</div>
        </div>
      `;
      return;
    }

    const currentTable = (TableView.getCurrentTable() && tables.includes(TableView.getCurrentTable()))
      ? TableView.getCurrentTable()
      : tables[0];

    container.innerHTML = `
      <div class="section-header">
        <div class="section-header__icon section-header__icon--dark">${ICONS.search}</div>
        <div>
          <h1 class="section-header__title">Search &amp; Filter</h1>
          <div class="section-header__subtitle">Search and filter records across tables</div>
        </div>
      </div>

      <div class="form-group" style="max-width:300px;margin-bottom:var(--sp-4);">
        <label class="form-label" for="search-table-select">Select Table</label>
        <select class="form-select" id="search-table-select">
          ${tables.map(t => `<option value="${escapeHTML(t)}" ${t === currentTable ? 'selected' : ''}>${escapeHTML(t)}</option>`).join('')}
        </select>
      </div>
      <div id="search-table-container"></div>
    `;

    const tableContainer = document.getElementById('search-table-container');
    TableView.loadTable(currentTable, { container: tableContainer });

    document.getElementById('search-table-select').addEventListener('change', (e) => {
      SearchFilter.reset();
      TableView.loadTable(e.target.value, { container: tableContainer });
      refreshSidebar();
    });
  }

  function renderExportCentre(container) {
    const tables = Database.getTables();
    const info = Database.getInfo();

    container.innerHTML = `
      <div class="section-header">
        <div class="section-header__icon section-header__icon--dark">${ICONS.export}</div>
        <div>
          <h1 class="section-header__title">Export Centre</h1>
          <div class="section-header__subtitle">Export tables and query results in multiple formats</div>
        </div>
      </div>

      <div class="export-grid">
        <div class="export-card">
          <div class="export-card__icon export-card__icon--csv">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          </div>
          <div class="export-card__title">CSV Export</div>
          <div class="export-card__desc">Comma-separated values with proper quoting, formula safety, and UTF-8 BOM for spreadsheet compatibility.</div>
          <div class="export-card__options">
            <div class="form-group" style="margin-bottom:var(--sp-2);">
              <label class="visually-hidden" for="csv-table-select">Table to export as CSV</label>
              <select class="form-select" id="csv-table-select">
                ${tables.map(t => `<option value="${escapeHTML(t)}">${escapeHTML(t)}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-export-csv" ${tables.length === 0 ? 'disabled' : ''}>Export CSV</button>
          </div>
        </div>

        <div class="export-card">
          <div class="export-card__icon export-card__icon--json">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          </div>
          <div class="export-card__title">JSON Export</div>
          <div class="export-card__desc">Pretty-printed JSON array with proper type preservation and NULL handling.</div>
          <div class="export-card__options">
            <div class="form-group" style="margin-bottom:var(--sp-2);">
              <label class="visually-hidden" for="json-table-select">Table to export as JSON</label>
              <select class="form-select" id="json-table-select">
                ${tables.map(t => `<option value="${escapeHTML(t)}">${escapeHTML(t)}</option>`).join('')}
              </select>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-export-json" ${tables.length === 0 ? 'disabled' : ''}>Export JSON</button>
          </div>
        </div>

        <div class="export-card">
          <div class="export-card__icon export-card__icon--xlsx">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          </div>
          <div class="export-card__title">Excel Export</div>
          <div class="export-card__desc">Professional .xlsx workbook with styled headers, auto-width columns, frozen rows, and filters.</div>
          <div class="export-card__options">
            <div class="form-group" style="margin-bottom:var(--sp-2);">
              <label class="visually-hidden" for="xlsx-table-select">Table to export as Excel</label>
              <select class="form-select" id="xlsx-table-select">
                <option value="__all__">All tables (multi-sheet)</option>
                ${tables.map(t => `<option value="${escapeHTML(t)}">${escapeHTML(t)}</option>`).join('')}
              </select>
            </div>
            <label class="form-checkbox" style="font-size:var(--fs-xs);margin-bottom:var(--sp-2);">
              <input type="checkbox" id="xlsx-include-summary" checked> Include summary sheet
            </label>
            <button type="button" class="btn btn--primary btn--sm" id="btn-export-xlsx" ${tables.length === 0 ? 'disabled' : ''}>Export Excel</button>
          </div>
        </div>

        <div class="export-card">
          <div class="export-card__icon export-card__icon--db">
            ${ICONS.database}
          </div>
          <div class="export-card__title">Database Download</div>
          <div class="export-card__desc">Download the current in-memory database as a new .db file. The original file remains unchanged.</div>
          <div class="export-card__options">
            <div class="text-xs text-muted" style="margin-bottom:var(--sp-2);">
              Status: ${info.modified ? '<span style="color:var(--clr-warning);">Modified</span>' : '<span style="color:var(--clr-success);">Unmodified</span>'}
            </div>
            <button type="button" class="btn btn--ghost btn--sm" id="btn-download-db">Download .db File</button>
          </div>
        </div>
      </div>
    `;

    // Bind export buttons
    document.getElementById('btn-export-csv').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const table = document.getElementById('csv-table-select').value;
      btn.disabled = true;
      try {
        if (typeof ExportManager.exportTableCSV === 'function') {
          await ExportManager.exportTableCSV(table, {}, `${table}_export`);
        } else {
          const data = Database.getAllTableData(table);
          ExportManager.exportCSV(data, `${table}_export`);
        }
        Notifications.success('CSV exported', `${table} exported successfully.`);
      } catch (err) {
        Notifications.error('Export failed', err.message);
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('btn-export-json').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const table = document.getElementById('json-table-select').value;
      btn.disabled = true;
      try {
        if (typeof ExportManager.exportTableJSON === 'function') {
          await ExportManager.exportTableJSON(table, {}, `${table}_export`);
        } else {
          const data = Database.getAllTableData(table);
          ExportManager.exportJSON(data, `${table}_export`);
        }
        Notifications.success('JSON exported', `${table} exported successfully.`);
      } catch (err) {
        Notifications.error('Export failed', err.message);
      } finally {
        btn.disabled = false;
      }
    });

    document.getElementById('btn-export-xlsx').addEventListener('click', () => {
      const selected = document.getElementById('xlsx-table-select').value;
      const includeSummary = document.getElementById('xlsx-include-summary').checked;

      try {
        if (selected === '__all__') {
          const tableDataList = tables.map(t => ({
            name: t,
            data: Database.getAllTableData(t)
          }));
          ExportManager.exportMultiTableExcel(tableDataList, `${info.filename}_export`, { includeSummary });
          Notifications.success('Excel exported', `${tables.length} tables exported to workbook.`);
        } else {
          const data = Database.getAllTableData(selected);
          ExportManager.exportExcel(data, selected, `${selected}_export`);
          Notifications.success('Excel exported', `${selected} exported successfully.`);
        }
      } catch (e) { Notifications.error('Export failed', e.message); }
    });

    document.getElementById('btn-download-db').addEventListener('click', downloadModifiedDB);
  }

  function renderDBInfo(container) {
    const info = Database.getInfo();
    const schema = Database.getFullSchema();
    const tables = Database.getTables();
    const views = Database.getViews();
    const indexes = Database.getIndexes();

    container.innerHTML = `
      <div class="section-header">
        <div class="section-header__icon section-header__icon--dark">${ICONS.info}</div>
        <div>
          <h1 class="section-header__title">Database Information</h1>
          <div class="section-header__subtitle">Detailed information about the loaded database</div>
        </div>
      </div>

      <div class="db-info">
        <div class="db-info__section">
          <h2 class="db-info__section-title">General</h2>
          <div class="db-info__row"><div class="db-info__label">Filename</div><div class="db-info__value">${escapeHTML(info.filename)}</div></div>
          <div class="db-info__row"><div class="db-info__label">Format</div><div class="db-info__value">${escapeHTML(info.format)}</div></div>
          <div class="db-info__row"><div class="db-info__label">File Size</div><div class="db-info__value">${escapeHTML(TableView.formatBytes(info.fileSize))}</div></div>
          <div class="db-info__row"><div class="db-info__label">Status</div><div class="db-info__value" style="color:${info.modified ? 'var(--clr-warning)' : 'var(--clr-success)'};">${info.modified ? 'Modified' : 'Unmodified'}</div></div>
          <div class="db-info__row"><div class="db-info__label">Original Reset</div><div class="db-info__value">${info.canReset === false ? 'Disabled (large file memory mode)' : 'Available'}</div></div>
        </div>

        <div class="db-info__section">
          <h2 class="db-info__section-title">Objects</h2>
          <div class="db-info__row"><div class="db-info__label">User Tables</div><div class="db-info__value">${tables.length}</div></div>
          <div class="db-info__row"><div class="db-info__label">Views</div><div class="db-info__value">${views.length}</div></div>
          <div class="db-info__row"><div class="db-info__label">Indexes</div><div class="db-info__value">${indexes.length}</div></div>
          ${tables.length > 0 ? `
            <div class="db-info__row"><div class="db-info__label">Table Names</div><div class="db-info__value">${tables.map(t => escapeHTML(t)).join(', ')}</div></div>
          ` : ''}
          ${views.length > 0 ? `
            <div class="db-info__row"><div class="db-info__label">View Names</div><div class="db-info__value">${views.map(v => escapeHTML(v)).join(', ')}</div></div>
          ` : ''}
        </div>

        <div class="db-info__section">
          <h2 class="db-info__section-title">Full Schema</h2>
          <div class="schema-block">${escapeHTML(schema || 'No schema available.')}</div>
        </div>
      </div>
    `;
  }

  // --- File Handling ---

  function triggerFileOpen() {
    if (isOpening) {
      Notifications.info('Please wait', 'A database file is currently loading.');
      return;
    }

    if (Database.isLoaded() && Database.isModified()) {
      showModal({
        title: 'Unsaved Changes',
        icon: 'warning',
        iconSvg: ICONS.warning,
        body: '<p>Opening a new file will discard your current unsaved changes. Are you sure?</p>',
        size: 'sm',
        buttons: [
          { label: 'Cancel', class: 'btn btn--ghost', close: true },
          {
            label: 'Open New File', class: 'btn btn--primary', action: () => {
              closeModal();
              document.getElementById('file-input').click();
            }
          }
        ]
      });
    } else {
      document.getElementById('file-input').click();
    }
  }

  function handleFileSelect(e) {
    const file = e.target.files[0];
    if (file) prepareAndOpenFile(file);
    e.target.value = ''; // Reset so same file can be reselected
  }

  function handleFileDrop(e) {
    if (isOpening) {
      Notifications.info('Please wait', 'A database file is currently loading.');
      return;
    }

    const file = e.dataTransfer.files[0];
    if (!file) return;

    if (Database.isLoaded() && Database.isModified()) {
      showModal({
        title: 'Unsaved Changes',
        icon: 'warning',
        iconSvg: ICONS.warning,
        body: '<p>Opening a new file will discard your current unsaved changes. Are you sure?</p>',
        size: 'sm',
        buttons: [
          { label: 'Cancel', class: 'btn btn--ghost', close: true },
          { label: 'Open New File', class: 'btn btn--primary', action: () => { closeModal(); prepareAndOpenFile(file); } }
        ]
      });
    } else {
      prepareAndOpenFile(file);
    }
  }

  function prepareAndOpenFile(file) {
    if (file.size === 0) {
      Notifications.error('Empty file', 'The selected file is empty (0 bytes).');
      return;
    }

    if (file.size > LARGE_FILE_CONFIRM_BYTES) {
      const formattedSize = TableView.formatBytes(file.size);
      showModal({
        title: 'Large File Warning',
        icon: 'warning',
        iconSvg: ICONS.warning,
        body: `<p><strong>${escapeHTML(file.name)}</strong> is ${escapeHTML(formattedSize)}. Loading very large databases in browser WebAssembly memory may be slow or hit browser memory limits.</p><p style="margin-top:var(--sp-2);">Do you want to continue loading this file?</p>`,
        size: 'sm',
        buttons: [
          { label: 'Cancel', class: 'btn btn--ghost', close: true },
          {
            label: 'Continue Loading',
            class: 'btn btn--primary',
            action: () => {
              closeModal();
              openFile(file);
            }
          }
        ]
      });
      return;
    }

    if (file.size > LARGE_FILE_WARN_BYTES) {
      Notifications.warning('Large file', `${file.name} (${TableView.formatBytes(file.size)}) is large and may take a moment to load.`);
    }

    openFile(file);
  }

  function setOpeningControlsDisabled(disabled) {
    const btnOpen = document.getElementById('btn-open-db');
    const btnSample = document.getElementById('btn-sample-db');
    if (btnOpen) btnOpen.disabled = disabled;
    if (btnSample) btnSample.disabled = disabled;
  }

  async function openFile(file) {
    if (isOpening) return;
    isOpening = true;
    setOpeningControlsDisabled(true);
    setTopBarStatus('loading', 'Loading...');
    renderLoadingView(file.name, file.size);

    try {
      await nextPaint();

      const info = await Database.open(file, file.name, {
        onProgress: (progress) => {
          updateLoadingProgress(progress);
        }
      });

      Notifications.success('Database opened', `${file.name} loaded successfully.`);

      updateTopBar();
      refreshSidebar();
      SearchFilter.reset();
      showSection('overview');
    } catch (e) {
      Database.close();
      updateTopBar();
      refreshSidebar();
      updateStatusBar();
      setTopBarStatus('error', 'Error');

      const rawMessage = (e && e.message) ? e.message : 'An unexpected error occurred while opening the file.';
      const isMemoryError = e instanceof RangeError || /memory|out of bounds|allocation|oom/i.test(rawMessage);
      const recoveryHint = isMemoryError
        ? 'The file may exceed available browser WebAssembly memory. Try closing other tabs or exporting a smaller subset first.'
        : 'Verify that the file is a valid SQLite database or SQL dump and is not corrupted or encrypted.';

      Notifications.error('Failed to open database', rawMessage);

      const container = document.getElementById('main-content');
      container.innerHTML = `
        <div class="welcome">
          <div class="welcome__icon" style="background:var(--clr-error);">
            ${ICONS.error}
          </div>
          <h1 class="welcome__title">Unable to open file</h1>
          <p class="welcome__subtitle" style="margin-bottom:var(--sp-3);">${escapeHTML(rawMessage)}</p>
          <p style="font-size:var(--fs-xs);color:var(--clr-muted);max-width:440px;margin-bottom:var(--sp-6);">${escapeHTML(recoveryHint)}</p>
          <div class="welcome__actions">
            <button type="button" class="btn btn--primary" id="btn-retry-open">Try Another File</button>
            <button type="button" class="btn btn--ghost" id="btn-error-sample-db">Load Demo Sample DB</button>
            <button type="button" class="btn btn--ghost" id="btn-error-home">Back to Home</button>
          </div>
        </div>
      `;

      document.getElementById('btn-retry-open').addEventListener('click', () => triggerFileOpen());
      document.getElementById('btn-error-sample-db').addEventListener('click', () => handleLoadSampleDB());
      document.getElementById('btn-error-home').addEventListener('click', () => {
        setTopBarStatus('idle', 'Idle');
        showSection('welcome');
      });
    } finally {
      isOpening = false;
      setOpeningControlsDisabled(false);
    }
  }

  async function loadSampleDB() {
    if (isOpening) return;
    isOpening = true;
    setOpeningControlsDisabled(true);
    setTopBarStatus('loading', 'Generating sample DB...');
    renderLoadingView('Sample E-Commerce Database');

    try {
      await nextPaint();
      await Database.loadSampleDatabase();
      Notifications.success('Demo Database Loaded', 'Sample e-commerce database with 5 tables and 1 view loaded.');
      updateTopBar();
      refreshSidebar();
      SearchFilter.reset();
      showSection('overview');
    } catch (e) {
      updateTopBar();
      refreshSidebar();
      updateStatusBar();
      setTopBarStatus('error', 'Error');
      Notifications.error('Failed to load sample database', e.message);
      showSection('welcome');
    } finally {
      isOpening = false;
      setOpeningControlsDisabled(false);
    }
  }

  function handleLoadSampleDB() {
    if (isOpening) {
      Notifications.info('Please wait', 'A database file is currently loading.');
      return;
    }

    if (Database.isLoaded() && Database.isModified()) {
      showModal({
        title: 'Unsaved Changes',
        icon: 'warning',
        iconSvg: ICONS.save,
        body: '<p>You have unsaved changes in the current database. Loading the demo database will discard them. Do you wish to proceed?</p>',
        size: 'sm',
        buttons: [
          { label: 'Cancel', class: 'btn btn--ghost', close: true },
          { label: 'Load Demo DB', class: 'btn btn--primary', action: () => { closeModal(); loadSampleDB(); } }
        ]
      });
    } else {
      loadSampleDB();
    }
  }

  function downloadModifiedDB() {
    if (!Database.isLoaded()) {
      Notifications.warning('No database', 'No database is loaded.');
      return;
    }

    try {
      const bytes = Database.exportDatabase();
      const info = Database.getInfo();
      ExportManager.downloadDatabase(bytes, info.filename);
      Notifications.success('Database saved', 'Modified database downloaded successfully.');
    } catch (e) {
      Notifications.error('Save failed', e.message);
    }
  }

  // --- UI State Updates ---

  function updateTopBar() {
    const info = Database.getInfo();
    const filenameEl = document.getElementById('topbar-filename');
    const filesizeEl = document.getElementById('topbar-filesize');

    if (!info) {
      filenameEl.textContent = 'No database loaded';
      filenameEl.title = 'No database loaded';
      filesizeEl.textContent = '';
      setTopBarStatus('idle', 'Idle');
      document.getElementById('btn-save-db').classList.add('hidden');
      document.getElementById('btn-reset-db').classList.add('hidden');
      return;
    }

    filenameEl.textContent = info.filename;
    filenameEl.title = info.filename;
    filesizeEl.textContent = TableView.formatBytes(info.fileSize);

    if (info.modified) {
      setTopBarStatus('modified', 'Unsaved changes');
    } else {
      setTopBarStatus('ready', 'Database ready');
    }

    document.getElementById('btn-save-db').classList.remove('hidden');
    document.getElementById('btn-reset-db').classList.toggle('hidden', !info.modified || info.canReset === false);
  }

  function setTopBarStatus(type, text) {
    const allowed = ['idle', 'loading', 'ready', 'modified', 'error'];
    const safeType = allowed.includes(type) ? type : 'idle';
    const statusEl = document.getElementById('topbar-status');
    statusEl.className = `topbar__status topbar__status--${safeType}`;
    document.getElementById('topbar-status-text').textContent = text;
  }

  function refreshSidebar() {
    if (!Database.isLoaded()) {
      document.getElementById('sidebar-table-count').textContent = '0';
      document.getElementById('sidebar-tables-label').style.display = 'none';
      document.getElementById('sidebar-tables').innerHTML = '';
      return;
    }

    const tables = Database.getTables();
    document.getElementById('sidebar-table-count').textContent = tables.length;

    if (tables.length > 0) {
      document.getElementById('sidebar-tables-label').style.display = '';
      const currentTable = TableView.getCurrentTable();
      document.getElementById('sidebar-tables').innerHTML = tables.map(t => {
        let count = '';
        try {
          if (tables.length <= 50) {
            count = Database.getRowCount(t).toLocaleString();
          }
        } catch (_) {}
        const isCurrent = t === currentTable;
        return `
          <button type="button" class="sidebar__table-item ${isCurrent ? 'sidebar__table-item--active' : ''}" data-sidebar-table="${escapeHTML(t)}" ${isCurrent ? 'aria-current="true"' : ''} title="${escapeHTML(t)}">
            ${ICONS.tableIcon}
            <span class="sidebar__table-name">${escapeHTML(t)}</span>
            ${count ? `<span class="sidebar__table-count">${count}</span>` : ''}
          </button>
        `;
      }).join('');

      document.querySelectorAll('[data-sidebar-table]').forEach(el => {
        el.addEventListener('click', () => {
          openTable(el.dataset.sidebarTable);
          closeSidebar();
        });
      });
    } else {
      document.getElementById('sidebar-tables-label').style.display = 'none';
      document.getElementById('sidebar-tables').innerHTML = '';
    }
  }

  function updateStatusBar() {
    const table = TableView.getCurrentTable();
    if (Database.isLoaded() && table) {
      document.getElementById('status-table-text').textContent = table;
      const total = TableView.getTotalRows();
      document.getElementById('status-rows').style.display = '';
      document.getElementById('status-rows-text').textContent = `${total.toLocaleString()} rows`;
    } else {
      document.getElementById('status-table-text').textContent = 'No table selected';
      document.getElementById('status-rows').style.display = 'none';
    }

    document.getElementById('status-modified').style.display = (Database.isLoaded() && Database.isModified()) ? '' : 'none';
  }

  function openTable(tableName) {
    currentSection = 'tables';
    document.querySelectorAll('.sidebar__item[data-section]').forEach(item => {
      const isActive = item.dataset.section === 'tables';
      item.classList.toggle('sidebar__item--active', isActive);
      if (isActive) {
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });
    SearchFilter.reset();
    TableView.loadTable(tableName);
    refreshSidebar();
  }

  // --- Sidebar ---
  function toggleSidebar() {
    sidebarOpen = !sidebarOpen;
    document.getElementById('sidebar').classList.toggle('sidebar--open', sidebarOpen);
    document.getElementById('sidebar-backdrop').classList.toggle('sidebar-backdrop--visible', sidebarOpen);
    document.getElementById('btn-toggle-sidebar').setAttribute('aria-expanded', sidebarOpen ? 'true' : 'false');
  }

  function closeSidebar(returnFocus = false) {
    if (!sidebarOpen) return;
    sidebarOpen = false;
    document.getElementById('sidebar').classList.remove('sidebar--open');
    document.getElementById('sidebar-backdrop').classList.remove('sidebar-backdrop--visible');
    const toggleBtn = document.getElementById('btn-toggle-sidebar');
    toggleBtn.setAttribute('aria-expanded', 'false');
    if (returnFocus) toggleBtn.focus();
  }

  // --- Native <dialog> Modal System ---

  function showModal({ title, icon, iconSvg, body, size, buttons = [], closedBy }) {
    const dialog = document.getElementById('app-dialog');
    if (!dialog) return;

    if (dialog.open) {
      dialog.close();
      dialog.returnValue = '';
    }

    let sizeClass = '';
    if (size === 'lg') sizeClass = 'modal--lg';
    if (size === 'sm') sizeClass = 'modal--sm';

    const iconClass = icon === 'danger' ? 'modal__header-icon--danger' :
                      icon === 'warning' ? 'modal__header-icon--warning' :
                      'modal__header-icon--primary';

    const hasForm = typeof body === 'string' && body.includes('<form');
    const dismissMode = (closedBy === 'any' || closedBy === 'closerequest' || closedBy === 'none')
      ? closedBy
      : (hasForm ? 'closerequest' : 'any');

    dialog.className = sizeClass ? `modal ${sizeClass}` : 'modal';
    dialog.setAttribute('closedby', dismissMode);
    dialog.textContent = '';

    // Header
    const header = document.createElement('div');
    header.className = 'modal__header';

    if (iconSvg) {
      const iconWrap = document.createElement('div');
      iconWrap.className = `modal__header-icon ${iconClass}`;
      iconWrap.innerHTML = iconSvg;
      header.appendChild(iconWrap);
    }

    const titleEl = document.createElement('h1');
    titleEl.className = 'modal__title';
    titleEl.id = 'modal-title';
    titleEl.textContent = title != null ? String(title) : '';
    header.appendChild(titleEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'modal__close';
    closeBtn.id = 'modal-close-btn';
    closeBtn.setAttribute('aria-label', 'Close dialog');
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener('click', closeModal);
    header.appendChild(closeBtn);

    // Body
    const bodyEl = document.createElement('div');
    bodyEl.className = 'modal__body';
    bodyEl.innerHTML = body || '';

    dialog.appendChild(header);
    dialog.appendChild(bodyEl);

    // Footer
    const btnElements = [];
    if (buttons.length > 0) {
      const footer = document.createElement('div');
      footer.className = 'modal__footer';

      buttons.forEach((b, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = typeof b.class === 'string' ? b.class : 'btn btn--ghost';
        btn.id = `modal-btn-${i}`;
        btn.textContent = b.label != null ? String(b.label) : '';
        if (b.autofocus) btn.autofocus = true;
        btn.addEventListener('click', () => {
          if (b.action) b.action();
          if (b.close) closeModal();
        });
        footer.appendChild(btn);
        btnElements.push({ btn, def: b });
      });

      dialog.appendChild(footer);
    }

    // Apply autofocus according to dialog guidance:
    // - First enabled input in forms, or
    // - Safe Cancel button on destructive/warning confirmations
    if (!dialog.querySelector('[autofocus]')) {
      const firstInput = bodyEl.querySelector('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])');
      if (firstInput) {
        firstInput.autofocus = true;
      } else if ((icon === 'danger' || icon === 'warning') && btnElements.length > 0) {
        const safeBtn = btnElements.find(x => x.def.close || /cancel/i.test(String(x.def.label))) || btnElements[0];
        safeBtn.btn.autofocus = true;
      } else if (btnElements.length > 0) {
        btnElements[0].btn.autofocus = true;
      } else {
        closeBtn.autofocus = true;
      }
    }

    dialog.showModal();
    Notifications.syncTopLayer();
  }

  function closeModal() {
    const dialog = document.getElementById('app-dialog');
    if (dialog && dialog.open) {
      dialog.close();
      dialog.returnValue = '';
    }
  }

  return {
    init, showSection, showModal, closeModal,
    updateTopBar, refreshSidebar, updateStatusBar,
    openTable, triggerFileOpen, downloadModifiedDB,
    setTopBarStatus, escapeHTML
  };
})();

// Bootstrap application without inline scripts (CSP compatible)
document.addEventListener('DOMContentLoaded', async () => {
  try {
    if (typeof initSqlJs === 'function') {
      initSqlJs_loader = initSqlJs;
    }
    await App.init();
  } catch (e) {
    console.error('Failed to initialise DB File Explorer:', e);
    const appEl = document.getElementById('app');
    if (appEl) {
      appEl.textContent = '';
      const wrap = document.createElement('div');
      wrap.className = 'loader loader--fullscreen';
      const heading = document.createElement('h1');
      heading.style.fontSize = '1.5rem';
      heading.textContent = 'Failed to initialise';
      const msg = document.createElement('p');
      msg.style.color = '#6B7280';
      msg.style.maxWidth = '420px';
      msg.style.textAlign = 'center';
      msg.textContent = (e && e.message) ? e.message : 'An unexpected error occurred. Please check the console for details.';
      const hint = document.createElement('p');
      hint.style.color = '#6B7280';
      hint.style.fontSize = '0.75rem';
      hint.textContent = 'Ensure that sql-wasm.js and sql-wasm.wasm are present in the lib/ directory.';
      wrap.append(heading, msg, hint);
      appEl.appendChild(wrap);
    }
  }
});
