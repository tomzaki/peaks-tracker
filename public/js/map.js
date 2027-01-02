// Interactive Leaflet Map (markers, routes with casing, toggles, collapsible legend, bottom sheet/drawer)
let map = null;
let peakMarkers = {};
let routeLayers = {};
let showAllRoutes = true;
let showAllPeaks = true;
let activePeakId = null;
let photoHoverMarker = null;

function initOrRefreshMap() {
  if (!map) {
    map = L.map('map').setView([42.12, -74.34], 10);
    map.attributionControl.setPrefix(false);

    const topoLayer = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      maxZoom: 17,
      attribution: '&copy; OpenStreetMap, SRTM | &copy; OpenTopoMap'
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
  Object.values(routeLayers).forEach(r => {
    if (r.casing) map.removeLayer(r.casing);
    map.removeLayer(r.layer);
  });
  peakMarkers = {};
  routeLayers = {};

  const stats = computePeakStats();

  // Draw Hike Routes from D1 simplified_geojson with white casing halo
  hikes.forEach(h => {
    let routeCoords = null;
    if (h.simplified_geojson) {
      try {
        const parsed = typeof h.simplified_geojson === 'string'
          ? JSON.parse(h.simplified_geojson)
          : h.simplified_geojson;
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

    const casing = L.polyline(routeCoords, {
      color: '#ffffff',
      weight: 6,
      opacity: showAllRoutes ? 0.7 : 0,
      lineCap: 'round',
      lineJoin: 'round'
    }).addTo(map);

    const line = L.polyline(routeCoords, {
      color: allAttempted ? '#d97706' : '#059669',
      weight: 3.5,
      opacity: showAllRoutes ? 0.9 : 0,
      dashArray: allAttempted ? '7, 7' : null,
      lineCap: 'round',
      lineJoin: 'round'
    }).addTo(map);

    line.bindTooltip(`<strong>${escapeHtml(h.title)}</strong><br>${escapeHtml(h.date)}`, { sticky: true });
    routeLayers[h.id] = {
      casing,
      layer: line,
      isAttemptOnly: allAttempted,
      peakIds: linkedPeaks.map(p => Number(p.peak_id))
    };
  });

  // Draw Peak Markers (Teardrop Pins)
  PEAKS.forEach(p => {
    const s = stats[p.id];
    if (!s) return;
    const isInaccessible = p.is_accessible === 0;
    const anyDone = s.totalReached >= 1;
    const hasWinter = s.winterReached >= 1;
    const hasRepeatWithWinter = hasWinter && s.totalReached >= 2;

    let bgClass = 'bg-slate-500'; // Attempted / Remaining
    if (isInaccessible && !anyDone) {
      bgClass = 'bg-rose-700 opacity-85';
    } else if (hasRepeatWithWinter) {
      bgClass = 'bg-amber-500'; // Completed (Any + Winter)
    } else if (hasWinter) {
      bgClass = 'bg-blue-600'; // Completed (Winter)
    } else if (anyDone) {
      bgClass = 'bg-emerald-600'; // Completed (non-Winter)
    }

    const isReqWinter = Boolean(p.is_winter_four);
    const elev = Number(p.elevation || 0);
    const symbol = isInaccessible && !anyDone ? '✕' : (isReqWinter ? '★' : '▲');

    const icon = L.divIcon({
      className: '',
      html: `<div class="peak-pin ${bgClass}" title="${escapeHtml(p.name)} (${elev} ft)${isInaccessible ? ' — Inaccessible' : ''}"><span class="peak-pin-inner">${symbol}</span></div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 30]
    });

    const marker = L.marker([p.lat, p.lng], { icon });
    if (showAllPeaks) marker.addTo(map);
    marker.bindTooltip(`<strong>${escapeHtml(p.name)}</strong> · ${elev.toLocaleString()} ft`, { direction: 'top', offset: [0, -28] });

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
      r.casing.setStyle({ weight: 9, opacity: 0.9 });
      r.layer.setStyle({ weight: 5, opacity: 1, color: r.isAttemptOnly ? '#f59e0b' : '#10b981' });
      r.casing.bringToFront();
      r.layer.bringToFront();
    } else {
      r.casing.setStyle({ weight: 5, opacity: showAllRoutes ? 0.15 : 0 });
      r.layer.setStyle({ weight: 2.5, opacity: showAllRoutes ? 0.15 : 0 });
    }
  });
}

function resetRouteStyles() {
  Object.values(routeLayers).forEach(r => {
    r.casing.setStyle({
      weight: 6,
      opacity: showAllRoutes ? 0.7 : 0
    });
    r.layer.setStyle({
      weight: 3.5,
      opacity: showAllRoutes ? 0.9 : 0,
      color: r.isAttemptOnly ? '#d97706' : '#059669'
    });
  });
}

function toggleAllRoutes() {
  showAllRoutes = !showAllRoutes;
  const btn = document.getElementById('toggle-routes-btn');
  btn.innerHTML = `<i data-lucide="${showAllRoutes ? 'eye' : 'eye-off'}" class="w-3.5 h-3.5 text-forest-700"></i><span>Routes: ${showAllRoutes ? 'On' : 'Off'}</span>`;
  if (activePeakId) highlightRoutesForPeak(activePeakId);
  else resetRouteStyles();
  lucide.createIcons();
}

function toggleAllPeaks() {
  showAllPeaks = !showAllPeaks;
  const btn = document.getElementById('toggle-peaks-btn');
  btn.innerHTML = `<i data-lucide="${showAllPeaks ? 'eye' : 'eye-off'}" class="w-3.5 h-3.5 text-forest-700"></i><span>Peaks: ${showAllPeaks ? 'On' : 'Off'}</span>`;
  Object.values(peakMarkers).forEach(m => {
    if (showAllPeaks) m.addTo(map);
    else if (map.hasLayer(m)) map.removeLayer(m);
  });
  lucide.createIcons();
}

function toggleMapLegend(forceState) {
  const card = document.getElementById('map-legend-card');
  if (!card) return;
  if (typeof forceState === 'boolean') {
    card.classList.toggle('hidden', !forceState);
  } else {
    card.classList.toggle('hidden');
  }
  lucide.createIcons();
}

function resetMapSelection() {
  activePeakId = null;
  closeMapPanel();
  resetRouteStyles();
  window.hidePhotoMarker();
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

  switchTab('map');

  setTimeout(() => {
    if (!map) return;
    const bounds = L.latLngBounds(routeCoords);
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
    }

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

function openMapPanel(peakId) {
  const p = getPeakById(peakId);
  if (!p) return;
  const s = computePeakStats()[p.id];

  document.getElementById('mp-name').textContent = p.name;
  document.getElementById('mp-meta').textContent = `${Number(p.elevation || 0).toLocaleString()} ft · ${p.range || 'Catskills'}`;
  document.getElementById('mp-req4').classList.toggle('hidden', !p.is_winter_four);

  const progress = getPeakPatchProgress(p, s);
  const seasonsStrip = renderSeasonBadges(p, s, { size: 'md', inactiveBg: 'bg-white' });
  const statusBadge = renderPeakStatusPill(p, s, progress);

  document.getElementById('mp-status-row').innerHTML = `${seasonsStrip}${statusBadge}`;

  const listEl = document.getElementById('mp-hikes');
  if (!s.hikes.length) {
    listEl.innerHTML = `<div class="text-xs text-slate-400 italic py-2">No hikes or attempts logged for this peak yet.</div>`;
  } else {
    listEl.innerHTML = s.hikes.map(({ hike: h, status, reason }) => {
      const hikerNames = (h.hikers || []).map(hk => escapeHtml(hk.firstname)).join(', ');
      const metrics = [
        h.distance_mi ? `${Number(h.distance_mi)} mi` : null,
        h.elevation_gain_ft ? `${Number(h.elevation_gain_ft).toLocaleString()} ft` : null
      ].filter(Boolean).join(' • ');
      const safeStrava = safeHttpUrl(h.strava_url);

      const thumbs = (h.photos && h.photos.length)
        ? `<div class="flex flex-wrap gap-2 mt-2">
            ${h.photos.map(ph => {
              const fullUrl = `/api/media/${encodeMediaKey(ph.r2_key)}`;
              const thumbUrl = `/api/media/${encodeMediaKey(getThumbKey(ph.r2_key))}`;
              const hasGps = ph.lat != null && ph.lng != null;
              const latNum = Number(ph.lat);
              const lngNum = Number(ph.lng);
              const hoverAttrs = hasGps && Number.isFinite(latNum) && Number.isFinite(lngNum)
                ? `onmouseenter="showPhotoMarker(${latNum}, ${lngNum})" onmouseleave="hidePhotoMarker()"`
                : '';
              const titleAttr = hasGps ? 'Hover or tap pin to locate on map' : 'No GPS data in photo';
              const pinBtn = hasGps && Number.isFinite(latNum) && Number.isFinite(lngNum)
                ? `<button type="button" onclick="event.stopPropagation(); pinPhotoLocation(${latNum}, ${lngNum})" title="Show photo location on map" aria-label="Show photo location on map" class="md:hidden w-full mt-1 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 flex items-center justify-center transition">
                    <i data-lucide="map-pin" class="w-3 h-3"></i>
                  </button>`
                : '';
              return `<div class="w-12 flex flex-col items-center">
                <img src="${escapeHtml(thumbUrl)}" loading="lazy" ${hoverAttrs} title="${escapeHtml(titleAttr)}" onclick="openLightbox('${escapeHtml(fullUrl)}')" alt="${escapeHtml(h.title)}" class="w-12 h-12 object-cover rounded-lg border ${hasGps ? 'border-rose-300 ring-1 ring-rose-200' : 'border-slate-200'} cursor-pointer hover:opacity-90 transition" />
                ${pinBtn}
              </div>`;
            }).join('')}
          </div>`
        : '';

      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
          <div class="flex items-start justify-between gap-2">
            <div class="text-sm font-bold text-forest-800">${escapeHtml(h.title)}</div>
            <span class="px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${status === 'reached' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
              ${status === 'reached' ? 'Reached' : 'Attempted'}
            </span>
          </div>
          <div class="text-[11px] font-semibold text-slate-500">${escapeHtml(h.date)}${reason ? ` · Reason: ${escapeHtml(reason)}` : ''}</div>
          ${metrics ? `<div class="text-xs text-slate-600 font-medium">${metrics}</div>` : ''}
          ${hikerNames ? `<div class="text-xs text-slate-500">Hikers: ${hikerNames}</div>` : ''}
          ${thumbs}
          <div class="flex flex-wrap gap-2 pt-1">
            ${safeStrava ? `<a href="${escapeHtml(safeStrava)}" target="_blank" rel="noopener" class="text-[11px] font-semibold text-orange-600 hover:underline">Strava ↗</a>` : ''}
            ${h.gpx_r2_key ? `<a href="/api/media/${escapeHtml(encodeMediaKey(h.gpx_r2_key))}" download class="text-[11px] font-semibold text-sky-700 hover:underline">Download GPX</a>` : ''}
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

window.pinPhotoLocation = function(lat, lng) {
  if (lat == null || lng == null || !map) return;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return;

  window.showPhotoMarker(latNum, lngNum);

  const panel = document.getElementById('map-panel');
  const isMobileSheetOpen = window.innerWidth < 768 && panel && !panel.classList.contains('hidden');
  if (isMobileSheetOpen) {
    // Shift map target downward by half the bottom sheet height so the pin sits in the visible upper area
    const targetPoint = map.project([latNum, lngNum], map.getZoom()).add([0, panel.offsetHeight / 2]);
    map.panTo(map.unproject(targetPoint, map.getZoom()), { animate: true });
  } else {
    map.panTo([latNum, lngNum], { animate: true });
  }
};

window.hidePhotoMarker = function() {
  if (photoHoverMarker && map) {
    map.removeLayer(photoHoverMarker);
    photoHoverMarker = null;
  }
};
