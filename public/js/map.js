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

    line.bindTooltip(`<strong>${h.title}</strong><br>${h.date}`, { sticky: true });
    routeLayers[h.id] = {
      casing,
      layer: line,
      isAttemptOnly: allAttempted,
      peakIds: linkedPeaks.map(p => Number(p.peak_id))
    };
  });

  // Draw Peak Markers
  PEAKS.forEach(p => {
    const s = stats[p.id];
    if (!s) return;
    const isInaccessible = p.is_accessible === 0;
    const anyDone = s.totalReached >= 1;
    const hasWinter = s.winterReached >= 1;
    const hasRepeatWithWinter = hasWinter && s.totalReached >= 2;
    const attemptedOnly = !anyDone && s.totalAttempts > 0;

    let bgClass = 'bg-slate-500';
    if (isInaccessible && !anyDone) {
      bgClass = 'bg-rose-700 opacity-75';
    } else if (hasWinter && !s.summerDone && s.totalReached === 1) {
      bgClass = 'bg-blue-600';
    } else if (anyDone) {
      bgClass = hasWinter && !s.summerDone ? 'bg-blue-600' : 'bg-emerald-600';
    } else if (attemptedOnly) {
      bgClass = 'bg-orange-500';
    }

    const ringClass = hasRepeatWithWinter ? 'gold-ring' : '';
    const isReqWinter = Boolean(p.is_winter_four);
    const elev = Number(p.elevation || 0);
    const symbol = isInaccessible && !anyDone ? '✕' : (isReqWinter ? '★' : '▲');

    const icon = L.divIcon({
      className: '',
      html: `<div class="peak-marker ${bgClass} ${ringClass}" style="width:24px;height:24px;" title="${p.name} (${elev} ft)${isInaccessible ? ' — Inaccessible' : ''}">${symbol}</div>`,
      iconSize: [24, 24],
      iconAnchor: [12, 12]
    });

    const marker = L.marker([p.lat, p.lng], { icon });
    if (showAllPeaks) marker.addTo(map);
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

function toggleMapLegend() {
  const card = document.getElementById('map-legend-card');
  if (card) {
    card.classList.toggle('hidden');
    lucide.createIcons();
  }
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

function getThumbKey(r2Key) {
  return r2Key.endsWith('.webp') ? r2Key.replace(/\.webp$/, '_thumb.webp') : r2Key;
}

function openMapPanel(peakId) {
  const p = getPeakById(peakId);
  if (!p) return;
  const s = computePeakStats()[p.id];
  const isInaccessible = p.is_accessible === 0;

  document.getElementById('mp-name').textContent = p.name;
  document.getElementById('mp-meta').textContent = `${Number(p.elevation || 0).toLocaleString()} ft · ${p.range || 'Catskills'}`;
  document.getElementById('mp-req4').classList.toggle('hidden', !p.is_winter_four);

  // Build 4-season strip + matching status pill
  const required = p.is_winter_four ? 2 : 1;
  let patchDone = 0;
  let needsWinter = false;
  if (p.is_winter_four) {
    if (s.winterReached >= 1) {
      patchDone = Math.min(s.totalReached, 2);
    } else {
      patchDone = Math.min(s.totalReached, 1);
      needsWinter = true;
    }
  } else {
    patchDone = Math.min(s.totalReached, 1);
  }
  const patchComplete = !isInaccessible && patchDone >= required;
  const anyDone = s.totalReached >= 1;

  const seasonMeta = [
    { key: 'spring', label: 'Spring', icon: 'sprout',    active: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    { key: 'summer', label: 'Summer', icon: 'sun',       active: 'bg-amber-100 text-amber-700 border-amber-200' },
    { key: 'fall',   label: 'Fall',   icon: 'leaf',      active: 'bg-orange-100 text-orange-700 border-orange-200' },
    { key: 'winter', label: 'Winter', icon: 'snowflake', active: 'bg-sky-100 text-sky-700 border-sky-200' }
  ];

  const seasonsStrip = `
    <div class="inline-flex items-center gap-1 whitespace-nowrap">
      ${seasonMeta.map(m => {
        const dateDone = s.seasons[m.key];
        const isReqWinterUnmet = m.key === 'winter' && p.is_winter_four && !s.winterDone && !isInaccessible;
        const classes = dateDone
          ? `${m.active} border`
          : isReqWinterUnmet
            ? 'bg-white text-slate-300 border border-dashed border-sky-400'
            : 'bg-white text-slate-300 border border-slate-200/80';
        const tip = dateDone
          ? `${m.label}: ${dateDone}`
          : isReqWinterUnmet
            ? `${m.label}: Required for patch`
            : `${m.label}: Not climbed yet`;
        return `<span title="${tip}" class="inline-flex items-center justify-center w-6 h-6 rounded-md ${classes} transition">
          <i data-lucide="${m.icon}" class="w-3.5 h-3.5"></i>
        </span>`;
      }).join('')}
    </div>`;

  let statusBadge;
  if (isInaccessible && !anyDone) {
    statusBadge = `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap"><i data-lucide="lock" class="w-3 h-3 shrink-0"></i> Inaccessible</span>`;
  } else if (patchComplete) {
    statusBadge = `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 whitespace-nowrap"><i data-lucide="check-circle-2" class="w-3 h-3 shrink-0"></i> Completed${p.is_winter_four ? ' (2/2)' : ''}</span>`;
  } else if (p.is_winter_four && patchDone === 1) {
    statusBadge = `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 whitespace-nowrap"><i data-lucide="clock" class="w-3 h-3 shrink-0"></i> ${needsWinter ? 'Needs Winter (1/2)' : 'Needs Repeat (1/2)'}</span>`;
  } else if (s.totalAttempts > 0) {
    statusBadge = `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 whitespace-nowrap"><i data-lucide="alert-circle" class="w-3 h-3 shrink-0"></i> Attempted</span>`;
  } else {
    statusBadge = `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 whitespace-nowrap"><i data-lucide="x-circle" class="w-3 h-3 shrink-0 text-slate-400"></i> Remaining</span>`;
  }

  document.getElementById('mp-status-row').innerHTML = `${seasonsStrip}${statusBadge}`;

  const listEl = document.getElementById('mp-hikes');
  if (!s.hikes.length) {
    listEl.innerHTML = `<div class="text-xs text-slate-400 italic py-2">No hikes or attempts logged for this peak yet.</div>`;
  } else {
    listEl.innerHTML = s.hikes.map(({ hike: h, status, reason }) => {
      const hikerNames = (h.hikers || []).map(hk => hk.firstname).join(', ');
      const metrics = [
        h.distance_mi ? `${Number(h.distance_mi)} mi` : null,
        h.elevation_gain_ft ? `${Number(h.elevation_gain_ft).toLocaleString()} ft` : null
      ].filter(Boolean).join(' • ');

      const thumbs = (h.photos && h.photos.length)
        ? `<div class="flex flex-wrap gap-2 mt-2">
            ${h.photos.map(ph => {
              const fullUrl = `/api/media/${encodeURIComponent(ph.r2_key)}`;
              const thumbUrl = `/api/media/${encodeURIComponent(getThumbKey(ph.r2_key))}`;
              const hasGps = ph.lat != null && ph.lng != null;
              const hoverAttrs = hasGps
                ? `onmouseenter="showPhotoMarker(${ph.lat}, ${ph.lng})" onmouseleave="hidePhotoMarker()"`
                : '';
              const titleAttr = hasGps ? 'Hover or tap pin to locate on map' : 'No GPS data in photo';
              const pinBtn = hasGps
                ? `<button type="button" onclick="event.stopPropagation(); pinPhotoLocation(${ph.lat}, ${ph.lng})" title="Show photo location on map" aria-label="Show photo location on map" class="md:hidden w-full mt-1 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 flex items-center justify-center transition">
                    <i data-lucide="map-pin" class="w-3 h-3"></i>
                  </button>`
                : '';
              return `<div class="w-12 flex flex-col items-center">
                <img src="${thumbUrl}" loading="lazy" ${hoverAttrs} title="${titleAttr}" onclick="openLightbox('${fullUrl}')" alt="${h.title}" class="w-12 h-12 object-cover rounded-lg border ${hasGps ? 'border-rose-300 ring-1 ring-rose-200' : 'border-slate-200'} cursor-pointer hover:opacity-90 transition" />
                ${pinBtn}
              </div>`;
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