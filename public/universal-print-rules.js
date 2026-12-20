/* KQPS universal print policy — test branch only.
 * Applies to Nursery through P7 and all modules that call window.print().
 * Export/import behavior is intentionally unchanged until its rules are specified.
 */
(() => {
  'use strict';
  if (window.__kqpsUniversalPrintRules) return;
  window.__kqpsUniversalPrintRules = true;

  const nativePrint = window.print.bind(window);
  let dialogOpen = false;
  let activeOrientation = 'portrait';

  const policy = {
    portrait: { top: '0.5cm', right: '0.3cm', bottom: '0.5cm', left: '1.5cm' },
    landscape: { top: '0.5cm', right: '2cm', bottom: '0.5cm', left: '2cm' }
  };

  function installPrintStyles(orientation) {
    activeOrientation = orientation;
    document.getElementById('kqps-universal-print-style')?.remove();
    const m = policy[orientation];
    const style = document.createElement('style');
    style.id = 'kqps-universal-print-style';
    style.textContent = `
      @page {
        size: A4 ${orientation};
        margin: ${m.top} ${m.right} ${m.bottom} ${m.left};
      }
      @media print {
        html, body { width: auto !important; height: auto !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .tablewrap { display: block !important; width: 100% !important; max-width: 100% !important; overflow: visible !important; }
        .tablewrap table, #view table, .content table {
          width: 100% !important; max-width: 100% !important; table-layout: auto !important;
          border-collapse: collapse !important;
        }
        .tablewrap th, .tablewrap td, #view th, #view td, .content th, .content td {
          white-space: nowrap !important; overflow: visible !important; text-overflow: clip !important;
          box-sizing: border-box !important;
        }
        button, input[type="file"], .no-print, nav, .side, .hamb { display: none !important; }
        .content { display: block !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; }
      }`;
    document.head.appendChild(style);
  }

  function fitTables() {
    const tables = [...document.querySelectorAll('.tablewrap table, #view table, .content table')];
    for (const table of tables) {
      table.style.maxWidth = '100%';
      table.style.tableLayout = 'auto';
      const cells = [...table.querySelectorAll('th,td')];
      cells.forEach(cell => { cell.style.whiteSpace = 'nowrap'; cell.style.overflow = 'visible'; });
      const parent = table.parentElement;
      const available = Math.max(100, parent?.getBoundingClientRect().width || table.getBoundingClientRect().width);
      let size = parseFloat(getComputedStyle(table).fontSize) || 12;
      const min = 6;
      table.style.fontSize = size + 'px';
      let guard = 0;
      while (table.scrollWidth > available + 1 && size > min && guard++ < 30) {
        size = Math.max(min, size - 0.5);
        table.style.fontSize = size + 'px';
      }
      // Never discard or truncate data. If a very wide table still exceeds the page,
      // retain its columns and let the browser paginate/scale the print output.
    }
  }

  function showOrientationDialog() {
    if (dialogOpen) return;
    dialogOpen = true;
    document.getElementById('kqps-print-orientation-dialog')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'kqps-print-orientation-dialog';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML = `
      <div class="kqps-print-choice">
        <h2>Choose print orientation</h2>
        <p>Select how you want to print this page.</p>
        <div class="kqps-print-actions">
          <button type="button" data-orientation="portrait">Portrait</button>
          <button type="button" data-orientation="landscape">Landscape</button>
        </div>
        <button type="button" class="kqps-print-cancel">Cancel</button>
      </div>`;
    const style = document.createElement('style');
    style.id = 'kqps-print-dialog-style';
    style.textContent = `
      #kqps-print-orientation-dialog { position:fixed; inset:0; z-index:2147483647; display:grid; place-items:center; padding:18px; background:#0b173dcc; }
      #kqps-print-orientation-dialog .kqps-print-choice { width:min(420px,100%); background:#fff; color:#17243b; border-radius:14px; padding:22px; box-shadow:0 12px 45px #0005; font:16px Arial,sans-serif; }
      #kqps-print-orientation-dialog h2 { margin:0 0 8px; font-size:20px; }
      #kqps-print-orientation-dialog p { margin:0 0 18px; color:#59677c; }
      #kqps-print-orientation-dialog .kqps-print-actions { display:flex; gap:10px; }
      #kqps-print-orientation-dialog button { border:0; border-radius:8px; padding:12px 16px; background:#214bd0; color:white; font-weight:700; cursor:pointer; flex:1; }
      #kqps-print-orientation-dialog .kqps-print-cancel { margin-top:10px; background:#e8edf5; color:#23324a; width:100%; }
    `;
    document.head.appendChild(style);
    document.body.appendChild(overlay);
    overlay.querySelectorAll('[data-orientation]').forEach(button => {
      button.addEventListener('click', () => {
        const orientation = button.dataset.orientation;
        overlay.remove();
        style.remove();
        dialogOpen = false;
        installPrintStyles(orientation);
        fitTables();
        // Keep the native print call directly inside this user click handler.
        nativePrint();
      }, { once: true });
    });
    overlay.querySelector('.kqps-print-cancel').addEventListener('click', () => {
      overlay.remove();
      style.remove();
      dialogOpen = false;
    }, { once: true });
  }

  window.print = function kqpsPrintWithOrientationChoice() {
    showOrientationDialog();
  };

  // Re-fit after dynamic reports finish rendering, without altering screen layout.
  window.addEventListener('beforeprint', fitTables);
})();
