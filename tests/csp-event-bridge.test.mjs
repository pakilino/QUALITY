import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const bridge = fs.readFileSync(new URL('../public/csp-event-bridge.js', import.meta.url), 'utf8');
const dispatcherMatch = html.match(/window\.__kqpsDispatchLegacyEvent=function\(source,element,event\)\{[\s\S]*?\n\};/);
assert.ok(dispatcherMatch, 'trusted dashboard script must define the event dispatcher');

test('dashboard contains no executable inline event attributes', () => {
  assert.doesNotMatch(html, /(?<![\w.-])on(?:click|change|input|keydown)\s*=/i);
  assert.match(html, /data-csp-onclick=/);
  assert.match(html, /data-csp-onchange=/);
  assert.match(html, /data-csp-oninput=/);
  assert.match(html, /data-csp-onkeydown=/);
  assert.match(html, /<script src="\/csp-event-bridge\.js"><\/script>/);
});

test('dashboard CSP denies all inline event-handler attributes', () => {
  assert.match(server, /script-src-attr 'none'/);
  assert.doesNotMatch(server, /unsafe-inline[^;]*script-src-attr|script-src-attr[^;]*unsafe-inline/);
});

test('delegated event bridge uses only a same-origin external script and no dynamic code evaluation', () => {
  assert.match(bridge, /document\.addEventListener\(type/);
  assert.match(bridge, /data-csp-on/);
  assert.doesNotMatch(bridge + dispatcherMatch[0], /\beval\s*\(|new\s+Function\s*\(/);
});

test('event dispatcher forwards element values and keyboard events to approved actions', () => {
  const calls = [];
  const input = { value: 'P4', checked: true, files: [{ name: 'marks.xlsx' }], dataset: { stream: 'B' } };
  const removed = { remove() { calls.push('removed'); } };
  const element = { ...input, parentElement: removed };
  const windowObject = {
    filterStudentStream: value => calls.push(['stream', value]),
    previewStudentImport: file => calls.push(['file', file.name]),
    refreshAssessmentResults: () => calls.push('refresh-results'),
    searchWeeklyPupilSuggestions: value => calls.push(['search', value]),
    $: id => ({ value: id === 'assessmentSearch' ? 'Pupil' : '' }),
  };
  const documentObject = { getElementById: id => ({ value: id === 'renewedRegistrationUrl' ? 'https://school.example/register' : id }) };
  const shared = [];
  const context = {
    window: windowObject,
    document: documentObject,
    navigator: { share: value => { shared.push(value); return Promise.resolve(); } },
    alert() {},
    Promise,
    console,
    element,
    event: {},
    userAccessMode: 'list',
    userAccessEditId: null,
  };
  vm.createContext(context);
  vm.runInContext(dispatcherMatch[0], context);
  windowObject.__kqpsDispatchLegacyEvent('filterStudentStream(this.dataset.stream)', element, {});
  windowObject.__kqpsDispatchLegacyEvent('previewStudentImport(this.files[0])', element, {});
  windowObject.__kqpsDispatchLegacyEvent('if(event.keyCode===13)refreshAssessmentResults()', element, { keyCode: 13 });
  windowObject.__kqpsDispatchLegacyEvent('assessmentSearch=this.value;searchWeeklyPupilSuggestions(this.value)', element, {});
  windowObject.__kqpsDispatchLegacyEvent('this.parentElement.remove()', element, {});
  windowObject.__kqpsDispatchLegacyEvent("if(navigator.share)navigator.share({title:'KQPS',url:document.getElementById('renewedRegistrationUrl').value});else navigator.clipboard.writeText(document.getElementById('renewedRegistrationUrl').value)", element, {});
  assert.deepEqual(JSON.parse(JSON.stringify(shared)), [{ title: 'KQPS', url: 'https://school.example/register' }]);
  assert.deepEqual(calls, [
    ['stream', 'B'], ['file', 'marks.xlsx'], 'refresh-results', ['search', 'P4'], 'removed',
  ]);
  assert.equal(windowObject.assessmentSearch, 'P4');
});

test('event dispatcher rejects unapproved function names and global assignments', () => {
  const windowObject = { fetch() { throw new Error('must not be called'); } };
  const context = { window: windowObject, document: { getElementById() { return null; } }, navigator: {}, Promise, console, alert() {}, userAccessMode: 'list', userAccessEditId: null };
  vm.createContext(context);
  vm.runInContext(dispatcherMatch[0], context);
  assert.throws(() => windowObject.__kqpsDispatchLegacyEvent("fetch('/unexpected')", {}, {}), /not allowlisted/);
  assert.throws(() => windowObject.__kqpsDispatchLegacyEvent('arbitraryGlobal=true', {}, {}), /not allowlisted/);
});

test('external bridge delegates click, change, input and keydown events', () => {
  const listeners = {};
  const calls = [];
  const documentObject = { addEventListener(type, handler) { listeners[type] = handler; } };
  const windowObject = { __kqpsDispatchLegacyEvent(source, element, event) { calls.push([source, element, event.type]); } };
  vm.runInNewContext(bridge, { document: documentObject, window: windowObject, console });
  for (const type of ['click', 'change', 'input', 'keydown']) {
    assert.equal(typeof listeners[type], 'function');
    const node = { getAttribute(name) { return name === `data-csp-on${type}` ? `approved-${type}()` : null; } };
    listeners[type]({ type, target: { closest() { return node; } } });
  }
  assert.deepEqual(calls.map(([source, , type]) => [source, type]), ['click', 'change', 'input', 'keydown'].map(type => [`approved-${type}()`, type]));
});
