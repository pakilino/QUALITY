/* KQPS universal print policy — isolated test branch.
 * Starts table text at 10pt, grows into spare printable width, and shrinks
 * only when a table or one of its cells cannot fit. Never clips cell text.
 */
(() => {
  'use strict';
  if (window.__kqpsUniversalPrintRules) return;
  window.__kqpsUniversalPrintRules = true;

  const nativePrint = window.print.bind(window);
  let dialogOpen = false;
  const originalStyles = new WeakMap();

  const policy = {
    portrait: { top: '0.5cm', right: '0.3cm', bottom: '0.5cm', left: '1.5cm' },
    landscape: { top: '0.5cm', right: '2cm', bottom: '0.5cm', left: '2cm' }
  };
  const MIN_PT = 4;
  const START_PT = 10;
  const MAX_PT = 24;
  const TOLERANCE_PX = 1;

  function installPrintStyles(orientation) {
    window.__kqpsPrintOrientation = orientation;
    document.getElementById('kqps-universal-print-style')?.remove();
    const m = policy[orientation];
    const style = document.createElement('style');
    style.id = 'kqps-universal-print-style';
    style.textContent =
      '@page{size:A4 ' + orientation + ';margin:' + m.top + ' ' + m.right + ' ' + m.bottom + ' ' + m.left + ';}' +
      '@media print{' +
      'html,body{width:auto!important;height:auto!important;margin:0!important;padding:0!important;background:#fff!important;}' +
      'body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
      '.tablewrap{display:block!important;width:100%!important;max-width:100%!important;overflow:visible!important;}' +
      '.tablewrap table,#view table,.content table{border-collapse:collapse!important;}' +
      '.tablewrap th,.tablewrap td,#view th,#view td,.content th,.content td{' +
      'white-space:nowrap!important;overflow:visible!important;text-overflow:clip!important;box-sizing:border-box!important;}' +
      'button,input[type=file],.no-print,nav,.side,.hamb{display:none!important;}' +
      '.content{display:block!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important;}' +
      '}'
    ;
    document.head.appendChild(style);
  }

  function printableWidthPx() {
    const orientation = window.__kqpsPrintOrientation || 'portrait';
    const pageWidthMm = orientation === 'landscape' ? 297 : 210;
    const m = policy[orientation];
    const leftMm = parseFloat(m.left) * 10;
    const rightMm = parseFloat(m.right) * 10;
    return (pageWidthMm - leftMm - rightMm) * 96 / 25.4;
  }

  function rememberInlineStyles(table, nodes) {
    if (originalStyles.has(table)) return;
    originalStyles.set(table, nodes.map(node => ({
      node,
      style: node.getAttribute('style')
    })));
  }

  function restorePrintStyles() {
    for (const table of document.querySelectorAll('table')) {
      const saved = originalStyles.get(table);
      if (!saved) continue;
      for (const item of saved) {
        if (item.style === null) item.node.removeAttribute('style');
        else item.node.setAttribute('style', item.style);
      }
      originalStyles.delete(table);
    }
    document.getElementById('kqps-universal-print-style')?.remove();
    window.__kqpsPrintOrientation = null;
  }

  function fitTables() {
    const available = printableWidthPx();
    const tables = [...document.querySelectorAll('table')];

    for (const table of tables) {
      const cells = [...table.querySelectorAll('th,td')];
      if (!cells.length) continue;
      const nodes = [table, ...table.querySelectorAll('*')];
      rememberInlineStyles(table, nodes);

      // Measure each table at its natural, no-wrap width rather than forcing
      // it to 100%; this reveals unused width as well as actual overflow.
      table.style.setProperty('width', 'max-content', 'important');
      table.style.setProperty('min-width', '0', 'important');
      table.style.setProperty('max-width', 'none', 'important');
      table.style.setProperty('table-layout', 'auto', 'important');
      table.style.setProperty('box-sizing', 'border-box', 'important');

      for (const cell of cells) {
        cell.style.setProperty('width', 'auto', 'important');
        cell.style.setProperty('min-width', '0', 'important');
        cell.style.setProperty('max-width', 'none', 'important');
        cell.style.setProperty('white-space', 'nowrap', 'important');
        cell.style.setProperty('overflow', 'visible', 'important');
        cell.style.setProperty('text-overflow', 'clip', 'important');
        cell.style.setProperty('box-sizing', 'border-box', 'important');
      }

      const setFont = points => {
        for (const node of nodes) node.style.setProperty('font-size', points + 'pt', 'important');
      };
      const fits = points => {
        setFont(points);
        void table.offsetWidth;
        const naturalWidth = Math.max(
          table.scrollWidth || 0,
          table.getBoundingClientRect().width || 0
        );
        const cellsFit = cells.every(cell =>
          cell.scrollWidth <= cell.clientWidth + TOLERANCE_PX
        );
        return naturalWidth <= available + TOLERANCE_PX && cellsFit;
      };

      // Explicitly test 10pt first. If it fits, search upward for the largest
      // size that uses the available width; otherwise search downward.
      let low = MIN_PT;
      let high = MAX_PT;
      let chosen = MIN_PT;
      if (fits(START_PT)) {
        chosen = START_PT;
        low = START_PT;
      } else {
        high = START_PT;
        fits(MIN_PT);
      }

      for (let i = 0; i < 22; i++) {
        const mid = (low + high) / 2;
        if (fits(mid)) {
          chosen = mid;
          low = mid;
        } else {
          high = mid;
        }
      }

      // If even 4pt cannot fit, keep the full text and allow the table to
      // extend rather than clipping, wrapping, or deleting any cell content.
      setFont(chosen);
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
    overlay.innerHTML =
      '<div class="kqps-print-choice">' +
      '<h2>Choose print orientation</h2>' +
      '<p>Select how you want to print this page.</p>' +
      '<div class="kqps-print-actions">' +
      '<button type="button" data-orientation="portrait">Portrait</button>' +
      '<button type="button" data-orientation="landscape">Landscape</button>' +
      '</div><button type="button" class="kqps-print-cancel">Cancel</button></div>';
    const style = document.createElement('style');
    style.id = 'kqps-print-dialog-style';
    style.textContent =
      '#kqps-print-orientation-dialog{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:18px;background:#0b173dcc;}' +
      '#kqps-print-orientation-dialog .kqps-print-choice{width:min(420px,100%);background:#fff;color:#17243b;border-radius:14px;padding:22px;box-shadow:0 12px 45px #0005;font:16px Arial,sans-serif;}' +
      '#kqps-print-orientation-dialog h2{margin:0 0 8px;font-size:20px;}' +
      '#kqps-print-orientation-dialog p{margin:0 0 18px;color:#59677c;}' +
      '#kqps-print-orientation-dialog .kqps-print-actions{display:flex;gap:10px;}' +
      '#kqps-print-orientation-dialog button{border:0;border-radius:8px;padding:12px 16px;background:#214bd0;color:white;font-weight:700;cursor:pointer;flex:1;}' +
      '#kqps-print-orientation-dialog .kqps-print-cancel{margin-top:10px;background:#e8edf5;color:#23324a;width:100%;}';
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
  window.addEventListener('beforeprint', fitTables);
  window.addEventListener('afterprint', restorePrintStyles);
})();
