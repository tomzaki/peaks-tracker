export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // GET /api/hikes
    if (url.pathname === "/api/hikes" && request.method === "GET") {
      const hikes = await env.DB.prepare("SELECT * FROM hikes ORDER BY date DESC").all();
      const hikePeaks = await env.DB.prepare("SELECT * FROM hike_peaks").all();
      const photos = await env.DB.prepare("SELECT * FROM photos").all();

      const results = hikes.results.map(hike => ({
        ...hike,
        peaks: hikePeaks.results.filter(hp => hp.hike_id === hike.id),
        photos: photos.results.filter(p => p.hike_id === hike.id),
      }));

      return Response.json(results);
    }

    // POST /api/upload (R2)
    if (url.pathname === "/api/upload" && request.method === "POST") {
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

    // Everything else falls back to your static public/index.html
    return env.ASSETS.fetch(request);
  },
};