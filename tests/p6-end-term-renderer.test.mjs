import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const start=html.indexOf('async function loadP6BothSetResults(assessments){');
const end=html.indexOf('async function loadOtherAssessmentResults(assessments){',start);
assert.ok(start>=0&&end>start,'Combined renderer must exist');
const source=name=>{const m=html.match(new RegExp('function '+name+'\\([^\\n]+'));assert.ok(m,`Missing ${name}`);return m[0];};
const renderer=html.slice(start,end);
const analysisStart=html.indexOf('function p6BothSubjectPerformanceHtml(');
const analysisEnd=html.indexOf('async function loadP6BothSetResults(',analysisStart);
assert.ok(analysisStart>=0&&analysisEnd>analysisStart,'Combined subject analysis helper must exist');
const analysisHelper=html.slice(analysisStart,analysisEnd);
const pupils=[
 {id:101,full_name:'STAGING TEST ALPHA',stream:'Stream A'},
 {id:102,full_name:'STAGING TEST BETA',stream:'Stream B'},
 {id:103,full_name:'STAGING TEST EMPTY',stream:'Stream A'},
];
const subjects=['MATHEMATICS','ENGLISH','SOCIAL STUDIES','SCIENCE'];
const scores={
 '101|1|MATHEMATICS':80,'101|2|MATHEMATICS':10,
 '101|1|ENGLISH':70,
 '101|1|SOCIAL STUDIES':60,'101|2|SOCIAL STUDIES':80,
 '101|1|SCIENCE':50,'101|2|SCIENCE':50,
};
for(const subject of subjects){scores[`102|1|${subject}`]=70;scores[`102|2|${subject}`]=70;}
const gradeBands=[{label:'D1',min:95,max:100},{label:'D2',min:80,max:94},{label:'C3',min:75,max:79},{label:'C4',min:65,max:74},{label:'C5',min:60,max:64},{label:'C6',min:55,max:59},{label:'P7',min:50,max:54},{label:'P8',min:40,max:49},{label:'F9',min:0,max:39}];
const assessments=[];const markRows=new Map();let id=1;
for(const set_no of [1,2])for(const subject of subjects){const assessment={id:id++,subject,set_no,academic_settings_snapshot:{grading:gradeBands}};assessments.push(assessment);markRows.set(assessment.id,pupils.flatMap(p=>{const score=scores[`${p.id}|${set_no}|${subject}`];return score===undefined?[]:[{id:p.id,score}]}));}
const {document}=parseHTML('<html><body><div id="resultTable"></div><div id="assessmentPageHeading"></div><div id="assessmentSearchToolbar"></div><div id="assessmentSearchCard"></div></body></html>');
const bands=gradeBands;
function makeContext(stream=''){
 const window={};const context={document,window,selectedStream:stream,assessmentSearch:'',page:'End of Term Exams',
  $:id=>document.getElementById(id),cl:()=> 'P6',tm:()=> 'Term III',yr:()=>2026,
  matchesStreamFilter:(filter,value)=>!filter||String(value||'').toUpperCase().endsWith(String(filter).toUpperCase()),
  getDynamicClassSubjects:async()=>[
   {key:'mathematics',name:'MATHEMATICS',short:'MTC',aliases:['MATHEMATICS']},
   {key:'english',name:'ENGLISH',short:'ENG',aliases:['ENGLISH']},
   {key:'social',name:'SOCIAL STUDIES',short:'SST',aliases:['SOCIALSTUDIES']},
   {key:'science',name:'SCIENCE',short:'SCI',aliases:['SCIENCE']},
  ],
  getAssessmentSubjectDefs:async()=>[
   {key:'mathematics',name:'MATHEMATICS',short:'MTC',aliases:['MATHEMATICS']},
   {key:'english',name:'ENGLISH',short:'ENG',aliases:['ENGLISH']},
   {key:'social',name:'SOCIAL STUDIES',short:'SST',aliases:['SOCIALSTUDIES']},
   {key:'science',name:'SCIENCE',short:'SCI',aliases:['SCIENCE']},
  ],
  normalisePupilSearch:v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,''),
  streamLetter:v=>String(v||'').slice(-1).toUpperCase(),esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
  ordinal:n=>n===1?'1st':n===2?'2nd':n===3?'3rd':n?`${n}th`:'',formatAggregateGrade:v=>String(v??''),assessmentAnalysisHtml:()=>'',
  api:async path=>{if(path.startsWith('/students?'))return pupils;if(path.includes('/marks?')){const m=path.match(/assessments\/(\d+)\/marks/);const rows=markRows.get(Number(m[1]))||[];return{students:rows.filter(x=>!stream||pupils.find(p=>p.id===x.id)?.stream.toUpperCase().endsWith(stream.toUpperCase()))};}throw Error('Unexpected API '+path);}
 };
 vm.createContext(context);
 vm.runInContext(['markGrade','p6EndTermAverage','p6FormatMark','p6EndTermClassLabel','p6EndTermSummary','assignAssessmentPositions'].map(source).join('\n')+'\n'+analysisHelper+'\n'+renderer,context);
 return context;
}

