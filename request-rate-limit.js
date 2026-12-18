import { createHmac } from 'node:crypto';

const WINDOW_MINUTES = 15;
const LIMITS = Object.freeze({
  api: 1800,
  write: 360,
  login: 60,
  setup: 20,
  registration: 90,
});

// One atomic UPSERT per bucket. PostgreSQL owns the counter and clock, so all
// app processes share the same fixed window and concurrent requests serialize.
const CONSUME_SQL = `
  INSERT INTO ct_api_rate_limits(bucket, ip_hash, window_started_at, request_count, updated_at)
  VALUES ($1, $2, NOW(), 1, NOW())
  ON CONFLICT (bucket, ip_hash) DO UPDATE SET
    request_count = CASE
      WHEN ct_api_rate_limits.window_started_at <= NOW() - INTERVAL '15 minutes' THEN 1
      ELSE ct_api_rate_limits.request_count + 1
    END,
    window_started_at = CASE
      WHEN ct_api_rate_limits.window_started_at <= NOW() - INTERVAL '15 minutes' THEN NOW()
      ELSE ct_api_rate_limits.window_started_at
    END,
    updated_at = NOW()
  RETURNING request_count,
    GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_started_at + INTERVAL '15 minutes' - NOW())))::int) AS retry_after
`;

function reject(res, result, limit) {
  res.set('RateLimit-Limit', String(limit));
  res.set('RateLimit-Remaining', '0');
  res.set('RateLimit-Reset', String(Math.ceil(Date.now() / 1000) + result.retryAfter));
  res.set('Retry-After', String(result.retryAfter));
  return res.status(429).json({ error: 'Too many requests. Please wait a little and try again.' });
}

export function createApiRateLimit({ pool, secret }) {
  if (!pool || typeof pool.query !== 'function') throw new TypeError('A PostgreSQL pool is required.');
  if (typeof secret !== 'string' || secret.length < 64) throw new TypeError('A strong rate-limit HMAC secret is required.');

  async function consume(bucket, ip) {
    const ipHash = createHmac('sha256', secret)
      .update('api-rate-limit\\0' + String(ip || 'unknown'))
      .digest('hex');
    const result = await pool.query(CONSUME_SQL, [bucket, ipHash]);
    const row = result.rows?.[0];
    if (!row) throw new Error('Rate-limit counter was not returned.');
    const count = Number(row.request_count);
    return {
      allowed: count <= LIMITS[bucket],
      remaining: Math.max(0, LIMITS[bucket] - count),
      retryAfter: Math.max(1, Number(row.retry_after) || WINDOW_MINUTES * 60),
    };
  }

  return async function apiRateLimit(req, res, next) {
    try {
      const ip = req.ip || req.socket?.remoteAddress || 'unknown';
      const general = await consume('api', ip);
      if (!general.allowed) return reject(res, general, LIMITS.api);

      const method = String(req.method || 'GET').toUpperCase();
      const path = req.path || '';
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
        const writes = await consume('write', ip);
        if (!writes.allowed) return reject(res, writes, LIMITS.write);
      }

      let sensitiveBucket = null;
      if (method === 'POST' && path === '/login') sensitiveBucket = 'login';
      else if (method === 'POST' && path === '/setup') sensitiveBucket = 'setup';
      else if (method === 'POST' && path === '/complete-registration') sensitiveBucket = 'registration';
      else if (method === 'GET' && path.startsWith('/registration/')) sensitiveBucket = 'registration';
      if (sensitiveBucket) {
        const sensitive = await consume(sensitiveBucket, ip);
        if (!sensitive.allowed) return reject(res, sensitive, LIMITS[sensitiveBucket]);
      }

      res.set('RateLimit-Limit', String(LIMITS.api));
      res.set('RateLimit-Remaining', String(general.remaining));
      res.set('RateLimit-Reset', String(Math.ceil(Date.now() / 1000) + general.retryAfter));
      return next();
    } catch (error) {
      console.error('API rate limiting is unavailable; request rejected.');
      return res.status(503).json({ error: 'Service temporarily unavailable. Please try again.' });
    }
  };
}

export async function purgeExpiredApiRateLimits(pool) {
  const result = await pool.query("DELETE FROM ct_api_rate_limits WHERE updated_at < NOW() - INTERVAL '24 hours'");
  return result.rowCount || 0;
}

export const apiRateLimitPolicy = LIMITS;
export const apiRateLimitSql = CONSUME_SQL;
