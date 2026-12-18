import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('password changes revoke other sessions but preserve the current session', () => {
  assert.match(source, /async function revokeUserSessions\(userId,exceptSid=null\)/);
  assert.match(source, /DELETE FROM user_sessions WHERE \(sess::jsonb->'user'->>'id'\)=\$1 AND \(\$2::text IS NULL OR sid<>\$2\)/);
  assert.match(source, /revokeUserSessions\(actor\.id,req\.sessionID\)/);
  assert.match(source, /revokeUserSessions\(sessionUser\.id,req\.sessionID\)/);
});

test('password policy rejects passwords longer than 128 characters before hashing', () => {
  const match = source.match(/const MAX_PASSWORD_LENGTH=128;\s*function passwordPolicyError\(password\)\{[^}]+\}/);
  assert.ok(match, 'password policy and maximum length must be defined');
  const policy = runInNewContext(`${match[0]}; passwordPolicyError`, {});
  const accepted128 = 'A' + 'a'.repeat(125) + '1!';
  assert.equal(accepted128.length, 128);
  assert.equal(policy(accepted128), null);
  assert.equal(policy(accepted128 + 'a'), 'Password must not exceed 128 characters.');
  assert.match(source, /submittedPassword\.length>MAX_PASSWORD_LENGTH\|\|hash\(submittedPassword,u\.salt\)!==u\.passhash/);
  assert.match(source, /password\.length>MAX_PASSWORD_LENGTH\)return false/);
  const adminRoute = source.slice(source.indexOf("app.post('/api/admin/change-password'"), source.indexOf("app.post('/api/change-password'"));
  assert.match(adminRoute, /current\.length>MAX_PASSWORD_LENGTH/);
});

test('temporary-password accounts are blocked from authenticated APIs until password change', () => {
  const middleware = source.slice(source.indexOf("app.use('/api',async(req,res,next)=>{", source.indexOf("app.post('/api/complete-registration'")), source.indexOf("app.post('/api/export/xlsx'"));
  assert.match(middleware, /current\.must_change_password===true/);
  assert.match(middleware, /req\.method==='GET' && req\.path==='\/me'/);
  assert.match(middleware, /req\.method==='POST' && req\.path==='\/change-password'/);
  assert.match(middleware, /req\.method==='POST' && req\.path==='\/logout'/);
  assert.match(middleware, /status\(403\)\.json\(\{error:'You must change your temporary password before using this application\.',code:'PASSWORD_CHANGE_REQUIRED'\}\)/);
  assert.ok(middleware.indexOf('req.session.user={...req.session.user,...current}') < middleware.indexOf('current.must_change_password===true'));
  assert.ok(middleware.indexOf('current.must_change_password===true') < middleware.lastIndexOf('next();'));
});

test('administrator password resets revoke every session for the target account', () => {
  assert.match(source, /revokeUserSessions\(target\.id\)/);
});

test('password-change routes reject missing sessions before dereferencing session users', () => {
  const adminRoute = source.slice(source.indexOf("app.post('/api/admin/change-password'"), source.indexOf("app.post('/api/change-password'"));
  const forcedRoute = source.slice(source.indexOf("app.post('/api/change-password'"), source.indexOf("app.post('/api/logout'"));
  assert.match(adminRoute, /const sessionUser=req\.session\?\.user;if\(!sessionUser\?\.id\)return res\.status\(401\)/);
  assert.match(forcedRoute, /const sessionUser=req\.session\?\.user;if\(!sessionUser\?\.id\)return res\.status\(401\)/);
  assert.match(forcedRoute, /sessionUser\.must_change_password!==true\)return res\.status\(403\)/);
  assert.match(forcedRoute, /Forced password change failed/);
});

