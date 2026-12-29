// API wrappers for Cloudflare Worker endpoints (D1 + R2)
window.PeaksAPI = {
  async loadPeaks() {
    const res = await fetch("/api/peaks");
    if (!res.ok) throw new Error(`GET /api/peaks failed (${res.status})`);
    return await res.json();
  },

  async loadHikes() {
    const res = await fetch("/api/hikes");
    if (!res.ok) throw new Error(`GET /api/hikes failed (${res.status})`);
    return await res.json();
  },

  async saveHike(payload) {
    const res = await fetch("/api/hikes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`POST /api/hikes failed (${res.status})`);
    return await res.json();
  },

  async uploadFile(file) {
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch("/api/upload", {
      method: "POST",
      body: formData,
    });
    if (!res.ok) throw new Error(`POST /api/upload failed (${res.status})`);
    const data = await res.json();
    return data.key;
  },

  // Parse a Garmin .gpx file in the browser into a lightweight GeoJSON LineString
  async parseGpxToGeoJson(file) {
    const text = await file.text();
    const xml = new DOMParser().parseFromString(text, "application/xml");
    const trkpts = Array.from(xml.querySelectorAll("trkpt"));
    if (trkpts.length === 0) return null;

    // Downsample slightly so GeoJSON stays compact in D1
    const step = Math.max(1, Math.floor(trkpts.length / 400));
    const coords = [];
    for (let i = 0; i < trkpts.length; i += step) {
      const lat = parseFloat(trkpts[i].getAttribute("lat"));
      const lon = parseFloat(trkpts[i].getAttribute("lon"));
      if (!Number.isNaN(lat) && !Number.isNaN(lon)) {
        coords.push([lon, lat]);
      }
    }
    return {
      type: "LineString",
      coordinates: coords,
    };
  },
};