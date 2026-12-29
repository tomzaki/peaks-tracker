// Cloudflare D1 + R2 API layer + client-side GPX parser
window.PeaksAPI = {
  async loadPeaks() {
    const res = await fetch('/api/peaks');
    if (!res.ok) throw new Error(`GET /api/peaks failed (${res.status})`);
    return await res.json();
  },

  async loadHikes() {
    const res = await fetch('/api/hikes');
    if (!res.ok) throw new Error(`GET /api/hikes failed (${res.status})`);
    return await res.json();
  },

  async loadHikers() {
    const res = await fetch('/api/hikers');
    if (!res.ok) throw new Error(`GET /api/hikers failed (${res.status})`);
    return await res.json();
  },

  async createHiker(firstname, lastname = '') {
    const res = await fetch('/api/hikers', {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ firstname, lastname })
    });
    if (!res.ok) throw new Error(`POST /api/hikers failed (${res.status})`);
    return await res.json();
  },
  
  async updateHiker(id, firstname, lastname) {
    const res = await fetch(`/api/hikers/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ firstname, lastname })
    });
    if (!res.ok) throw new Error('Failed to update hiker');
    return res.json();
  },

  async deleteHiker(id) {
    const res = await fetch(`/api/hikers/${id}`, { 
      method: 'DELETE',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' })
    });
    if (!res.ok) throw new Error('Failed to delete hiker');
    return res.json();
  },

  async createHike(payload) {
    const res = await fetch('/api/hikes', {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`POST /api/hikes failed (${res.status})`);
    return await res.json();
  },

  async updateHike(id, payload) {
    const res = await fetch(`/api/hikes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`PUT /api/hikes/${id} failed (${res.status})`);
    return await res.json();
  },

  async deleteHike(id) {
    const res = await fetch(`/api/hikes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' })
    });
    if (!res.ok) throw new Error(`DELETE /api/hikes/${id} failed (${res.status})`);
    return await res.json();
  },

  async uploadFile(file) {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/upload', { 
      method: 'POST', 
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: formData });
    if (!res.ok) throw new Error(`POST /api/upload failed (${res.status})`);
    const data = await res.json();
    return data.key;
  },

  async deletePhoto(id) {
    const res = await fetch(`/api/photos/${id}`, { 
      method: 'DELETE',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' })
    });
    if (!res.ok) throw new Error('Failed to delete photo');
    return res.json();
  },

  // Parses a Garmin .gpx file into [[lat, lng], ...] for Leaflet polyline
  async parseGpx(file) {
    const text = await file.text();
    const xml = new DOMParser().parseFromString(text, 'text/xml');
    const trkpts = Array.from(xml.querySelectorAll('trkpt'));
    if (!trkpts.length) return { totalPoints: 0, coords: null };
    const step = Math.max(1, Math.floor(trkpts.length / 300));
    const coords = trkpts
      .filter((_, i) => i % step === 0 || i === trkpts.length - 1)
      .map(pt => [parseFloat(pt.getAttribute('lat')), parseFloat(pt.getAttribute('lon'))]);
    return { totalPoints: trkpts.length, coords };
  }
};

function getAuthHeaders(extra = {}) {
  const key = localStorage.getItem('peaks_admin_key') || '';
  return key ? { ...extra, 'X-Admin-Key': key } : extra;
}