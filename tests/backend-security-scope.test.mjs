import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const helper = source.match(/async function scopedReadClass\(req,res,requested\)\{[^\n]*\}\nfunction scopedReadStream\(actor,requested\)\{[^\n]*\}/);
const streamMatcher = source.match(/function matchesAssignedClassStream\(a,pupil\)\{[^\n]*\}/);
assert.ok(helper, 'backend read-scope helpers must exist');
assert.ok(streamMatcher, 'exact assigned-stream matcher must exist');

function context(actor) {
  const c = {
    actorFor: async () => actor,
    hasScopedAdminAssignment: a => a.role === 'Sole Administrator' && !!a.assigned_class && !!a.assigned_stream && String(a.assigned_stream).toUpperCase() !== 'ALL',
    hasScopedWriteAssignment: a => a.role === 'Class Teacher' && !!a.assigned_class && !!a.assigned_stream && String(a.assigned_stream).toUpperCase() !== 'ALL',
    isAllStreamFilter: v => ['all', 'all streams', 'all classes'].includes(String(v ?? '').trim().toLowerCase()),
    clean: v => String(v ?? '').trim(),
    isUnrestrictedSoleAdmin: a => ['Sole Administrator','admin'].includes(a?.role) && !(a?.assigned_class && a?.assigned_stream && String(a.assigned_stream).toUpperCase() !== 'ALL'),
    normaliseImportStream: (v, cls) => ['Baby Class','Middle Class','Top Class'].includes(String(cls)) ? 'None' : (String(v || '').trim().toUpperCase().match(/([ABC])$/)?.[1] || ''),
  };
  c.hasScopedWriteAssignment = a => c.isUnrestrictedSoleAdmin(a) || !!(a && (a.role === 'Class Teacher' || (['Sole Administrator','admin'].includes(a.role) && a.assigned_class && a.assigned_stream && String(a.assigned_stream).toUpperCase() !== 'ALL')) && a.assigned_class && a.assigned_stream && String(a.assigned_stream).toUpperCase() !== 'ALL');
  vm.createContext(c);
  vm.runInContext(helper[0] + '\n' + streamMatcher[0], c);
  return c;
}

const teacher = { role: 'Class Teacher', assigned_class: 'P4', assigned_stream: 'A' };

test('class teachers cannot request a different class', async () => {
  const c = context(teacher); let status = 200;
  const res = { status(n) { status = n; return this; }, json() { return this; } };
  assert.equal(await c.scopedReadClass({ query: {} }, res, 'P4'), 'P4');
  assert.equal(await c.scopedReadClass({ query: {} }, res, 'P5'), null);
  assert.equal(status, 403);
});

test('class teachers are locked to their assigned stream, ignoring a broader request', () => {
  const c = context(teacher);
  assert.equal(c.scopedReadStream(teacher, 'B'), 'A');
  assert.equal(c.scopedReadStream(teacher, 'ALL'), 'A');
});

test('class teachers without a valid stream assignment are denied', async () => {
  for (const assigned_stream of ['', 'ALL']) {
    const c = context({ ...teacher, assigned_stream }); let status = 200;
    const res = { status(n) { status = n; return this; }, json() { return this; } };
    assert.equal(await c.scopedReadClass({ query: {} }, res, 'P4'), null);
    assert.equal(status, 403);
  }
});

test('promotion stream filtering excludes pupils from every other stream', () => {
  const c = context(teacher);
  const pupils = [
    { class_name: 'P4', stream: 'A', id: 1 },
    { class_name: 'P4', stream: 'P4A', id: 2 },
    { class_name: 'P4', stream: 'B', id: 3 },
    { class_name: 'P4', stream: 'P4B', id: 4 },
  ];
  assert.deepEqual(pupils.filter(p => c.matchesAssignedClassStream(teacher, p)).map(p => p.id), [1, 2]);
});

test('unrestricted administrator access remains available', async () => {
  const admin = { role: 'Sole Administrator', assigned_class: null, assigned_stream: null };
  const c = context(admin); const res = { status() { throw new Error('unexpected denial'); }, json() { return this; } };
  assert.equal(await c.scopedReadClass({ query: {} }, res, ''), '');
  assert.equal(c.scopedReadStream(admin, 'B'), 'B');
});

test('pupil, assessment, report-card and promotion queries apply stream scope', () => {
  assert.match(source, /app\.get\('\/api\/students'[\s\S]*?RIGHT\(LOWER\(COALESCE\(stream,''\)\),1\)=LOWER\(\$3\)/);
  assert.match(source, /app\.get\('\/api\/assessments'[\s\S]*?scoped_student\.stream/);
  assert.match(source, /app\.get\('\/api\/report-cards'[\s\S]*?selectedStream/);
  assert.match(source, /app\.get\('\/api\/promotion'[\s\S]*?selectedStream/);
});


test('login attempts are throttled per account and per IP across username rotation', () => {
  assert.match(source, /function loginIpAttemptKey\(req\)/);
  assert.match(source, /Math\.max\(await activeLoginBlock\(attemptKey\),await activeLoginBlock\(ipAttemptKey\)\)/);
  assert.match(source, /recordFailedLogin\(attemptKey,5\),recordFailedLogin\(ipAttemptKey,30\)/);
});

test('registration token is escaped before inline-script serialization', () => {
  assert.ok(source.includes('const safeToken=JSON.stringify(token).replace(/[<>&]/g'));
  assert.ok(source.includes('const token=${safeToken}'));
});
