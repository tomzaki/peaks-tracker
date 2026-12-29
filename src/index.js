export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      // GET /api/peaks — list all peaks from D1
      if (pathname === "/api/peaks" && request.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM peaks ORDER BY elevation DESC"
        ).all();
        return Response.json(results);
      }

      // GET /api/hikes — fetch all hikes with linked peaks, hikers, and photos
      if (pathname === "/api/hikes" && request.method === "GET") {
        const [hikesRes, hikePeaksRes, hikeHikersRes, photosRes] = await Promise.all([
          env.DB.prepare("SELECT * FROM hikes ORDER BY date DESC").all(),
          env.DB.prepare("SELECT * FROM hike_peaks").all(),
          env.DB.prepare(`
            SELECT hh.hike_id, h.id AS hiker_id, h.firstname, h.lastname
            FROM hike_hikers hh
            JOIN hikers h ON h.id = hh.hiker_id
          `).all(),
          env.DB.prepare("SELECT * FROM photos").all(),
        ]);

        const results = hikesRes.results.map((hike) => ({
          ...hike,
          peaks: hikePeaksRes.results.filter((hp) => hp.hike_id === hike.id),
          hikers: hikeHikersRes.results.filter((hh) => hh.hike_id === hike.id),
          photos: photosRes.results.filter((p) => p.hike_id === hike.id),
        }));

        return Response.json(results);
      }

      // POST /api/hikes — create a new hike + associated peaks, hikers, and photos
      if (pathname === "/api/hikes" && request.method === "POST") {
        const body = await request.json();
        const hikeId = crypto.randomUUID();
        const statements = [];

        statements.push(
          env.DB.prepare(
            `INSERT INTO hikes (id, date, title, notes, strava_url, gpx_r2_key, simplified_geojson)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            hikeId,
            body.date,
            body.title,
            body.notes || null,
            body.strava_url || null,
            body.gpx_r2_key || null,
            body.simplified_geojson ? JSON.stringify(body.simplified_geojson) : null
          )
        );

        // Associated peaks (0 to many)
        if (Array.isArray(body.peaks)) {
          const peakStmt = env.DB.prepare(
            `INSERT INTO hike_peaks (hike_id, peak_id, season, status, reason)
             VALUES (?, ?, ?, ?, ?)`
          );
          for (const p of body.peaks) {
            statements.push(
              peakStmt.bind(hikeId, p.peak_id, p.season, p.status, p.reason || null)
            );
          }
        }

        // Associated hikers (0 to many, accepts existing hiker IDs)
        if (Array.isArray(body.hiker_ids)) {
          const hikerStmt = env.DB.prepare(
            `INSERT INTO hike_hikers (hike_id, hiker_id) VALUES (?, ?)`
          );
          for (const hikerId of body.hiker_ids) {
            statements.push(hikerStmt.bind(hikeId, hikerId));
          }
        }

        // Associated photos (already uploaded to R2)
        if (Array.isArray(body.photos)) {
          const photoStmt = env.DB.prepare(
            `INSERT INTO photos (id, hike_id, r2_key, caption) VALUES (?, ?, ?, ?)`
          );
          for (const photo of body.photos) {
            statements.push(
              photoStmt.bind(crypto.randomUUID(), hikeId, photo.r2_key, photo.caption || null)
            );
          }
        }

        await env.DB.batch(statements);
        return Response.json({ id: hikeId, ok: true }, { status: 201 });
      }

      // DELETE /api/hikes/:id — delete a hike (cascades to hike_peaks, hike_hikers, photos)
      const deleteMatch = pathname.match(/^\/api\/hikes\/([^/]+)$/);
      if (deleteMatch && request.method === "DELETE") {
        const hikeId = deleteMatch[1];
        await env.DB.prepare("DELETE FROM hikes WHERE id = ?").bind(hikeId).run();
        return Response.json({ id: hikeId, deleted: true });
      }

      // GET /api/hikers — list hikers
      if (pathname === "/api/hikers" && request.method === "GET") {
        const { results } = await env.DB.prepare(
          "SELECT * FROM hikers ORDER BY firstname, lastname"
        ).all();
        return Response.json(results);
      }

      // POST /api/hikers — add a hiker
      if (pathname === "/api/hikers" && request.method === "POST") {
        const body = await request.json();
        const id = crypto.randomUUID();
        await env.DB.prepare(
          "INSERT INTO hikers (id, firstname, lastname) VALUES (?, ?, ?)"
        )
          .bind(id, body.firstname, body.lastname)
          .run();
        return Response.json({ id, ok: true }, { status: 201 });
      }

      // POST /api/upload — upload GPX or photo to R2
      if (pathname === "/api/upload" && request.method === "POST") {
        const formData = await request.formData();
        const file = formData.get("file");
        if (!file || typeof file === "string") {
          return Response.json({ error: "No file uploaded" }, { status: 400 });
        }
        const key = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        await env.MEDIA_BUCKET.put(key, file.stream(), {
          httpMetadata: { contentType: file.type },
        });
        return Response.json({ key });
      }

      // Fallback to static assets in public/
      return env.ASSETS.fetch(request);
    } catch (err) {
      return Response.json({ error: err.message }, { status: 500 });
    }
  },
};