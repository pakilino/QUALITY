import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const start = html.indexOf('function bindNavigationButtons(');
const end = html.indexOf('\nfunction installNavigationHelp()', start);
assert.ok(start >= 0 && end > start, 'navigation binding function must exist');
const bindSource = html.slice(start, end);

function clickNavigation(destination) {
  let clickHandler;
  let assigned = null;
  let pushed = null;
  let navigated = null;
  let prevented = false;
  const location = {
    href: 'https://kqps.example/?gssPage=Students',
    origin: 'https://kqps.example',
    pathname: '/',
    search: '?gssPage=Students',
    hash: ''
  };
  const button = {
    dataset: {},
    getAttribute: name => name === 'data-navigation-href' ? destination : null,
    addEventListener: (type, handler) => { if (type === 'click') clickHandler = handler; }
  };
  const document = { querySelectorAll: () => [button] };
  const window = {
    location: { ...location, assign: value => { assigned = value; } },
    history: {
      pushState: (_state, _title, url) => { pushed = url; }
    }
  };
  const context = {
    document,
    window,
    URL,
    menus: [['🏠', 'Dashboard'], ['👥', 'Students']],
    navigationGroups: [['PUPIL MANAGEMENT', '▣', ['Students']]],
    go: value => { navigated = value; }
  };
  const bind = runInNewContext(bindSource + '\nbindNavigationButtons', context);
  bind(document);
  assert.equal(typeof clickHandler, 'function', 'navigation button must receive a click handler');
  clickHandler({ preventDefault: () => { prevented = true; } });
  return { assigned, pushed, navigated, prevented };
}

test('Dashboard navigation is handled in-app without a full page reload', () => {
  const result = clickNavigation('/?gssPage=Dashboard&gssClass=P4&gssYear=2026&gssTerm=Term%20III');
  assert.equal(result.assigned, null);
  assert.equal(result.prevented, true);
  assert.equal(result.pushed, '/?gssPage=Dashboard&gssClass=P4&gssYear=2026&gssTerm=Term%20III');
  assert.equal(result.navigated, 'Dashboard');
});

test('navigation category buttons open the requested submenu in-app', () => {
  const result = clickNavigation('/?gssMenu=PUPIL+MANAGEMENT&gssClass=P4');
  assert.equal(result.assigned, null);
  assert.equal(result.navigated, '__menu__:PUPIL MANAGEMENT');
});

test('navigation buttons reject cross-origin destinations', () => {
  const result = clickNavigation('https://outside.example/');
  assert.equal(result.assigned, null);
  assert.equal(result.pushed, null);
  assert.equal(result.navigated, null);
});