test('progressive archive listing applies assigned-class scope', () => {
  assert.match(source, /app\.get\('\/api\/progressive\/archives'.*?scopedReadClass\(req,res,req\.query\.className\)/s);
});

test('progressive archive details filter pupil rows to the assigned stream', () => {
  assert.match(source, /function archiveRowAllowed\(actor,className,row\)/);
  assert.match(source, /\.filter\(row=>archiveRowAllowed\(actor,archive\.class_name,row\)\)/);
});

test('progressive subjects endpoint enforces assigned-class scope', () => {
  assert.match(source, /app\.get\('\/api\/progressive\/subjects'.*?scopedReadClass\(req,res,clean\(req\.query\.className\)\)/s);
});

test('progressive results endpoint enforces both assigned class and stream scope', () => {
  assert.match(source, /app\.get\('\/api\/progressive'.*?scopedReadClass\(req,res,clean\(req\.query\.className\)\).*?scopedReadStream\(actor,clean\(req\.query\.stream\)\).*?buildProgressive\(c,y,t,s,st\)/s);
});

test('deleting a staff account removes its stored sessions transactionally', () => {
  assert.match(source, /DELETE FROM user_sessions WHERE \(sess::jsonb->'user'->>'id'\)=\$1/);
  assert.match(source, /DELETE FROM user_sessions WHERE \(sess::jsonb->'user'->>'id'\)=\$1.*?DELETE FROM ct_users WHERE id=\$1/s);
});

test('changing a staff role or class assignment revokes all existing sessions', () => {
  assert.match(source, /await revokeUserSessions\(targetId\);await writeAudit/);
});

test('reports endpoint enforces assigned class and stream scope', () => {
  assert.match(source, /app\.get\('\/api\/reports'.*?scopedReadClass\(req,res,clean\(req\.query\.className\)\).*?scopedReadStream\(actor,clean\(req\.query\.stream\)\)/s);
  assert.match(source, /AND \(\$4='' OR LOWER\(COALESCE\(s\.stream,''\)\)=LOWER\(\$4\) OR RIGHT\(LOWER\(COALESCE\(s\.stream,''\)\),1\)=LOWER\(\$4\)\)/);
});

test('failed logins are throttled by both account and source IP', () => {
  assert.match(source, /recordFailedLogin\(ipAttemptKey,30\)/);
  assert.match(source, /recordFailedLogin\(attemptKey,5\),recordFailedLogin\(ipAttemptKey,30\)/);
});

test('login throttling events are recorded in the security audit log', () => {
  assert.match(source, /eventType:'login_throttled'/);
  assert.match(source, /Repeated failed logins triggered a temporary block/);
});

test('promotion results are filtered by the exact assigned class and stream for teachers and scoped administrators', () => {
  const route = source.slice(source.indexOf("app.get('/api/promotion'"), source.indexOf("app.get('/api/management'"));
  assert.match(route, /const selectedStream=scopedReadStream\(actor,clean\(req\.query\.stream\)\),promotionStudentRows=/);
  assert.match(route, /\?promotionStudentRows\.filter\(p=>matchesAssignedClassStream\(actor,p\)\):promotionStudentRows/);
  assert.match(route, /m\.student_id=ANY\(\$2::int\[\]\).*?\[ids,visibleStudentIds\]/);
});

test('attendance and attendance-history reads enforce scoped administrator stream assignments', () => {
  assert.match(source, /const visible=actor\.role==='Class Teacher'\|\|hasScopedAdminAssignment\(actor\)\?pupils\.filter\(p=>matchesAssignedClassStream\(actor,p\)\):pupils/);
  assert.match(source, /const visible=actor\.role==='Class Teacher'\|\|hasScopedAdminAssignment\(actor\)\?raw\.filter\(p=>matchesAssignedClassStream\(actor,p\)\):raw/);
});

test('scoped Sole Administrator accounts do not inherit unrestricted pupil-write bypasses', () => {
  assert.match(source, /function isUnrestrictedSoleAdmin\(a\)\{return isSoleAdmin\(a\)&&!hasScopedAdminAssignment\(a\);\}/);
  assert.match(source, /function hasScopedWriteAssignment\(a\)\{if\(isUnrestrictedSoleAdmin\(a\)\)return true;/);
  assert.match(source, /function matchesAssignedClassStream\(a,pupil\)\{if\(isUnrestrictedSoleAdmin\(a\)\)return !!pupil;/);
  assert.match(source, /async function canWritePupil\(req,res,pupil\)\{const a=await actorFor\(req\);if\(isUnrestrictedSoleAdmin\(a\)/);
});

test('scoped Sole Administrator writes use assigned class and stream on pupils and assessments', () => {
  assert.match(source, /className=isUnrestrictedSoleAdmin\(actor\)\?clean\(b\.class_name\):clean\(actor\.assigned_class\)/);
  assert.match(source, /const actor=await actorFor\(req\),input=normaliseAssessmentRequest\(req\.body\|\|\{\}\),requested=input\.className,className=isUnrestrictedSoleAdmin\(actor\)\?requested:clean\(actor\.assigned_class\)/);
  assert.match(source, /if\(!isUnrestrictedSoleAdmin\(actor\)&&\(!hasScopedWriteAssignment\(actor\)\|\|pupils\.some\(p=>!matchesAssignedClassStream\(actor,p\)\)\)\)/);
});

test('scoped Sole Administrator assignments are validated and accepted as scoped write assignments', () => {
  assert.match(source, /function hasScopedWriteAssignment\(a\)\{if\(isUnrestrictedSoleAdmin\(a\)\)return true;if\(!a\|\|!\(a\.role==='Class Teacher'\|\|hasScopedAdminAssignment\(a\)\)/);
  assert.match(source, /if\(\(actor\.role==='Class Teacher'\|\|hasScopedAdminAssignment\(actor\)\)&&!hasScopedWriteAssignment\(actor\)\)/);
});


test('static assets are not cached with request-specific CSP nonce headers', () => {
  assert.match(source, /express\.static\(new URL\('\.\/public',import\.meta\.url\)\.pathname,\{setHeaders\(res\)\{/);
  assert.match(source, /setHeader\('Cache-Control','no-store, no-cache, must-revalidate, proxy-revalidate'\)/);
  assert.match(source, /setHeader\('Pragma','no-cache'\)/);
  assert.match(source, /setHeader\('Expires','0'\)/);
});

test('Content Security Policy blocks inline event-handler attributes on every page', () => {
  assert.match(source, /script-src-attr 'none'/);
  assert.doesNotMatch(source, /allowLegacyAppHandlers|script-src-attr[^;]*unsafe-inline/);
});

test('CSP denies inline style attributes and uses a nonce plus same-origin style bridge', () => {
  assert.ok(source.includes('staticInlineStyleHashes=new Set()'));
  assert.ok(source.includes("style-src-elem 'self'"));
  assert.ok(source.includes("style-src-attr 'none'"));
  assert.ok(!source.includes("style-src-attr 'unsafe-inline'"));
  assert.ok(!source.includes("style-src 'self' 'unsafe-inline'"));
  assert.ok(source.includes("kqpsRootHtml.replace('<style>','<style nonce="));
  const pages = ['index.html', 'pay.html', 'mtn-sandbox.html'].map(name => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8'));
  for (const html of pages) {
    assert.doesNotMatch(html, /\bstyle\s*=\s*[\"']/i);
    assert.match(html, /kqps-inline-style-rules/);
    assert.match(html, /inline-style-bridge\.js/);
  }
  const bridge = readFileSync(new URL('../public/inline-style-bridge.js', import.meta.url), 'utf8');
  assert.match(bridge, /new MutationObserver/);
  assert.match(bridge, /staticClasses/);
  assert.match(bridge, /element\.style\[toCamelCase\(property\)\]/);
  assert.match(bridge, /allowedProperties/);
});

test('style bridge converts legacy style markup into static classes and safe dynamic properties', () => {
  const bridge = readFileSync(new URL('../public/inline-style-bridge.js', import.meta.url), 'utf8');
  const hashName = css => {
    let hash = 2166136261;
    for (let i = 0; i < css.length; i++) { hash ^= css.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return 'kqps-style-' + (hash >>> 0).toString(36);
  };
  const sheet = { cssRules: [{ selectorText: '.' + hashName('display:none') }] };
  const makeElement = (initial = {}) => {
    const attributes = new Map(Object.entries(initial));
    const classes = new Set();
    const children = [];
    return {
      nodeType: 1,
      dataset: {},
      style: {},
      children,
      classList: { add: value => classes.add(value), remove: value => classes.delete(value), contains: value => classes.has(value) },
      getAttribute: name => attributes.has(name) ? attributes.get(name) : null,
      removeAttribute: name => attributes.delete(name),
      querySelectorAll: () => children.filter(child => child.getAttribute('data-style-css') !== null || child.getAttribute('style') !== null),
      hasClass: value => classes.has(value),
    };
  };
  const root = makeElement();
  const staticElement = makeElement({ 'data-style-css': 'display:none' });
  const dynamicElement = makeElement({ 'data-style-css': 'width:45%;height:20px' });
  const legacyAttribute = makeElement({ style: 'position:fixed;bottom:0;z-index:20' });
  const rejected = makeElement({ 'data-style-css': 'background:url(https://attacker.example/x)' });
  root.children.push(staticElement, dynamicElement, legacyAttribute, rejected);
  let observerCallback;
  class MockMutationObserver { constructor(callback) { observerCallback = callback; } observe() {} }
  const document = { documentElement: root, getElementById: () => ({ sheet }), querySelector: () => ({ nonce: 'test-nonce' }) };
  const window = {};
  runInNewContext(bridge, { document, window, MutationObserver: MockMutationObserver, console: { error() {} } });
  assert.equal(staticElement.getAttribute('data-style-css'), null);
  assert.equal(staticElement.hasClass(hashName('display:none')), true);
  assert.equal(dynamicElement.getAttribute('data-style-css'), null);
  assert.equal(dynamicElement.style.width, '45%');
  assert.equal(dynamicElement.style.height, '20px');
  assert.equal(legacyAttribute.getAttribute('style'), null);
  assert.equal(legacyAttribute.style.position, 'fixed');
  assert.equal(legacyAttribute.style.bottom, '0');
  assert.equal(rejected.getAttribute('data-style-css'), null);
  assert.deepEqual(rejected.style, {});
  assert.equal(window.kqpsCspNonce(), 'test-nonce');
  const helperElement = makeElement();
  assert.equal(window.kqpsApplyInlineStyle(helperElement, 'inset:0;overflow-y:auto;display:block'), true);
  assert.equal(helperElement.style.inset, '0');
  assert.equal(helperElement.style.overflowY, 'auto');
  assert.equal(helperElement.style.display, 'block');
  assert.doesNotMatch(bridge, /insertRule/);
  const added = makeElement({ 'data-style-css': 'color:#123456' });
  observerCallback([{ type: 'childList', addedNodes: [added] }]);
  assert.equal(added.getAttribute('data-style-css'), null);
  assert.equal(added.style.color, '#123456');
});


test('static style data values have matching reusable rules in the same-origin stylesheet', () => {
  const files = ['index.html', 'pay.html', 'mtn-sandbox.html'].map(name => readFileSync(new URL('../public/' + name, import.meta.url), 'utf8'));
  files.push(source);
  const css = readFileSync(new URL('../public/inline-style-classes.css', import.meta.url), 'utf8');
  const hashName = value => {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return 'kqps-style-' + (hash >>> 0).toString(36);
  };
  const staticValues = new Set();
  for (const html of files) {
    for (const match of html.matchAll(/\bdata-style-css\s*=\s*([\"'])(.*?)\1/gi)) {
      const raw = match[2].trim();
      if (!raw || raw.includes("'") || raw.includes('${')) continue;
      const declarations = raw.split(';').map(part => part.trim()).filter(Boolean).map(part => {
        const colon = part.indexOf(':');
        return colon < 1 ? '' : part.slice(0, colon).trim().toLowerCase() + ':' + part.slice(colon + 1).trim();
      });
      if (declarations.length && declarations.every(Boolean)) staticValues.add(declarations.join(';'));
    }
  }
  assert.ok(staticValues.size > 200);
  for (const value of staticValues) assert.ok(css.includes('.' + hashName(value) + '{' + value + '}'), 'Missing static style class for ' + value);
});

test('all first-party HTML and OAuth templates replace inline style attributes with bridge data', () => {
  for (const name of ['index.html', 'pay.html', 'mtn-sandbox.html']) {
    const html = readFileSync(new URL('../public/' + name, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /\bstyle\s*=\s*[\"']/i);
    assert.match(html, /kqps-inline-style-rules/);
    assert.match(html, /inline-style-bridge\.js/);
  }
  assert.doesNotMatch(source, /\bstyle\s*=\s*[\"']/i);
  assert.match(source, /data-style-css=/);
  assert.match(source, /inline-style-bridge\.js/);
});

test('public payment lookups use secret HMAC rate keys for IP and individual payment codes', () => {
  const finance = readFileSync(new URL('../finance-ledger.js', import.meta.url), 'utf8');
  assert.match(finance, /createHmac\('sha256',lookupKeySecret\)/);
  assert.match(finance, /lookupHash\('ip\\0'/);
  assert.match(finance, /lookupHash\('code\\0'[\s\S]*?,10\)/);
});

test('public payment lookup and test responses do not disclose pupil names or echo payment codes', () => {
  const finance = readFileSync(new URL('../finance-ledger.js', import.meta.url), 'utf8');
  assert.match(finance, /pupil:\{className:pupil\.class_name,outstandingBalance:/);
  assert.doesNotMatch(finance, /pupil:\{fullName:pupil\.full_name/);
  assert.doesNotMatch(finance, /paymentCode:pupil\.payment_code/);
});

test('Android API session cookie is stored in encrypted secure storage', () => {
  const api = readFileSync(new URL('../mobile/lib/services/api.dart', import.meta.url), 'utf8');
  assert.match(api, /AndroidOptions\(encryptedSharedPreferences: true\)/);
  assert.match(api, /FlutterSecureStorage/);
  assert.match(api, /kqps_express_session_cookie/);
  assert.doesNotMatch(api, /PersistCookieJar|FileStorage/);
});

test('Android WebView allows only the KQPS and Google sign-in hosts in-app', () => {
  const webview = readFileSync(new URL('../mobile-webview/lib/main.dart', import.meta.url), 'utf8');
  assert.match(webview, /trustedHosts = \{'4ebwo9yw\.basicdeploy\.com', 'accounts\.google\.com'\}/);
  assert.match(webview, /LaunchMode\.externalApplication/);
  assert.match(webview, /NavigationDecision\.prevent/);
});

test('Flutter production clients and build workflow use the current KQPS deployment', () => {
  const files = [
    '../mobile/lib/services/api.dart',
    '../mobile/.github/workflows/build-apk.yml',
    '../mobile-webview/lib/main.dart',
  ];
  for (const file of files) {
    const content = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(content, /4ebwo9yw\.basicdeploy\.com/);
    assert.doesNotMatch(content, /g2ltnqu5\.basicdeploy\.com/);
  }
});

test('API handlers never return raw server exception messages', () => {
  const activeSources = [
    source,
    readFileSync(new URL('../manage-subjects-grading.js', import.meta.url), 'utf8'),
    readFileSync(new URL('../academic-integrity.js', import.meta.url), 'utf8'),
  ];
  const serverWithoutAllowlistedValidation = source.replace("if(e.message&&(/valid class|Weekly Test set|Maximum mark|assessment date/.test(e.message)))return res.status(400).json({error:e.message});", '');
  assert.doesNotMatch(serverWithoutAllowlistedValidation, /json\(\{[^}]*error:\s*e\.message/);
  assert.doesNotMatch(source, /json\(\{[^}]*error:\s*['"][^'"]*['"]\s*\+\s*e\.message/);
  assert.doesNotMatch(activeSources[1], /catch\(e\)=>?res\.status\(500\)\.json\(\{error:e\.message/);
  assert.doesNotMatch(activeSources[2], /json\(\{error:e\.message/);
  assert.match(source, /XLSX export failed\. Please try again\./);
  assert.match(source, /Pupil import could not be completed\. Please review the file and try again\./);
  assert.match(source, /Attendance could not be saved\. Please try again\./);
  assert.match(source, /function requireAdmin\(req,res,next\).*?The request could not be completed/s);
  const teacherModule = activeSources[1];
  const teacherPost = teacherModule.slice(teacherModule.indexOf("app.post('/api/departments/teachers'"), teacherModule.indexOf("app.put('/api/departments/teachers/:id'"));
  const teacherPut = teacherModule.slice(teacherModule.indexOf("app.put('/api/departments/teachers/:id'"), teacherModule.indexOf("app.delete('/api/departments/teachers/:id'"));
  assert.doesNotMatch(teacherPost, /json\(\{error:e\.message/);
  assert.doesNotMatch(teacherPut, /json\(\{error:e\.message/);
  assert.match(teacherPost, /console\.error\('Teacher save failed:',e\)/);
  assert.match(teacherPost, /Teacher could not be saved\. Please try again\./);
  assert.match(teacherPut, /console\.error\('Teacher update failed:',e\)/);
  assert.match(teacherPut, /Teacher could not be updated\. Please try again\./);
  assert.match(teacherModule, /safeTeacherValidationMessage/);
});

test('API throttling uses atomic PostgreSQL counters shared across middleware instances', async () => {
  const { createApiRateLimit, apiRateLimitPolicy, apiRateLimitSql } = await import('../request-rate-limit.js');
  const counters = new Map();
  const queries = [];
  const pool = {
    async query(sql, params) {
      queries.push({ sql, params });
      const key = params[0] + ':' + params[1];
      const count = (counters.get(key) || 0) + 1;
      counters.set(key, count);
      return { rows: [{ request_count: count, retry_after: 900 }], rowCount: 1 };
    },
  };
  const secret = 'x'.repeat(64);
  const limiterOne = createApiRateLimit({ pool, secret });
  const limiterTwo = createApiRateLimit({ pool, secret });
  const invoke = async (limiter, ip, method, path) => {
    const headers = {};
    const response = {
      statusCode: 200,
      set(name, value) { headers[name] = value; return this; },
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    let continued = false;
    await limiter({ ip, method, path, socket: {} }, response, () => { continued = true; });
    return { response, continued, headers };
  };

  assert.equal(apiRateLimitPolicy.api, 1800);
  assert.equal(apiRateLimitPolicy.write, 360);
  assert.equal(apiRateLimitPolicy.login, 60);
  assert.equal(apiRateLimitPolicy.setup, 20);
  assert.match(apiRateLimitSql, /ON CONFLICT \(bucket, ip_hash\) DO UPDATE/);
  assert.match(apiRateLimitSql, /NOW\(\) - INTERVAL '15 minutes'/);

  const normal = await invoke(limiterOne, 'test-normal-' + Date.now(), 'GET', '/dashboard');
  assert.equal(normal.continued, true);
  assert.equal(normal.headers['RateLimit-Limit'], '1800');

  const sharedIp = 'test-shared-' + Date.now();
  for (let i = 0; i < apiRateLimitPolicy.login; i++) {
    assert.equal((await invoke(limiterOne, sharedIp, 'POST', '/login')).continued, true);
  }
  const blockedLogin = await invoke(limiterTwo, sharedIp, 'POST', '/login');
  assert.equal(blockedLogin.response.statusCode, 429);
  assert.ok(Number(blockedLogin.headers['Retry-After']) > 0);
  assert.match(blockedLogin.response.body.error, /Too many requests/);

  const setupIp = 'test-setup-' + Date.now();
  for (let i = 0; i < apiRateLimitPolicy.setup; i++) {
    assert.equal((await invoke(limiterOne, setupIp, 'POST', '/setup')).continued, true);
  }
  assert.equal((await invoke(limiterTwo, setupIp, 'POST', '/setup')).response.statusCode, 429);
  assert.ok(queries.every(q => q.params[1] !== sharedIp && q.params[1] !== setupIp));
  assert.ok(queries.every(q => q.params[1].length === 64));
});

test('API throttling fails closed if the shared counter database is unavailable', async () => {
  const { createApiRateLimit } = await import('../request-rate-limit.js');
  const limiter = createApiRateLimit({ pool: { query: async () => { throw new Error('database details'); } }, secret: 's'.repeat(64) });
  const response = {
    statusCode: 200,
    set() { return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let continued = false;
  await limiter({ ip: 'failure-test', method: 'GET', path: '/test' }, response, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(response.statusCode, 503);
  assert.doesNotMatch(JSON.stringify(response.body), /database details/);
});

test('initial administrator setup is serialized by a transaction-scoped database advisory lock', () => {
  const setupRoute = source.slice(source.indexOf("app.post('/api/setup'"), source.indexOf("app.post('/api/login'"));
  assert.match(setupRoute, /await db\.query\('BEGIN'\)/);
  assert.match(setupRoute, /pg_advisory_xact_lock\(\$1,\$2\)/);
  assert.ok(setupRoute.indexOf('pg_advisory_xact_lock') < setupRoute.indexOf('SELECT 1 FROM ct_users LIMIT 1'));
  assert.ok(setupRoute.indexOf('SELECT 1 FROM ct_users LIMIT 1') < setupRoute.indexOf('INSERT INTO ct_users'));
  assert.match(setupRoute, /await db\.query\('COMMIT'\)/);
  assert.match(setupRoute, /await db\.query\('ROLLBACK'\)/);
  assert.match(setupRoute, /finally\{db\.release\(\);\}/);
});

test('API throttling runs before request-body parsing and applies a separate write budget', () => {
  assert.match(source, /app\.set\('trust proxy',1\);[\s\S]*?app\.use\('\/api',createApiRateLimit\(\{pool,secret:SESSION_SECRET\}\)\);\s*app\.use\('\/api',\(req,res,next\)=>express\.json\(\{limit:jsonLimitFor\(req\.method,req\.path\)\}\)/);
});


test('API JSON body limits are small by default with bounded bulk-route exceptions', async () => {
  const { jsonLimitFor, requestBodyLimitPolicy, handleBodyParserError } = await import('../request-body-limits.js');
  assert.equal(requestBodyLimitPolicy.jsonDefault, '1mb');
  assert.equal(requestBodyLimitPolicy.urlencodedDefault, '64kb');
  assert.equal(jsonLimitFor('POST', '/dashboard'), '1mb');
  assert.equal(jsonLimitFor('POST', '/students/import-confirm'), '2mb');
  assert.equal(jsonLimitFor('POST', '/students/marks-import-confirm'), '8mb');
  assert.equal(jsonLimitFor('POST', '/assessments/123/marks'), '4mb');
  assert.equal(jsonLimitFor('POST', '/export/xlsx'), '2mb');
  assert.equal(jsonLimitFor('GET', '/students/marks-import-confirm'), '1mb');
  assert.equal(jsonLimitFor('POST', '/students/marks-import-confirm-extra'), '1mb');

  const parserBlock = source.slice(source.indexOf("app.use('/api',createApiRateLimit"), source.indexOf('const PgSessionStore'));
  assert.ok(parserBlock.indexOf("app.use('/api',createApiRateLimit") < parserBlock.indexOf("app.use('/api',(req,res,next)=>express.json"));
  assert.match(parserBlock, /jsonLimitFor\(req\.method,req\.path\)/);
  assert.match(parserBlock, /limit:'64kb',parameterLimit:200/);
  assert.doesNotMatch(parserBlock, /12mb/);

  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  assert.equal(handleBodyParserError({ type: 'entity.too.large', status: 413 }, response), true);
  assert.equal(response.statusCode, 413);
  assert.match(response.body.error, /too large/i);
  assert.doesNotMatch(JSON.stringify(response.body), /stack|database|path/i);
});

test('audit writes retry bounded transient database failures and stop after success', async () => {
  const match = source.match(/const AUDIT_WRITE_MAX_ATTEMPTS=3;[\s\S]*?async function writeAudit\([\s\S]*?\n\}/);
  assert.ok(match, 'bounded audit retry implementation must exist');
  const calls = [];
  const warnings = [];
  const errors = [];
  const pool = { query: async (...args) => { calls.push(args); if (calls.length === 1) { const e = new Error('deadlock'); e.code = '40P01'; throw e; } return { rowCount: 1 }; } };
  const context = { pool, console: { warn: (...a) => warnings.push(a), error: (...a) => errors.push(a) }, setTimeout: fn => { fn(); return 0; }, Promise, Set, JSON };
  const writeAudit = runInNewContext(`${match[0]}; writeAudit`, context);
  assert.equal(await writeAudit({ eventType: 'test', details: { safe: true } }), true);
  assert.equal(calls.length, 2);
  assert.equal(warnings.length, 1);
  assert.equal(errors.length, 0);
  assert.deepEqual(calls[0], calls[1]);
});

test('audit writes do not retry permanent failures and give up after three transient failures', async () => {
  const match = source.match(/const AUDIT_WRITE_MAX_ATTEMPTS=3;[\s\S]*?async function writeAudit\([\s\S]*?\n\}/);
  assert.ok(match, 'bounded audit retry implementation must exist');
  for (const scenario of [{ code: '23505', expected: 1 }, { code: '40P01', expected: 3 }]) {
    let calls = 0;
    const errors = [];
    const pool = { query: async () => { calls++; const e = new Error('database unavailable'); e.code = scenario.code; throw e; } };
    const context = { pool, console: { warn: () => {}, error: (...a) => errors.push(a) }, setTimeout: fn => { fn(); return 0; }, Promise, Set, JSON };
    const writeAudit = runInNewContext(`${match[0]}; writeAudit`, context);
    assert.equal(await writeAudit({ eventType: 'test' }), false);
    assert.equal(calls, scenario.expected);
    assert.equal(errors.length, 1);
  }
});

test('successful mutation responses wait for their audit task to finish', async () => {
  const match = source.match(/function sendJsonAfterAudit\(res,original,payload,auditTask\)\{[\s\S]*?\n\}/);
  assert.ok(match, 'audit-gated response helper must exist');
  const errors = [];
  const sendJsonAfterAudit = runInNewContext(`${match[0]}; sendJsonAfterAudit`, {
    Promise,
    console: { error: (...args) => errors.push(args) }
  });
  let finishAudit;
  const response = { headersSent: false, writableEnded: false };
  const payload = { ok: true };
  const sent = [];
  const returned = sendJsonAfterAudit(response, value => { sent.push(value); response.headersSent = true; return response; }, payload, () => new Promise(resolve => { finishAudit = resolve; }));
  assert.equal(returned, response);
  assert.equal(sent.length, 0, 'response must not be sent while audit is pending');
  await Promise.resolve();
  assert.equal(sent.length, 0, 'response must remain pending until audit settles');
  finishAudit();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, [payload]);
  assert.equal(errors.length, 0);

  const failedResponse = { headersSent: false, writableEnded: false };
  const failedSent = [];
  sendJsonAfterAudit(failedResponse, value => { failedSent.push(value); failedResponse.headersSent = true; return failedResponse; }, payload, async () => { throw new Error('audit lookup failed'); });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(failedSent, [payload], 'audit errors must not leave the HTTP response hanging');
  assert.equal(errors.length, 1);
});

test('mutation audit middleware awaits the audit write before sending successful JSON', () => {
  const start = source.indexOf("app.use('/api',async(req,res,next)=>{", source.indexOf("app.post('/api/complete-registration'"));
  const end = source.indexOf("app.get('/api/dashboard'", start);
  const middleware = source.slice(start, end);
  assert.match(middleware, /return sendJsonAfterAudit\(res,original,payload,async\(\)=>\{/);
  assert.match(middleware, /await writeAudit\(\{actorId:actor\.id/);
  assert.doesNotMatch(middleware, /\}\)\(\)\.catch\(e=>console\.error\('Audit middleware:'/);
});

test('KQPS uses an application-specific session cookie and preserves legacy sessions', () => {
  assert.match(source, /const SESSION_COOKIE_NAME='kqps\.sid';/);
  assert.match(source, /app\.use\(session\(\{name:SESSION_COOKIE_NAME/);
  assert.match(source, /const LEGACY_SESSION_COOKIE_NAME='connect\.sid';/);
  assert.match(source, /req\.headers\.cookie=.*SESSION_COOKIE_NAME/);
  assert.match(source, /value\.replace\(SESSION_COOKIE_NAME\+'=',LEGACY_SESSION_COOKIE_NAME\+'='\)/);
  assert.match(source, /httpOnly:true,secure:true,sameSite:'lax'/);
});

test('Android stores the new session cookie while retaining compatibility with older server cookies', () => {
  const api = readFileSync(new URL('../mobile/lib/services/api.dart', import.meta.url), 'utf8');
  assert.match(api, /kqps\\.sid=/);
  assert.match(api, /connect\\.sid=/);
  assert.match(api, /candidate\.startsWith\('kqps\.sid='\)/);
  assert.match(api, /sessionCookie \?\?= candidate/);
});

test('new pupil payment codes use PostgreSQL cryptographic UUID randomness', () => {
  const foundation = readFileSync(new URL('../finance-foundation.js', import.meta.url), 'utf8');
  assert.match(foundation, /candidate := lpad\(\(\(\('x'\|\|substr\(replace\(gen_random_uuid\(\)::text,'-',''\),1,13\)\)::bit\(52\)::bigint % 100000000\)::text\),8,'0'\)/);
  assert.doesNotMatch(foundation, /candidate\s*:=\s*lpad\(floor\(random\(\)/);
  assert.match(foundation, /EXCEPTION WHEN unique_violation THEN/);
});

test('public payment lookup network buckets group IPv4 /24 and IPv6 /64 sources', async () => {
  const {publicLookupNetworkKey} = await import('../finance-ledger.js');
  assert.equal(publicLookupNetworkKey('192.0.2.10'), 'ipv4:192.0.2.0/24');
  assert.equal(publicLookupNetworkKey('192.0.2.240'), publicLookupNetworkKey('192.0.2.10'));
  assert.notEqual(publicLookupNetworkKey('192.0.3.10'), publicLookupNetworkKey('192.0.2.10'));
  assert.equal(publicLookupNetworkKey('::ffff:192.0.2.10'), publicLookupNetworkKey('192.0.2.10'));
  assert.equal(publicLookupNetworkKey('2001:db8:abcd:1::1'), publicLookupNetworkKey('2001:db8:abcd:1::ffff'));
  assert.notEqual(publicLookupNetworkKey('2001:db8:abcd:2::1'), publicLookupNetworkKey('2001:db8:abcd:1::1'));
});

test('public finance lookup throttling combines IP, network, code and global limits', () => {
  const finance = readFileSync(new URL('../finance-ledger.js', import.meta.url), 'utf8');
  const start = finance.indexOf('const publicLookupBlocked=async(req,code)=>{');
  const end = finance.indexOf('\n };', start);
  assert.ok(start >= 0 && end > start, 'combined public lookup throttle must exist');
  const limiter = finance.slice(start, end);
  assert.match(limiter, /Promise\.all\(/);
  assert.match(limiter, /lookupHash\('ip\\0'\+ip\),30\)/);
  assert.match(limiter, /lookupHash\('network\\0'\+publicLookupNetworkKey\(ip\)\),60\)/);
  assert.match(limiter, /lookupHash\('code\\0'\+String\(code\)\),10\)/);
  assert.match(limiter, /lookupHash\('global\\0public-finance-lookup'\),1200\)/);
  assert.match(limiter, /return checks\.some\(Boolean\)/);
  assert.ok((finance.match(/if\(await publicLookupBlocked\(req,code\)\)/g)||[]).length >= 2,
    'both public lookup and public test-payment routes must share the combined throttle');
});
