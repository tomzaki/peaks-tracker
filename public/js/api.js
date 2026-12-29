// Cloudflare D1 + R2 API layer + client-side GPX parser
function getAuthHeaders(extra = {}) {
  const key = localStorage.getItem('peaks_admin_key') || '';
  return key ? { ...extra, 'X-Admin-Key': key } : { ...extra };
}

function handleAuthFailure(res) {
  if (res.status === 401) {
    localStorage.removeItem('peaks_admin_key');
    document.body.classList.remove('admin-unlocked');
    const btn = document.getElementById('admin-toggle-btn');
    if (btn) btn.textContent = '🔒';
    throw new Error('Editing is locked — please click Unlock.');
  }
}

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

  async verifyAdmin(key) {
    const res = await fetch('/api/auth/verify', {
      headers: { 'X-Admin-Key': key }
    });
    return res.ok;
  },

  async createHiker(firstname, lastname = '') {
    const res = await fetch('/api/hikers', {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ firstname, lastname })
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`POST /api/hikers failed (${res.status})`);
    return await res.json();
  },

  async updateHiker(id, firstname, lastname) {
    const res = await fetch(`/api/hikers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ firstname, lastname })
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`PUT /api/hikers/${id} failed (${res.status})`);
    return await res.json();
  },

  async deleteHiker(id) {
    const res = await fetch(`/api/hikers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`DELETE /api/hikers/${id} failed (${res.status})`);
    return await res.json();
  },

  async createHike(payload) {
    const res = await fetch('/api/hikes', {
      method: 'POST',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`POST /api/hikes failed (${res.status})`);
    return await res.json();
  },

  async updateHike(id, payload) {
    const res = await fetch(`/api/hikes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`PUT /api/hikes/${id} failed (${res.status})`);
    return await res.json();
  },

  async deleteHike(id) {
    const res = await fetch(`/api/hikes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`DELETE /api/hikes/${id} failed (${res.status})`);
    return await res.json();
  },

  async uploadFile(file) {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch('/api/upload', {
      method: 'POST',
      // Do NOT set Content-Type here — browser sets multipart/form-data + boundary
      headers: getAuthHeaders(),
      body: formData
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`POST /api/upload failed (${res.status})`);
    const data = await res.json();
    return data.key;
  },

  async deletePhoto(id) {
    const res = await fetch(`/api/photos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    handleAuthFailure(res);
    if (!res.ok) throw new Error(`DELETE /api/photos/${id} failed (${res.status})`);
    return await res.json();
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