import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHeadteacherRemark } from '../headteacher-remarks.js';
const subjects=['Mathematics','English','Science'];
const marks=values=>Object.fromEntries(subjects.map((s,i)=>[s,{score:values[i],maxScore:100}]));
test('blank subjects produce singular or plural missing-paper notices; zero is a real mark',()=>{
 assert.equal(buildHeadteacherRemark({subjects,currentMarks:{Mathematics:{score:45,maxScore:100}}}), 'Missing papers.');
 assert.equal(buildHeadteacherRemark({subjects,currentMarks:{Mathematics:{score:45,maxScore:100},English:{score:70,maxScore:100}}}), 'Missing a paper.');
 const result=buildHeadteacherRemark({subjects,currentMarks:marks([0,60,70])});
 assert.match(result,/Mathematics/);assert.doesNotMatch(result,/Missing/);
});
test('all weak subjects receive one concise all-subject improvement remark',()=>{
 const result=buildHeadteacherRemark({subjects,currentMarks:marks([30,40,49])});
 assert.match(result,/all subjects|every subject/i);assert.doesNotMatch(result,/Mathematics.*30/);
});
test('some weak subjects are named without repeating their marks',()=>{
 const result=buildHeadteacherRemark({subjects,currentMarks:marks([80,42,75])});
 assert.match(result,/English/);assert.doesNotMatch(result,/42/);
});
test('10-point overall improvement reports both average and total changes',()=>{
 const result=buildHeadteacherRemark({subjects,currentMarks:marks([80,85,90]),previousMarks:marks([60,65,70])});
 assert.match(result,/improved from 65% to 85%/);assert.match(result,/195 to 255/);
});
test('opposite total and average directions are described as mixed progress',()=>{
 const current={Mathematics:{score:80,maxScore:100},English:{score:70,maxScore:100},Science:{score:80,maxScore:150}};
 const previous=marks([70,70,70]);
 const result=buildHeadteacherRemark({subjects,currentMarks:current,previousMarks:previous});
 assert.match(result,/mixed progress/i);
});
test('subject-level improvements and declines are recognised when overall average is stable',()=>{
 const result=buildHeadteacherRemark({subjects,currentMarks:marks([80,50,75]),previousMarks:marks([65,65,75])});
 assert.match(result,/improvement in Mathematics/i);assert.match(result,/attention is needed in English/i);
});
test('no previous results do not create a progress comparison',()=>{
 const result=buildHeadteacherRemark({subjects,currentMarks:marks([70,75,80])});
 assert.doesNotMatch(result,/previous|improved|declined|progress/i);
});
test('nursery bank wording is selected independently from primary wording',()=>{
 const bank=[{condition_key:'avg_60_79',remark:'Primary wording.',section:'primary'},{condition_key:'avg_60_79',remark:'Nursery wording.',section:'nursery'}];
 const current=marks([70,75,80]);
 assert.match(buildHeadteacherRemark({section:'primary',subjects,currentMarks:current,bank}),/Primary wording/);
 assert.match(buildHeadteacherRemark({section:'nursery',subjects,currentMarks:current,bank}),/Nursery wording/);
});
test('generated remark contains no more than two sentences',()=>{
 const result=buildHeadteacherRemark({subjects,currentMarks:marks([80,85,90]),previousMarks:marks([60,65,70])});
 assert.ok((result.match(/[.!?](?:\s|$)/g)||[]).length<=2);
});
