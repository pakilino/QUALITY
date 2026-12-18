/* Converts remaining data-style-css markup to static classes or trusted JS style properties. */
(() => {
  'use strict';
  const link = document.getElementById('kqps-inline-style-rules');
  const sheet = link && link.sheet;
  if (!sheet) {
    console.error('KQPS style bridge could not access its same-origin stylesheet.');
    return;
  }
  const staticClasses = new Set();
  try {
    for (const rule of Array.from(sheet.cssRules || [])) {
      const selector = rule.selectorText || '';
      const match = /^\.(kqps-style-[a-z0-9-]+)$/.exec(selector);
      if (match) staticClasses.add(match[1]);
    }
  } catch (error) {
    console.error('KQPS style bridge could not read its same-origin CSS classes.');
    return;
  }
  const allowedProperties = new Set([
    'align-items','align-self','background','bottom','border','border-bottom','border-collapse','border-color','border-radius','box-shadow','box-sizing','color','column-gap','cursor','display','flex','flex-direction','flex-flow','flex-wrap','font','font-family','font-size','font-weight','gap','grid-column','grid-template-columns','height','inset','justify-content','left','letter-spacing','line-height','margin','margin-bottom','margin-left','margin-top','max-height','max-width','min-height','min-width','opacity','overflow','overflow-wrap','overflow-x','overflow-y','padding','padding-bottom','padding-left','page-break-after','position','right','row-gap','text-align','text-decoration','text-transform','top','transform','visibility','white-space','width','z-index'
  ]);
  const cleanDeclarations = (raw) => {
    if (typeof raw !== 'string' || raw.length > 2400) return null;
    const declarations = [];
    for (const part of raw.split(';')) {
      if (!part.trim()) continue;
      const colon = part.indexOf(':');
      if (colon < 1) return null;
      const property = part.slice(0, colon).trim().toLowerCase();
      const value = part.slice(colon + 1).trim();
      if (!allowedProperties.has(property) || !value) return null;
      if (!/^[A-Za-z0-9#(),.%\s!+/_-]+$/.test(value)) return null;
      if (/(?:url|expression|javascript)\s*\(/i.test(value) || /[{}<>\\]/.test(value)) return null;
      declarations.push([property, value]);
    }
    return declarations.length ? declarations : null;
  };
  const hashName = (declarations) => {
    const css = declarations.map(([property, value]) => property + ':' + value).join(';');
    let hash = 2166136261;
    for (let i = 0; i < css.length; i++) {
      hash ^= css.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return 'kqps-style-' + (hash >>> 0).toString(36);
  };
  const toCamelCase = (property) => property.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  const applyProperties = (element, raw) => {
    const declarations = cleanDeclarations(raw);
    if (!element || !declarations) return false;
    for (const [property, value] of declarations) element.style[toCamelCase(property)] = value;
    return true;
  };
  const convert = (element) => {
    if (!element || element.nodeType !== 1) return;
    const dataStyle = element.getAttribute('data-style-css');
    const raw = dataStyle !== null ? dataStyle : element.getAttribute('style');
    if (raw === null) return;
    const declarations = cleanDeclarations(raw);
    element.removeAttribute('data-style-css');
    element.removeAttribute('style');
    if (!declarations) return;
    const className = hashName(declarations);
    if (staticClasses.has(className)) {
      element.classList.add(className);
      return;
    }
    // Dynamic values (for example calculated print widths) are applied through
    // individual CSSStyleDeclaration properties, which CSP permits.
    applyProperties(element, raw);
  };
  const visit = (node) => {
    if (!node || node.nodeType !== 1) return;
    convert(node);
    if (node.querySelectorAll) node.querySelectorAll('[data-style-css], [style]').forEach(convert);
  };
  visit(document.documentElement);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') convert(record.target);
      else for (const node of record.addedNodes) visit(node);
    }
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-style-css']
  });
  window.kqpsApplyInlineStyle = applyProperties;
  window.kqpsCspNonce = () => document.querySelector('style[nonce]')?.nonce || '';
  window.kqpsStyleBridgeReady = true;
})();
