const pct = value => Number(value.toFixed(1)).toString();
const keyOf = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function stableIndex(seed, length) {
  let hash = 2166136261;
  for (const ch of String(seed)) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
  return (hash >>> 0) % length;
}
function select(bank, condition, seed, fallback) {
  const options = (bank || []).filter(row => row.active !== false && row.condition_key === condition && String(row.remark || '').trim());
  if (!options.length) return fallback;
  return options[stableIndex(seed + '|' + condition, options.length)].remark;
}
function fill(template, values) {
  return String(template || '').replace(/\{([a-zA-Z]+)\}/g, (_, key) => values[key] ?? '').replace(/\s+/g, ' ').trim();
}
export function buildHeadteacherRemark({ section = 'primary', subjects = [], currentMarks = {}, previousMarks = {}, bank = [], studentId = 0, year = 0, term = '' }) {
  bank = (bank || []).filter(row => !row.section || row.section === section);
  const missing = subjects.filter(subject => !currentMarks[subject] || currentMarks[subject].score === null || currentMarks[subject].score === undefined || currentMarks[subject].score === '');
  if (missing.length) return missing.length === 1 ? 'Missing a paper.' : 'Missing papers.';
  if (!subjects.length) return null;
  const current = subjects.map(subject => ({ subject, score: Number(currentMarks[subject].score), max: Number(currentMarks[subject].maxScore) || 100 }));
  if (current.some(x => !Number.isFinite(x.score) || x.score < 0 || x.max <= 0 || x.score > x.max)) return null;
  const currentPct = current.map(x => ({ ...x, percentage: x.score / x.max * 100 }));
  const average = currentPct.reduce((sum, x) => sum + x.percentage, 0) / currentPct.length;
  const total = current.reduce((sum, x) => sum + x.score, 0);
  const weak = currentPct.filter(x => x.percentage < 50).map(x => x.subject);
  const excellent = currentPct.filter(x => x.percentage >= 95).map(x => x.subject);
  const level = average < 50 ? 'below average' : average < 60 ? 'fair' : average < 80 ? 'good' : average < 95 ? 'very good' : 'excellent';
  let academicCondition = weak.length === subjects.length ? 'all_weak' : weak.length ? 'some_weak' : average < 60 ? 'avg_50_59' : average < 80 ? 'avg_60_79' : average < 95 ? 'avg_80_94' : 'avg_95_100';
  const seed = [section, studentId, year, term].join('|');
  const academicFallbacks = {
    all_weak: 'Performance needs improvement in all subjects.',
    some_weak: 'Overall performance is {level}; the pupil should aim higher and improve in {subjects}.',
    avg_50_59: 'Performance is fair; the pupil is encouraged to aim higher.',
    avg_60_79: 'Overall performance is good; continued effort can lead to higher achievement.',
    avg_80_94: 'Overall performance is very good; maintain this effort.',
    avg_95_100: 'Overall performance is excellent; maintain this high standard.'
  };
  let first = fill(select(bank, academicCondition, seed, academicFallbacks[academicCondition]), { level, subjects: weak.join(', '), average: pct(average) });
  if (!/[.!?]$/.test(first)) first += '.';
  let second = '';
  const previousComplete = subjects.every(subject => previousMarks[subject] && Number.isFinite(Number(previousMarks[subject].score)) && Number(previousMarks[subject].maxScore) > 0);
  if (previousComplete) {
    const previous = subjects.map(subject => ({ subject, score: Number(previousMarks[subject].score), max: Number(previousMarks[subject].maxScore) }));
    if (previous.some(x => !Number.isFinite(x.score) || x.score < 0 || x.max <= 0 || x.score > x.max)) return first;
    const previousPct = previous.map(x => ({ ...x, percentage: x.score / x.max * 100 }));
    const previousAverage = previousPct.reduce((sum, x) => sum + x.percentage, 0) / previousPct.length;
    const previousTotal = previous.reduce((sum, x) => sum + x.score, 0);
    const averageDelta = average - previousAverage;
    const totalDelta = total - previousTotal;
    const mixed = (averageDelta > 0 && totalDelta < 0) || (averageDelta < 0 && totalDelta > 0);
    let progressCondition;
    if (mixed) progressCondition = 'progress_mixed';
    else if (averageDelta >= 10 && totalDelta > 0) progressCondition = 'progress_improving';
    else if (averageDelta <= -10 && totalDelta < 0) progressCondition = 'progress_declining';
    else if (Math.abs(averageDelta) < 10 && Math.abs(totalDelta) < 0.0001) progressCondition = average >= 80 ? 'progress_consistent_high' : average < 60 ? 'progress_consistent_low' : 'progress_consistent';
    else progressCondition = 'progress_consistent';
    const improved = currentPct.filter(now => {
      const old = previousPct.find(x => keyOf(x.subject) === keyOf(now.subject));
      return old && now.percentage - old.percentage >= 10;
    }).map(x => x.subject);
    const declined = currentPct.filter(now => {
      const old = previousPct.find(x => keyOf(x.subject) === keyOf(now.subject));
      return old && old.percentage - now.percentage >= 10;
    }).map(x => x.subject);
    const progressFallbacks = {
      progress_improving: 'The average improved from {previousAverage}% to {average}% and total marks rose from {previousTotal} to {total}.',
      progress_declining: 'The average declined from {previousAverage}% to {average}% and total marks fell from {previousTotal} to {total}; further improvement is encouraged.',
      progress_mixed: 'The average changed from {previousAverage}% to {average}%, while total marks changed from {previousTotal} to {total}; this shows mixed progress.',
      progress_consistent_high: 'The pupil has maintained consistently strong performance, with the average changing from {previousAverage}% to {average}%.',
      progress_consistent_low: 'Performance has remained relatively low; focused effort is encouraged to improve the results.',
      progress_consistent: 'Performance has remained relatively consistent, with the average changing from {previousAverage}% to {average}% and total marks from {previousTotal} to {total}.'
    };
    second = fill(select(bank, progressCondition, seed, progressFallbacks[progressCondition]), { previousAverage: pct(previousAverage), average: pct(average), previousTotal: pct(previousTotal), total: pct(total) });
    const detail = [];
    if (improved.length) detail.push('notable improvement in ' + improved.join(', '));
    if (declined.length) detail.push('further attention is needed in ' + declined.join(', '));
    if (excellent.length) detail.push('exceptional performance in ' + excellent.join(', '));
    if (detail.length) second = second.replace(/[.!?]$/, '') + '; ' + detail.join('; ') + '.';
  } else if (excellent.length) {
    second = fill(select(bank, 'strong_subjects', seed, 'The pupil has shown particular strength in {subjects}.'), { subjects: excellent.join(', ') });
  }
  if (second && !/[.!?]$/.test(second)) second += '.';
  return [first, second].filter(Boolean).join(' ').trim();
}
