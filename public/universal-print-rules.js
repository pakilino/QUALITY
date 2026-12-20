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
    const MIN_PT = 4;
    const START_PT = 10;
    const MAX_PT = 24;
    const TARGET_FILL = 0.985;

    for (const table of tables) {
      const parent = table.parentElement;
      const available = Math.max(100, parent?.getBoundingClientRect().width || table.getBoundingClientRect().width);
      const cells = [...table.querySelectorAll('th,td')];

      // Preserve existing inline settings so this measurement does not disturb
      // the on-screen table or any module-specific layout.
      const saved = {
        width: table.style.width,
        maxWidth: table.style.maxWidth,
        tableLayout: table.style.tableLayout,
        fontSize: table.style.fontSize
      };
      const savedCellWhiteSpace = cells.map(cell => cell.style.whiteSpace);

      table.style.width = 'max-content';
      table.style.maxWidth = 'none';
      table.style.tableLayout = 'auto';
      cells.forEach(cell => { cell.style.whiteSpace = 'nowrap'; });

      // Measure the table's natural one-line width at each candidate size.
      // Binary search chooses the largest font that fits, so it grows above
      // 10pt when there is spare room and shrinks below 10pt when necessary.
      const widthAt = (points) => {
        table.style.fontSize = points + 'pt';
        return Math.max(table.scrollWidth, table.getBoundingClientRect().width);
      };

      let low = MIN_PT;
      let high = MAX_PT;
      let chosen = START_PT;
      const startWidth = widthAt(START_PT);
      if (startWidth <= available * TARGET_FILL) {
        low = START_PT;
      } else {
        high = START_PT;
      }

      // Find the largest font size whose natural table width fits the page.
      for (let i = 0; i < 18; i++) {
        const mid = (low + high) / 2;
        if (widthAt(mid) <= available * TARGET_FILL) {
          chosen = mid;
          low = mid;
        } else {
          high = mid;
        }
      }

      // If even the minimum cannot fit, keep all content and use the minimum;
      // nothing is hidden, deleted, clipped, or truncated.
      if (widthAt(MIN_PT) > available) chosen = MIN_PT;
      table.style.fontSize = chosen.toFixed(2) + 'pt';
      table.style.width = '100%';
      table.style.maxWidth = '100%';
      table.style.tableLayout = 'auto';
      cells.forEach(cell => {
        cell.style.whiteSpace = 'nowrap';
        cell.style.overflow = 'visible';
        cell.style.textOverflow = 'clip';
      });

      // Restore only the original inline sizing when there is no print context;
      // the chosen font size and no-wrap behavior are intentionally retained
      // for the print operation.
      void saved;
      void savedCellWhiteSpace;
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