let ctx=makeContext('');await ctx.loadP6BothSetResults(assessments);
let table=document.getElementById('marksTable');assert.ok(table,'Combined table should render: '+document.getElementById('resultTable').textContent);
const header=[...table.querySelectorAll('th')].map(x=>x.textContent.trim());
for(const col of ['MTC','AGG','ENG','SST','SCI','TOT','T/A','GR','PSN'])assert.ok(header.includes(col),`Missing report column ${col}`);
const cells=r=>[...r.querySelectorAll('td')];
const alpha=[...table.querySelectorAll('tbody tr')].find(r=>cells(r)[1].textContent.includes('ALPHA'));
const beta=[...table.querySelectorAll('tbody tr')].find(r=>cells(r)[1].textContent.includes('BETA'));
const empty=[...table.querySelectorAll('tbody tr')].find(r=>cells(r)[1].textContent.includes('EMPTY'));
assert.equal(cells(alpha)[3].textContent,'45'); // (80 + 10) / 2
assert.equal(cells(alpha)[5].textContent,'35'); // (70 + missing 0) / 2
assert.equal(cells(alpha)[7].textContent,'70');
assert.equal(cells(alpha)[9].textContent,'50');
assert.equal(cells(alpha)[11].textContent,'200');
assert.equal(cells(alpha)[12].textContent,'28');
assert.equal(cells(alpha)[13].textContent,'3');
assert.equal(cells(beta)[11].textContent,'280');
assert.equal(cells(beta)[14].textContent,'1st');
assert.equal(cells(alpha)[14].textContent,'2nd');
assert.equal(cells(empty)[11].textContent,'');
assert.equal(cells(empty)[14].textContent,'');

// Stream A excludes Stream B and ranks within the selected stream.
ctx=makeContext('A');await ctx.loadP6BothSetResults(assessments);table=document.getElementById('marksTable');
assert.equal(table.querySelectorAll('tbody tr').length,2);
assert.ok([...table.querySelectorAll('tbody tr')].every(r=>cells(r)[2].textContent==='A'));
assert.equal(cells([...table.querySelectorAll('tbody tr')][0])[14].textContent,'1st');

// A stream with no marks gets the empty warning, not a fabricated average.
const emptyAssessments=assessments.map(a=>({...a}));
const noMarkContext=makeContext('');noMarkContext.api=async path=>path.startsWith('/students?')?pupils:{students:[]};
await noMarkContext.loadP6BothSetResults(emptyAssessments);
assert.match(document.getElementById('resultTable').textContent,/No end of term exams BOTH SETS for P6 found\./);
const noMarkStreamA=makeContext('A');noMarkStreamA.api=async path=>path.startsWith('/students?')?pupils:{students:[]};
await noMarkStreamA.loadP6BothSetResults(emptyAssessments);
assert.match(document.getElementById('resultTable').textContent,/No end of term exams BOTH SETS for P6A found\./);
console.log('PASS: combined report renderer, columns, averages, grades, totals, ranks, stream filtering and empty state.');
