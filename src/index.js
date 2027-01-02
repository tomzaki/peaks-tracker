const SESSION_COOKIE_NAME = 'peaks_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function getThumbKey(r2Key) {
  if (!r2Key || typeof r2Key !== 'string') return null;
  if (r2Key.endsWith('_thumb.webp')) return r2Key;
  return r2Key.replace(/\.[^/.]+$/, '') + '_thumb.webp';
}

function buildHikeRelationStatements(db, hikeId, { peaks = [], hiker_ids = [], photos = [] }) {
  const stmts = [];

  for (const p of peaks) {
    stmts.push(
      db.prepare(
        `INSERT INTO hike_peaks (hike_id, peak_id, season, status, reason) VALUES (?, ?, ?, ?, ?)`
      ).bind(hikeId, p.peak_id, p.season, p.status, p.reason ?? null)
    );
  }

  for (const hikerId of hiker_ids) {
    stmts.push(
      db.prepare(
        `INSERT INTO hike_hikers (hike_id, hiker_id) VALUES (?, ?)`
      ).bind(hikeId, hikerId)
    );
  }

  for (const ph of photos) {
    if (!ph.r2_key) continue;
    stmts.push(
      db.prepare(
        `INSERT INTO photos (id, hike_id, r2_key, caption, lat, lng)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(
        ph.id || crypto.randomUUID(),
        hikeId,
        ph.r2_key,
        ph.caption || null,
        ph.lat ?? null,
        ph.lng ?? null
      )
    );
  }

  return stmts;
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

async function isAuthenticated(request, env) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return false;

  const row = await env.DB.prepare(
    'SELECT expires_at FROM sessions WHERE token = ?'
  ).bind(token).first();

  if (!row) return false;
  if (Date.now() > row.expires_at) {
    // Clean up expired session
    await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
    return false;
  }
  return true;
}

// Timing-safe string comparison so attackers can't measure character match timing
async function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b))
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // POST /api/admin/cleanup-r2 — find (and optionally delete) orphaned R2 objects
    // Call with ?dryRun=true first to preview what would be deleted
    if (request.method === 'POST' && pathname === '/api/admin/cleanup-r2') {
      const dryRun = url.searchParams.get('dryRun') === 'true';

      // 1. Build a Set of every R2 key still referenced by D1
      const [hikesRes, photosRes] = await Promise.all([
        env.DB.prepare('SELECT gpx_r2_key FROM hikes WHERE gpx_r2_key IS NOT NULL').all(),
        env.DB.prepare('SELECT r2_key FROM photos WHERE r2_key IS NOT NULL').all()
      ]);

      const validKeys = new Set();
      for (const h of (hikesRes.results || [])) {
        validKeys.add(h.gpx_r2_key);
      }
      for (const p of (photosRes.results || [])) {
        validKeys.add(p.r2_key);
        const thumbKey = getThumbKey(p.r2_key);
        if (thumbKey) validKeys.add(thumbKey);
      }

      // 2. List all objects currently in R2 (handling pagination)
      const orphanedKeys = [];
      let cursor;
      do {
        const listed = await env.MEDIA_BUCKET.list({ cursor, limit: 1000 });
        for (const obj of listed.objects) {
          if (!validKeys.has(obj.key)) {
            orphanedKeys.push(obj.key);
          }
        }
        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);

      // 3. Delete in batches of 1000 unless dryRun is requested
      if (!dryRun && orphanedKeys.length > 0) {
        for (let i = 0; i < orphanedKeys.length; i += 1000) {
          await env.MEDIA_BUCKET.delete(orphanedKeys.slice(i, i + 1000));
        }
      }

      return Response.json({
        dryRun,
        validCount: validKeys.size,
        orphanedCount: orphanedKeys.length,
        orphanedKeys
      });
    }

    // POST /api/auth/login — verify password and set HttpOnly session cookie
    if (request.method === 'POST' && pathname === '/api/auth/login') {
      const { password } = await request.json().catch(() => ({}));
      const ok = env.ADMIN_PASSWORD && await safeEqual(password, env.ADMIN_PASSWORD);
      if (!ok) {
        return Response.json({ error: 'Invalid password' }, { status: 401 });
      }

      const token = crypto.randomUUID() + '-' + crypto.randomUUID();
      const now = Date.now();
      const expiresAt = now + SESSION_TTL_SECONDS * 1000;

      await env.DB.prepare(
        'INSERT INTO sessions (token, created_at, expires_at) VALUES (?, ?, ?)'
      ).bind(token, now, expiresAt).run();

      const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      const cookie = [
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        'HttpOnly',
        'Path=/',
        'SameSite=Strict',
        `Max-Age=${SESSION_TTL_SECONDS}`,
        isLocal ? '' : 'Secure'
      ].filter(Boolean).join('; ');

      return Response.json({ ok: true }, {
        headers: { 'Set-Cookie': cookie }
      });
    }

    // POST /api/auth/logout — delete session from D1 and clear cookie
    if (request.method === 'POST' && pathname === '/api/auth/logout') {
      const cookies = parseCookies(request.headers.get('Cookie'));
      const token = cookies[SESSION_COOKIE_NAME];
      if (token) {
        await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
      }
      return Response.json({ ok: true }, {
        headers: {
          'Set-Cookie': `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`
        }
      });
    }

    // GET /api/auth/status — lets the UI check if the browser has a valid session
    if (request.method === 'GET' && pathname === '/api/auth/status') {
      const authed = await isAuthenticated(request, env);
      return Response.json({ authenticated: authed });
    }

    // Protect all non-GET /api/* routes (except login/logout handled above)
    if (pathname.startsWith('/api/') && request.method !== 'GET') {
      const authed = await isAuthenticated(request, env);
      if (!authed) {
        return Response.json({ error: 'Unauthorized: admin access required' }, { status: 401 });
      }
    }

    // GET /api/peaks
    if (request.method === 'GET' && pathname === '/api/peaks') {
      const { results } = await env.DB.prepare(
        `SELECT * FROM peaks ORDER BY elevation DESC`
      ).all();
      return Response.json(results);
    }

    // GET /api/hikers
    if (request.method === 'GET' && pathname === '/api/hikers') {
      const { results } = await env.DB.prepare(
        `SELECT id, firstname, lastname FROM hikers ORDER BY rowid ASC`
      ).all();
      return Response.json(results);
    }

    // POST /api/hikers
    if (request.method === 'POST' && pathname === '/api/hikers') {
      const { firstname, lastname = '' } = await request.json();
      const id = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO hikers (id, firstname, lastname) VALUES (?, ?, ?)`
      ).bind(id, firstname.trim(), lastname.trim()).run();
      return Response.json({ id, firstname: firstname.trim(), lastname: lastname.trim() });
    }

    // GET /api/hikes
    if (request.method === 'GET' && pathname === '/api/hikes') {
      const { results: hikes } = await env.DB.prepare(
        `SELECT * FROM hikes ORDER BY date DESC`
      ).all();
      const { results: hikePeaks } = await env.DB.prepare(
        `SELECT * FROM hike_peaks`
      ).all();
      const { results: hikeHikers } = await env.DB.prepare(`
        SELECT hh.hike_id, h.id, h.firstname, h.lastname
        FROM hike_hikers hh
        JOIN hikers h ON h.id = hh.hiker_id
      `).all();
      const { results: photos } = await env.DB.prepare(
        `SELECT * FROM photos`
      ).all();

      const data = hikes.map(h => ({
        ...h,
        peaks: hikePeaks.filter(p => p.hike_id === h.id),
        hikers: hikeHikers.filter(hh => hh.hike_id === h.id),
        photos: photos.filter(ph => ph.hike_id === h.id)
      }));
      return Response.json(data);
    }

    // POST /api/hikes
    if (request.method === 'POST' && pathname === '/api/hikes') {
      const body = await request.json();
      const id = crypto.randomUUID();

      const statements = [
        env.DB.prepare(`
          INSERT INTO hikes (id, date, title, distance_mi, elevation_gain_ft, notes, strava_url, gpx_r2_key, simplified_geojson)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          id,
          body.date,
          body.title,
          body.distance_mi ?? null,
          body.elevation_gain_ft ?? null,
          body.notes ?? null,
          body.strava_url ?? null,
          body.gpx_r2_key ?? null,
          body.simplified_geojson ? JSON.stringify(body.simplified_geojson) : null
        ),
        ...buildHikeRelationStatements(env.DB, id, body)
      ];

      await env.DB.batch(statements);
      return Response.json({ ok: true, id });
    }

    // PUT /api/hikes/:id
    if (request.method === 'PUT' && pathname.startsWith('/api/hikes/')) {
      const id = pathname.split('/').pop();
      const body = await request.json();

      const statements = [
        env.DB.prepare(`
          UPDATE hikes
          SET date = ?, title = ?, distance_mi = ?, elevation_gain_ft = ?,
              notes = ?, strava_url = ?,
              gpx_r2_key = COALESCE(?, gpx_r2_key),
              simplified_geojson = COALESCE(?, simplified_geojson)
          WHERE id = ?
        `).bind(
          body.date,
          body.title,
          body.distance_mi ?? null,
          body.elevation_gain_ft ?? null,
          body.notes ?? null,
          body.strava_url ?? null,
          body.gpx_r2_key ?? null,
          body.simplified_geojson ? JSON.stringify(body.simplified_geojson) : null,
          id
        ),
        env.DB.prepare(`DELETE FROM hike_peaks WHERE hike_id = ?`).bind(id),
        env.DB.prepare(`DELETE FROM hike_hikers WHERE hike_id = ?`).bind(id),
        ...buildHikeRelationStatements(env.DB, id, body)
      ];

      await env.DB.batch(statements);
      return Response.json({ ok: true, id });
    }

    // DELETE /api/hikes/:id — delete associated R2 media (photos, thumbs, GPX) + D1 row
    if (request.method === 'DELETE' && pathname.startsWith('/api/hikes/')) {
      const hikeId = pathname.split('/')[3];

      const [hike, photosRes] = await Promise.all([
        env.DB.prepare('SELECT gpx_r2_key FROM hikes WHERE id = ?').bind(hikeId).first(),
        env.DB.prepare('SELECT r2_key FROM photos WHERE hike_id = ?').bind(hikeId).all()
      ]);

      if (!hike) {
        return Response.json({ error: 'Hike not found' }, { status: 404 });
      }

      const keysToDelete = [];
      if (hike.gpx_r2_key) {
        keysToDelete.push(hike.gpx_r2_key);
      }
      for (const p of (photosRes.results || [])) {
        if (!p.r2_key) continue;
        keysToDelete.push(p.r2_key);
        const thumbKey = getThumbKey(p.r2_key);
        if (thumbKey && thumbKey !== p.r2_key) {
          keysToDelete.push(thumbKey);
        }
      }

      if (keysToDelete.length > 0) {
        await env.MEDIA_BUCKET.delete([...new Set(keysToDelete)]);
      }

      await env.DB.prepare('DELETE FROM hikes WHERE id = ?').bind(hikeId).run();
      return Response.json({ ok: true });
    }

    // POST /api/upload
    if (request.method === 'POST' && pathname === '/api/upload') {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!file) return Response.json({ error: 'No file provided' }, { status: 400 });
      const customKey = formData.get('key');
      const key = customKey ? String(customKey) : `${crypto.randomUUID()}-${file.name}`;
      await env.MEDIA_BUCKET.put(key, file.stream(), {
        httpMetadata: { contentType: file.type }
      });
      return Response.json({ key });
    }

    // GET /api/media/:key — stream uploaded photos (or GPX files) from R2
    if (request.method === 'GET' && pathname.startsWith('/api/media/')) {
      const key = decodeURIComponent(pathname.slice('/api/media/'.length));
      const object = await env.MEDIA_BUCKET.get(key);
      if (!object) {
        return new Response('Not found', { status: 404 });
      }
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set('etag', object.httpEtag);
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      return new Response(object.body, { headers });
    }

    // PUT /api/hikers/:id — rename a hiker
    if (request.method === 'PUT' && pathname.startsWith('/api/hikers/')) {
      const id = pathname.split('/')[3];
      const { firstname, lastname } = await request.json();
      await env.DB.prepare(
        'UPDATE hikers SET firstname = ?, lastname = ? WHERE id = ?'
      ).bind(firstname.trim(), (lastname || '').trim(), id).run();
      return Response.json({ id, firstname: firstname.trim(), lastname: (lastname || '').trim() });
    }

    // DELETE /api/hikers/:id — delete a hiker and unlink from hikes
    if (request.method === 'DELETE' && pathname.startsWith('/api/hikers/')) {
      const id = pathname.split('/')[3];
      await env.DB.prepare('DELETE FROM hike_hikers WHERE hiker_id = ?').bind(id).run();
      await env.DB.prepare('DELETE FROM hikers WHERE id = ?').bind(id).run();
      return Response.json({ deleted: true });
    }

    // DELETE /api/photos/:id — delete photo + thumbnail from R2, then row from D1
    if (request.method === 'DELETE' && pathname.startsWith('/api/photos/')) {
      const photoId = pathname.split('/')[3];
      const photo = await env.DB.prepare(
        'SELECT r2_key FROM photos WHERE id = ?'
      ).bind(photoId).first();

      if (!photo) {
        return Response.json({ error: 'Photo not found' }, { status: 404 });
      }

      if (photo.r2_key) {
        const keysToDelete = [photo.r2_key];
        const thumbKey = getThumbKey(photo.r2_key);
        if (thumbKey && thumbKey !== photo.r2_key) {
          keysToDelete.push(thumbKey);
        }
        await env.MEDIA_BUCKET.delete(keysToDelete);
      }

      await env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(photoId).run();
      return Response.json({ ok: true });
    }

    // PUT /api/photos/:id/key — replace r2_key after optimizing an existing photo
    if (request.method === 'PUT' && pathname.startsWith('/api/photos/') && pathname.endsWith('/key')) {
      const id = pathname.split('/')[3];
      const { r2_key: newKey } = await request.json();
      const old = await env.DB.prepare('SELECT r2_key FROM photos WHERE id = ?').bind(id).first();
      if (!old) return Response.json({ error: 'Photo not found' }, { status: 404 });

      await env.DB.prepare('UPDATE photos SET r2_key = ? WHERE id = ?').bind(newKey, id).run();
      if (old.r2_key && old.r2_key !== newKey && env.MEDIA_BUCKET) {
        await env.MEDIA_BUCKET.delete(old.r2_key);
      }
      return Response.json({ ok: true, id, r2_key: newKey });
    }
    
    // SPA fallback: serve index.html for /hikes and /map on refresh or direct link
    const isPageRoute = request.method === 'GET' && ['/hikes', '/hikes/', '/map', '/map/'].includes(pathname);
    if (isPageRoute) {
      return env.ASSETS.fetch(new Request(new URL('/', request.url), request));
    }

    // Fallback to static assets
    return env.ASSETS.fetch(request);

  }  
};
