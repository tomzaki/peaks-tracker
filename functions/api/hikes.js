export async function onRequestGet(context) {
  const { env } = context;
  
  const hikes = await env.DB.prepare(
    "SELECT * FROM hikes ORDER BY date DESC"
  ).all();

  const hikePeaks = await env.DB.prepare(
    "SELECT * FROM hike_peaks"
  ).all();

  const photos = await env.DB.prepare(
    "SELECT * FROM photos"
  ).all();

  // Merge peaks and photos into each hike object
  const results = hikes.results.map(hike => ({
    ...hike,
    peaks: hikePeaks.results.filter(hp => hp.hike_id === hike.id),
    photos: photos.results.filter(p => p.hike_id === hike.id),
  }));

  return Response.json(results);
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const body = await request.json();
  const id = crypto.randomUUID();

  // Insert main hike record
  await env.DB.prepare(
    `INSERT INTO hikes (id, date, title, notes, strava_url, gpx_r2_key, simplified_geojson)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      body.date,
      body.title,
      body.notes || null,
      body.strava_url || null,
      body.gpx_r2_key || null,
      body.simplified_geojson ? JSON.stringify(body.simplified_geojson) : null
    )
    .run();

  // Insert associated peaks (0 to many)
  if (Array.isArray(body.peaks) && body.peaks.length > 0) {
    const stmt = env.DB.prepare(
      `INSERT INTO hike_peaks (hike_id, peak_id, season, status, reason)
       VALUES (?, ?, ?, ?, ?)`
    );
    const batch = body.peaks.map(p =>
      stmt.bind(id, p.peak_id, p.season, p.status, p.reason || null)
    );
    await env.DB.batch(batch);
  }

  return Response.json({ id, ok: true }, { status: 201 });
}