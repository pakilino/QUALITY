import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { normaliseAssessmentRequest, normaliseImportSetNo } from '../manage-subjects-grading.js';

const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
function source(name) {
  const match = html.match(new RegExp('function ' + name + '\\([^\\n]+'));
  assert.ok(match, `Missing browser helper: ${name}`);
  return match[0];
}
const context = vm.createContext({});
vm.runInContext(['markGrade', 'p6EndTermAverage', 'p6FormatMark', 'p6EndTermSummary', 'assignAssessmentPositions'].map(source).join('\n'), context);

// Missing one set is zero; both missing stays blank.
for (const [one, two, expected] of [[80, 10, 45], [80, null, 40], [null, 60, 30], [75, 75, 75], [null, null, ''], [0, null, 0], [67.5, 70.5, 69], [67.333, 70.333, 68.833]]) {
  assert.equal(context.p6EndTermAverage(one, two), expected);
}

const bands = [
  { label: 'D1', min: 95, max: 100 }, { label: 'D2', min: 80, max: 94 },
  { label: 'C3', min: 75, max: 79 }, { label: 'C4', min: 65, max: 74 },
  { label: 'C5', min: 60, max: 64 }, { label: 'C6', min: 55, max: 59 },
  { label: 'P7', min: 50, max: 54 }, { label: 'P8', min: 40, max: 49 },
  { label: 'F9', min: 0, max: 39 },
];
const subjectDefs = [
  { key: 'mathematics' }, { key: 'english' },
  { key: 'social' }, { key: 'science' },
];
const complete = context.p6EndTermSummary(
  { mathematics: 45, english: 35, social: 70, science: 50 },
  { mathematics: bands, english: bands, social: bands, science: bands },
  subjectDefs,
);
assert.equal(complete.total, 200);
assert.equal(context.p6FormatMark(68.833), '68.83');
assert.equal(context.p6FormatMark(70), '70');
assert.equal(complete.ta, 28);
assert.equal(complete.grade, '3');
assert.deepEqual(JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(complete.grades).map(([k,v])=>[k,v.grade])))), {
  mathematics: 'P8', english: 'F9', social: 'C4', science: 'P7',
});
const incomplete = context.p6EndTermSummary(
  { mathematics: 45, english: '', social: 70, science: 50 },
  { mathematics: bands, english: bands, social: bands, science: bands },
  subjectDefs,
);
assert.equal(incomplete.grade, 'X');
const blank = context.p6EndTermSummary(
  { mathematics: '', english: '', social: '', science: '' },
  { mathematics: bands, english: bands, social: bands, science: bands },
  subjectDefs,
);
assert.equal(blank.total, '');
assert.equal(blank.grade, '');

const ranked = [
  { entered: true, total: 200 }, { entered: true, total: 200 },
  { entered: true, total: 180 }, { entered: false, total: '' },
];
context.assignAssessmentPositions(ranked);
assert.deepEqual(ranked.map(x => x.position), [1, 1, 3, '']);

for (const setNo of [1, 2]) {
  assert.equal(normaliseAssessmentRequest({ className: 'P6', year: 2026, term: 'Term III', category: 'End of Term Exams', subject: 'MATHEMATICS', set_no: setNo }).setNo, setNo);
}
for (const className of ['Baby Class', 'Middle Class', 'Top Class', 'P1', 'P2', 'P3', 'P4', 'P5', 'P7']) {
  assert.equal(normaliseAssessmentRequest({ className, year: 2026, term: 'Term III', category: 'End of Term Exams', subject: 'MATHEMATICS', set_no: 2 }).setNo, null);
}
assert.throws(() => normaliseAssessmentRequest({ className: 'P6', year: 2026, term: 'Term III', category: 'End of Term Exams', subject: 'MATHEMATICS', set_no: 3 }));
assert.equal(normaliseAssessmentRequest({ className: 'P6', year: 2026, term: 'Term III', category: 'Weekly Tests', subject: 'MATHEMATICS' }).setNo, 1);
assert.equal(normaliseImportSetNo('P6','End of Term Exams',1),1);
assert.equal(normaliseImportSetNo('P6','End of Term Exams','2'),2);
assert.throws(()=>normaliseImportSetNo('P6','End of Term Exams',undefined),/Set 1 or Set 2/);
assert.throws(()=>normaliseImportSetNo('P6','End of Term Exams',3),/Set 1 or Set 2/);
assert.equal(normaliseImportSetNo('P5','End of Term Exams',1),null);
assert.equal(normaliseImportSetNo('P6','Weekly Tests',undefined),1);
console.log('PASS: P6 End of Term Sets 1/2 and combined average, grading, totals, incomplete rows, ranking, and isolation from Nursery/P1–P5/P7 and Weekly Tests.');
