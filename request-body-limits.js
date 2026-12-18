// JSON request budgets are deliberately small by default. Only endpoints that
// accept bounded bulk-import/report payloads receive a larger allowance.
const JSON_LIMITS = Object.freeze({
  default: '1mb',
  '/export/xlsx': '2mb',
  '/students/import-confirm': '2mb',
  '/students/marks-import-confirm': '8mb',
  '/assessments/:id/marks': '4mb',
});

export function jsonLimitFor(method, path) {
  const verb = String(method || 'GET').toUpperCase();
  const route = String(path || '').split('?')[0];
  if (!['POST', 'PUT', 'PATCH'].includes(verb)) return JSON_LIMITS.default;
  if (route === '/export/xlsx') return JSON_LIMITS['/export/xlsx'];
  if (route === '/students/import-confirm') return JSON_LIMITS['/students/import-confirm'];
  if (route === '/students/marks-import-confirm') return JSON_LIMITS['/students/marks-import-confirm'];
  if (/^\/assessments\/\d+\/marks$/.test(route)) return JSON_LIMITS['/assessments/:id/marks'];
  return JSON_LIMITS.default;
}

export const requestBodyLimitPolicy = Object.freeze({
  jsonDefault: JSON_LIMITS.default,
  jsonExportXlsx: JSON_LIMITS['/export/xlsx'],
  jsonPupilImportConfirm: JSON_LIMITS['/students/import-confirm'],
  jsonMarksImportConfirm: JSON_LIMITS['/students/marks-import-confirm'],
  jsonAssessmentMarks: JSON_LIMITS['/assessments/:id/marks'],
  urlencodedDefault: '64kb',
  rawExcelUploadMaximum: '15mb',
});

export function handleBodyParserError(error, res) {
  if (!error) return false;
  if (error.type === 'entity.too.large' || error.status === 413) {
    res.status(413).json({ error: 'Request is too large. Reduce the amount of data and try again.' });
    return true;
  }
  if (error instanceof SyntaxError && Object.prototype.hasOwnProperty.call(error, 'body')) {
    res.status(400).json({ error: 'Request body contains invalid JSON.' });
    return true;
  }
  console.error('Request body could not be parsed:', error.type || error.name || 'unknown error');
  res.status(400).json({ error: 'Request body could not be read. Please check the submitted data.' });
  return true;
}
