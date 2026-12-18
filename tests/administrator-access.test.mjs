import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const names = [
  'isSoleAdministrator', 'defaultStreamForCurrentClass', 'canManageSelectedPupilStream',
  'canEditSelected', 'canImportSelectedAssessment', 'canManageAssignedPupils',
  'canImportAssignedPupils', 'canEditStudentRow', 'canEditP7Selected',
];
const functions = names.map(name => {
  const match = html.match(new RegExp('function ' + name + '\\([^\\n]+'));
  assert.ok(match, `Missing ${name}`);
  return match[0];
}).join('\n');

function makeContext(user, cls, stream = '', pupilFilter = 'All') {
  const context = {
    currentUser: user,
    selectedStream: stream,
    window: { studentStreamFilter: pupilFilter },
    cl: () => cls,
    streamLetter: value => {
      const v = String(value ?? '').trim().toUpperCase();
      return ['A', 'B', 'C'].includes(v) ? v : (v.endsWith(' A') ? 'A' : v.endsWith(' B') ? 'B' : v.endsWith(' C') ? 'C' : '—');
    },
  };
  vm.createContext(context);
  vm.runInContext(functions, context);
  return context;
}

const admin = { role: 'Sole Administrator', assigned_class: null, assigned_stream: null };
let c = makeContext(admin, 'P4', '');
assert.equal(c.isSoleAdministrator(), true);
assert.equal(c.defaultStreamForCurrentClass(), '');
assert.equal(c.canManageAssignedPupils(), true);
assert.equal(c.canManageSelectedPupilStream(), true);
assert.equal(c.canImportAssignedPupils(), true);
assert.equal(c.canEditSelected(), true);
assert.equal(c.canImportSelectedAssessment(), true);
assert.equal(c.canEditStudentRow({ class_name: 'P4', stream: 'B' }), true);

c = makeContext({ role: 'admin', assigned_class: null, assigned_stream: null }, 'P3', '');
assert.equal(c.isSoleAdministrator(), true);
assert.equal(c.canEditSelected(), true);
assert.equal(c.canImportSelectedAssessment(), true);

c = makeContext(admin, 'P7', '');
assert.equal(c.canManageAssignedPupils(), true);
assert.equal(c.canEditP7Selected(), true);
assert.equal(c.canImportSelectedAssessment(), true);

c = makeContext(admin, '', '');
assert.equal(c.canManageAssignedPupils(), false);
assert.equal(c.canManageSelectedPupilStream(), false);
assert.equal(c.canImportAssignedPupils(), false);
assert.equal(c.canEditSelected(), false);

const teacher = { role: 'Class Teacher', assigned_class: 'P4', assigned_stream: 'A' };
c = makeContext(teacher, 'P4', 'A', 'A');
assert.equal(c.canManageAssignedPupils(), true);
assert.equal(c.canManageSelectedPupilStream(), true);
assert.equal(c.canImportAssignedPupils(), true);
assert.equal(c.canEditSelected(), true);
assert.equal(c.canImportSelectedAssessment(), true);
assert.equal(c.canEditStudentRow({ class_name: 'P4', stream: 'A' }), true);
assert.equal(c.canEditStudentRow({ class_name: 'P4', stream: 'B' }), false);

c = makeContext(teacher, 'P5', 'A', 'A');
assert.equal(c.canManageAssignedPupils(), false);
assert.equal(c.canEditSelected(), false);
assert.equal(c.canImportSelectedAssessment(), false);

console.log('PASS: Sole Administrator has unrestricted selected-class pupil, assessment, import and P7 actions; Class Teacher remains limited to assigned class and stream.');
