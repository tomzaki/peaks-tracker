// Interactive Leaflet Map (markers, routes, hover/click highlights, right drawer)
let map = null;
let peakMarkers = {};
let routeLayers = {};
let showAllRoutes = true;
let activePeakId = null;

function initOrRefreshMap() {
  if (!map) {
    map = L.map('map').setView([42.12, -74.34], 10);

    const topoLayer = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17,
      attribution: 'Map data: &copy; OpenStreetMap, SRTM | Map style: &copy; OpenTopoMap'
    });

    const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    });

    topoLayer.addTo(map);
    L.control.layers({ OpenTopoMap: topoLayer, OpenStreetMap: osmLayer }, null, { position: 'topleft' }).addTo(map);
  }

  setTimeout(() => {
    map.invalidateSize();
    renderMapData();
  }, 100);
}

function renderMapData() {
  if (!map) return;

  Object.values(peakMarkers).forEach(m => map.removeLayer(m));
  Object.values(routeLayers).forEach(r => map.removeLayer(r.layer));
  peakMarkers = {};
  routeLayers = {};

  const stats = computePeakStats();

  // Draw Hike Routes from D1 simplified_geojson
  hikes.forEach(h => {
    let routeCoords = null;
    if (h.simplified_geojson) {
      try {
        const parsed = typeof h.simplified_geojson === 'string'
          ? JSON.parse(h.simplified_geojson)
          : h.simplified_geojson;
        // Support both [[lat, lng], ...] and GeoJSON LineString { coordinates: [[lng, lat], ...] }
        if (Array.isArray(parsed)) {
          routeCoords = parsed;
        } else if (parsed && parsed.type === 'LineString' && Array.isArray(parsed.coordinates)) {
          routeCoords = parsed.coordinates.map(([lon, lat]) => [lat, lon]);
        }
      } catch (e) {
        routeCoords = null;
      }
    }
    if (!routeCoords || !routeCoords.length) return;

    const linkedPeaks = h.peaks || [];
    const allAttempted = linkedPeaks.length > 0 && linkedPeaks.every(p => p.status !== 'reached');
    const line = L.polyline(routeCoords, {
      color: allAttempted ? '#d97706' : '#059669',
      weight: 3,
      opacity: showAllRoutes ? 0.55 : 0,
      dashArray: allAttempted ? '6, 6' : null
    }).addTo(map);

    line.bindTooltip(`<strong>${h.title}</strong><br>${h.date}`, { sticky: true });
    routeLayers[h.id] = {
      layer: line,
      isAttemptOnly: allAttempted,
      peakIds: linkedPeaks.map(p => Number(p.peak_id))
    };
  });

  // Draw Peak Markers
  PEAKS.forEach(p => {
    const s = stats[p.id];
    if (!s) return;
    const anyDone = s.summerDone || s.winterDone;
    const attemptedOnly = !anyDone && s.totalAttempts > 0;

    const isInaccessible = p.is_accessible === 0;
    const bgClass = isInaccessible && !anyDone
      ? 'bg-rose-700 opacity-75'
      : anyDone
        ? 'bg-emerald-600'
        : attemptedOnly
          ? 'bg-amber-500'
          : 'bg-slate-600';
    const ringClass = s.winterDone ? 'winter-ring' : '';
    const isReqWinter = Boolean(p.is_winter_four);
    const elev = Number(p.elevation || 0);
    const symbol = isInaccessible && !anyDone ? '✕' : (isReqWinter ? '★' : '▲');

    const icon = L.divIcon({
      className: '',
      html: `<div class="peak-marker ${bgClass} ${ringClass}" style="width:24px;height:24px;" title="${p.name} (${elev} ft)${isInaccessible ? ' — Inaccessible' : ''}">${symbol}</div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });

    const marker = L.marker([p.lat, p.lng], { icon }).addTo(map);
    marker.bindTooltip(`<strong>${p.name}</strong> · ${elev.toLocaleString()} ft`, { direction: 'top', offset: [0, -10] });

    marker.on('mouseover', () => {
      if (!activePeakId) highlightRoutesForPeak(p.id);
    });
    marker.on('mouseout', () => {
      if (!activePeakId) resetRouteStyles();
    });
    marker.on('click', () => {
      activePeakId = p.id;
      highlightRoutesForPeak(p.id);
      openMapPanel(p.id);
    });

    peakMarkers[p.id] = marker;
  });
}

function highlightRoutesForPeak(peakId) {
  Object.values(routeLayers).forEach(r => {
    const linked = r.peakIds.includes(Number(peakId));
    if (linked) {
      r.layer.setStyle({ weight: 6, opacity: 0.95, color: r.isAttemptOnly ? '#f59e0b' : '#10b981' });
      r.layer.bringToFront();
    } else {
      r.layer.setStyle({ weight: 2, opacity: showAllRoutes ? 0.15 : 0 });
    }
  });
}

function resetRouteStyles() {
  Object.values(routeLayers).forEach(r => {
    r.layer.setStyle({
      weight: 3,
      opacity: showAllRoutes ? 0.55 : 0,
      color: r.isAttemptOnly ? '#d97706' : '#059669'
    });
  });
}

function toggleAllRoutes() {
  showAllRoutes = !showAllRoutes;
  const btn = document.getElementById('toggle-routes-btn');
  btn.innerHTML = `<i data-lucide="${showAllRoutes ? 'eye' : 'eye-off'}" class="w-3.5 h-3.5 text-forest-700"></i><span>All Routes: ${showAllRoutes ? 'On' : 'Off'}</span>`;
  if (activePeakId) highlightRoutesForPeak(activePeakId);
  else resetRouteStyles();
  lucide.createIcons();
}

function resetMapSelection() {
  activePeakId = null;
  closeMapPanel();
  resetRouteStyles();
  if (map) map.setView([42.12, -74.34], 10);
}

window.zoomToHikeRoute = function(hikeId) {
  const hike = hikes.find(h => String(h.id) === String(hikeId));
  if (!hike || !hike.simplified_geojson) return;

  let routeCoords = null;
  try {
    const parsed = typeof hike.simplified_geojson === 'string'
      ? JSON.parse(hike.simplified_geojson)
      : hike.simplified_geojson;

    // Support both [[lat, lng], ...] and GeoJSON LineString
    if (Array.isArray(parsed)) {
      routeCoords = parsed;
    } else if (parsed && parsed.type === 'LineString' && Array.isArray(parsed.coordinates)) {
      routeCoords = parsed.coordinates.map(([lon, lat]) => [lat, lon]);
    }
  } catch (e) {
    console.error('Could not parse route data:', e);
    return;
  }

  if (!routeCoords || !routeCoords.length) return;

  // Switch to the Map tab
  switchTab('map');

  // Give Leaflet a moment to unhide & resize before fitting bounds
  setTimeout(() => {
    if (!map) return;
    const bounds = L.latLngBounds(routeCoords);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
    }

    // Highlight the route temporarily
    const highlight = L.polyline(routeCoords, {
      color: '#0ea5e9',
      weight: 6,
      opacity: 0.9
    }).addTo(map);
    setTimeout(() => {
      if (map) map.removeLayer(highlight);
    }, 3500);
  }, 150);
};

function getThumbKey(r2Key) {
  return r2Key.endsWith('.webp') ? r2Key.replace(/\.webp$/, '_thumb.webp') : r2Key;
}

function openMapPanel(peakId) {
  const p = getPeakById(peakId);
  if (!p) return;
  const stats = computePeakStats()[p.id];
  const isInaccessible = p.is_accessible === 0;

  document.getElementById('mp-name').textContent = p.name;
  document.getElementById('mp-meta').textContent = `${Number(p.elevation || 0).toLocaleString()} ft · ${p.range || 'Catskills'}`;
  document.getElementById('mp-req4').classList.toggle('hidden', !p.is_winter_four);

  const sBox = document.getElementById('mp-summer-box');
  sBox.className = stats.summerDone
    ? 'p-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs'
    : 'p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 text-xs';

  document.getElementById('mp-summer-status').textContent = stats.summerDone
    ? `Completed (${stats.summerDate})`
    : (isInaccessible ? 'Inaccessible' : 'Remaining');

  const wBox = document.getElementById('mp-winter-box');
  wBox.className = stats.winterDone
    ? 'p-2.5 rounded-xl border border-sky-200 bg-sky-50 text-sky-800 text-xs'
    : 'p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 text-xs';
  
  document.getElementById('mp-winter-status').textContent = stats.winterDone
    ? `Completed (${stats.winterDate})`
    : (isInaccessible ? 'Inaccessible' : 'Remaining');

  document.getElementById('mp-log-btn').onclick = () => openHikeModalForPeak(p.id, false);

  const listEl = document.getElementById('mp-hikes');
  if (!stats.hikes.length) {
    listEl.innerHTML = `<div class="text-xs text-slate-400 italic py-2">No hikes or attempts logged for this peak yet.</div>`;
  } else {
    listEl.innerHTML = stats.hikes.map(({ hike: h, status, reason }) => {
      const hikerNames = (h.hikers || []).map(hk => hk.firstname).join(', ');
      const metrics = [
        h.distance_mi ? `${Number(h.distance_mi)} mi` : null,
        h.elevation_gain_ft ? `${Number(h.elevation_gain_ft).toLocaleString()} ft` : null
      ].filter(Boolean).join(' • ');

      const thumbs = (h.photos && h.photos.length)
        ? `<div class="flex flex-wrap gap-1.5 mt-2">
            ${h.photos.map(ph => {
              const fullUrl = `/api/media/${encodeURIComponent(ph.r2_key)}`;
              const thumbUrl = `/api/media/${encodeURIComponent(getThumbKey(ph.r2_key))}`;
              const hasGps = ph.lat != null && ph.lng != null;
              const hoverAttrs = hasGps
                ? `onmouseenter="showPhotoMarker(${ph.lat}, ${ph.lng})" onmouseleave="hidePhotoMarker()"`
                : '';
              const titleAttr = hasGps ? 'Hover to locate on map' : 'No GPS data in photo';
              return `<img src="${thumbUrl}" loading="lazy" ${hoverAttrs} title="${titleAttr}" onclick="openLightbox('${fullUrl}')" alt="${h.title}" class="w-12 h-12 object-cover rounded-lg border ${hasGps ? 'border-rose-300 ring-1 ring-rose-200' : 'border-slate-200'} cursor-pointer hover:opacity-90 transition" />`;
            }).join('')}
          </div>`
        : '';

      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div class="flex items-start justify-between gap-2">
            <div class="text-sm font-bold text-forest-800">${h.title}</div>
            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${status === 'reached' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
              ${status === 'reached' ? 'Reached' : 'Attempted'}
            </span>
          </div>
          <div class="text-[11px] font-semibold text-slate-500">${h.date}${reason ? ` · Reason: ${reason}` : ''}</div>
          ${metrics ? `<div class="text-xs text-slate-600 font-medium">${metrics}</div>` : ''}
          ${hikerNames ? `<div class="text-xs text-slate-500">Hikers: ${hikerNames}</div>` : ''}
          ${thumbs}
          <div class="flex flex-wrap gap-2 pt-1">
            ${h.strava_url ? `<a href="${h.strava_url}" target="_blank" rel="noopener" class="text-[11px] font-semibold text-orange-600 hover:underline">Strava ↗</a>` : ''}
            ${h.gpx_r2_key ? `<a href="/api/media/${encodeURIComponent(h.gpx_r2_key)}" download class="text-[11px] font-semibold text-sky-700 hover:underline">Download GPX</a>` : ''}
          </div>
        </div>`;
    }).join('');
  }

  document.getElementById('map-panel').classList.remove('hidden');
  lucide.createIcons();
}

function closeMapPanel() {
  document.getElementById('map-panel').classList.add('hidden');
  activePeakId = null;
  resetRouteStyles();
}

function focusPeakOnMap(peakId) {
  switchTab('map');
  setTimeout(() => {
    const p = getPeakById(peakId);
    if (p && map) {
      map.setView([p.lat, p.lng], 12);
      activePeakId = p.id;
      highlightRoutesForPeak(p.id);
      openMapPanel(p.id);
    }
  }, 200);
}

let photoHoverMarker = null;

window.showPhotoMarker = function(lat, lng) {
  if (lat == null || lng == null || !map) return;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return;

  window.hidePhotoMarker();

  const icon = L.divIcon({
    className: '',
    html: `<div class="w-3 h-3 rounded-full bg-red-500 border-2 border-white shadow-md"></div>`,
    iconSize: [12, 12],
    iconAnchor: [6, 6]
  });

  photoHoverMarker = L.marker([latNum, lngNum], { icon, zIndexOffset: 1000 }).addTo(map);
};

window.hidePhotoMarker = function() {
  if (photoHoverMarker && map) {
    map.removeLayer(photoHoverMarker);
    photoHoverMarker = null;
  }
};