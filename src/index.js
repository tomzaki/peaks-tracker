export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // Public GET requests are always allowed (viewing peaks, hikes, map, media)
    if (pathname.startsWith('/api/') && request.method !== 'GET') {
      const token = request.headers.get('X-Admin-Key');
      if (!env.ADMIN_PASSWORD || token !== env.ADMIN_PASSWORD) {
        return Response.json({ error: 'Unauthorized: admin access required' }, { status: 401 });
      }
    }
    // GET /api/auth/verify — lets the UI validate the admin password before unlocking
    if (request.method === 'GET' && pathname === '/api/auth/verify') {
      const token = request.headers.get('X-Admin-Key');
      if (!env.ADMIN_PASSWORD || token !== env.ADMIN_PASSWORD) {
        return Response.json({ ok: false }, { status: 401 });
      }
      return Response.json({ ok: true });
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

      await env.DB.prepare(`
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
      ).run();

      for (const p of (body.peaks || [])) {
        await env.DB.prepare(
          `INSERT INTO hike_peaks (hike_id, peak_id, season, status, reason) VALUES (?, ?, ?, ?, ?)`
        ).bind(id, p.peak_id, p.season, p.status, p.reason ?? null).run();
      }

      for (const hikerId of (body.hiker_ids || [])) {
        await env.DB.prepare(
          `INSERT INTO hike_hikers (hike_id, hiker_id) VALUES (?, ?)`
        ).bind(id, hikerId).run();
      }

      for (const ph of (body.photos || [])) {
        await env.DB.prepare(
            `INSERT INTO photos (id, hike_id, r2_key, caption, lat, lng)
            VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(
            ph.id || crypto.randomUUID(),
            id,
            ph.r2_key,
            ph.caption || null,
            ph.lat ?? null,
            ph.lng ?? null
        ).run();
      }

      return Response.json({ ok: true, id });
    }

    // PUT /api/hikes/:id
    if (request.method === 'PUT' && pathname.startsWith('/api/hikes/')) {
      const id = pathname.split('/').pop();
      const body = await request.json();

      await env.DB.prepare(`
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
      ).run();

      await env.DB.prepare(`DELETE FROM hike_peaks WHERE hike_id = ?`).bind(id).run();
      for (const p of (body.peaks || [])) {
        await env.DB.prepare(
          `INSERT INTO hike_peaks (hike_id, peak_id, season, status, reason) VALUES (?, ?, ?, ?, ?)`
        ).bind(id, p.peak_id, p.season, p.status, p.reason ?? null).run();
      }

      await env.DB.prepare(`DELETE FROM hike_hikers WHERE hike_id = ?`).bind(id).run();
      for (const hikerId of (body.hiker_ids || [])) {
        await env.DB.prepare(
          `INSERT INTO hike_hikers (hike_id, hiker_id) VALUES (?, ?)`
        ).bind(id, hikerId).run();
      }

      for (const ph of (body.photos || [])) {
        await env.DB.prepare(
            `INSERT INTO photos (id, hike_id, r2_key, caption, lat, lng)
            VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(
            ph.id || crypto.randomUUID(),
            id,
            ph.r2_key,
            ph.caption || null,
            ph.lat ?? null,
            ph.lng ?? null
        ).run();
      }

      return Response.json({ ok: true, id });
    }

    // DELETE /api/hikes/:id
    if (request.method === 'DELETE' && pathname.startsWith('/api/hikes/')) {
      const id = pathname.split('/').pop();
      await env.DB.prepare(`DELETE FROM hike_peaks WHERE hike_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM hike_hikers WHERE hike_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM photos WHERE hike_id = ?`).bind(id).run();
      await env.DB.prepare(`DELETE FROM hikes WHERE id = ?`).bind(id).run();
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

    // DELETE /api/photos/:id — delete photo record from D1 and file from R2
    if (request.method === 'DELETE' && pathname.startsWith('/api/photos/')) {
      const id = pathname.split('/')[3];
      const photo = await env.DB.prepare('SELECT r2_key FROM photos WHERE id = ?').bind(id).first();
      if (!photo) {
        return Response.json({ error: 'Photo not found' }, { status: 404 });
      }

      if (photo.r2_key && env.MEDIA_BUCKET) {
        await env.MEDIA_BUCKET.delete(photo.r2_key);
      }
      await env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(id).run();
      return Response.json({ deleted: true });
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
