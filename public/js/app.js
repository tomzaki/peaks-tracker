// Application state (hydrated from Cloudflare D1)
let PEAKS = [];
let hikes = [];
let HIKERS = [];
let selectedHikerIds = new Set();

let currentTab = 'peaks';
let peakStatusFilter = 'all';

// Peak table sorting state
let peakSortCol = 'elevation';
let peakSortDir = 'desc'; // 'asc' | 'desc'

// Modal temp state
let tempGpxFile = null;
let tempRoute = null;
let tempPhotoFiles = [];

// Hiker filter state
let selectedHikerFilter = ''; // '' means All

function setHikerFilter(hikerKey) {
  selectedHikerFilter = hikerKey || '';
  renderHikerSlicer();
  renderHikesList();
}

function renderHikerSlicer() {
  const el = document.getElementById('hike-hiker-slicer');
  if (!el) return;

  const roster = [
    { key: '',       label: 'All',    match: null },
    { key: 'tom',    label: 'Tom',    match: (f, l) => f === 'tom' && l.startsWith('z') },
    { key: 'jamie',  label: 'Jamie',  match: (f, l) => f === 'jamie' && l.startsWith('k') },
    { key: 'alaina', label: 'Alaina', match: (f, l) => f === 'alaina' && l.startsWith('z') },
    { key: 'faith',  label: 'Faith',  match: (f, l) => f === 'faith' && l.startsWith('z') },
    { key: 'chris',  label: 'Chris',  match: (f, l) => f === 'chris' && l.startsWith('k') }
  ];

  // Count unique reached peaks per hiker
  const peakSets = {};
  roster.forEach(r => { if (r.key) peakSets[r.key] = new Set(); });

  hikes.forEach(h => {
    const reachedPeakIds = (h.peaks || [])
      .filter(hp => hp.status === 'reached')
      .map(hp => hp.peak_id);

    (h.hikers || []).forEach(hk => {
      const f = (hk.firstname || '').trim().toLowerCase();
      const l = (hk.lastname || '').trim().toLowerCase();
      const found = roster.find(r => r.match && r.match(f, l));
      if (found) {
        reachedPeakIds.forEach(pid => peakSets[found.key].add(String(pid)));
      }
    });
  });

  el.innerHTML = roster.map(r => {
    const active = selectedHikerFilter === r.key;
    const countHtml = r.key
      ? `<span class="inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded-full text-[10px] font-bold tabular-nums ${
          active
            ? 'bg-emerald-100 text-emerald-800'
            : 'bg-slate-200/80 text-slate-600'
        }">${peakSets[r.key].size}</span>`
      : '';

    return `
      <button type="button" onclick="setHikerFilter('${r.key}')"
        class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
          active
            ? 'bg-white text-forest-900 shadow-sm'
            : 'text-slate-600 hover:text-forest-900 hover:bg-white/60'
        }">
        <span>${r.label}</span>${countHtml}
      </button>`;
  }).join('');
}

function sortPeaksBy(col) {
  if (peakSortCol === col) {
    peakSortDir = peakSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    peakSortCol = col;
    // Default numeric/date columns to descending, text columns to ascending
    peakSortDir = ['elevation', 'seasons', 'date', 'attempts'].includes(col) ? 'desc' : 'asc';
  }

  // Update arrow indicators in <thead>
  document.querySelectorAll('[id^="sort-icon-"]').forEach(el => {
    el.textContent = '';
    el.className = 'ml-1 text-white/40';
  });
  const activeIcon = document.getElementById(`sort-icon-${col}`);
  if (activeIcon) {
    activeIcon.textContent = peakSortDir === 'asc' ? '↑' : '↓';
    activeIcon.className = 'ml-1 text-emerald-300';
  }

  renderPeaksTable();
}
function isWinterDate(dateStr) {
  if (!dateStr) return false;
  const parts = dateStr.split('-');
  if (parts.length !== 3) return false;
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (m === 1 || m === 2) return true;
  if (m === 12 && d >= 21) return true;
  if (m === 3 && d <= 21) return true;
  return false;
}

function getDisplaySeason(dateStr) {
  if (!dateStr) return 'summer';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return 'summer';
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);

  if (m === 1 || m === 2 || (m === 12 && d >= 21) || (m === 3 && d <= 21)) {
    return 'winter';
  }
  if (m === 4 || m === 5 || (m === 3 && d >= 22) || (m === 6 && d <= 20)) {
    return 'spring';
  }
  if (m === 7 || m === 8 || (m === 6 && d >= 21) || (m === 9 && d <= 20)) {
    return 'summer';
  }
  return 'fall'; // Sep 21 – Dec 20
}

function getPeakById(id) {
  return PEAKS.find(p => Number(p.id) === Number(id));
}

function getDefaultHikerIds() {
  return HIKERS
    .filter(h => ['tom', 'thomas', 'jamie'].includes((h.firstname || '').toLowerCase()))
    .map(h => h.id);
}

function computePeakStats() {
  const stats = {};
  PEAKS.forEach(p => {
    stats[p.id] = {
      summerDone: false, summerDate: null, summerAttempts: 0,
      winterDone: false, winterDate: null, winterAttempts: 0,
      totalReached: 0, winterReached: 0,
      totalAttempts: 0, lastDate: null,
      seasons: { spring: null, summer: null, fall: null, winter: null },
      hikes: []
    };
  });

  const sortedHikes = [...hikes].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  sortedHikes.forEach(h => {
    (h.peaks || []).forEach(hp => {
      const s = stats[hp.peak_id];
      if (!s) return;
      const winter = hp.season ? hp.season === 'winter' : isWinterDate(h.date);
      const dispSeason = getDisplaySeason(h.date); // 'spring' | 'summer' | 'fall' | 'winter'

      s.totalAttempts++;
      s.hikes.push({ hike: h, status: hp.status, reason: hp.reason });

      if (hp.status === 'reached') {
        s.totalReached++;
        if (winter) s.winterReached++;
        if (!s.seasons[dispSeason]) s.seasons[dispSeason] = h.date;
        if (!s.lastDate || (h.date && h.date > s.lastDate)) s.lastDate = h.date;
      }

      if (winter) {
        s.winterAttempts++;
        if (hp.status === 'reached') {
          s.winterDone = true;
          if (!s.winterDate) s.winterDate = h.date;
        }
      } else {
        s.summerAttempts++;
        if (hp.status === 'reached') {
          s.summerDone = true;
          if (!s.summerDate) s.summerDate = h.date;
        }
      }
    });
  });

  return stats;
}

const TAB_PATHS = {
  peaks: '/',
  hikes: '/hikes',
  map: '/map'
};

function getTabFromPath(pathname) {
  if (pathname === '/hikes' || pathname === '/hikes/') return 'hikes';
  if (pathname === '/map' || pathname === '/map/') return 'map';
  return 'peaks';
}

function syncHeaderHeight() {
  const header = document.getElementById('site-header');
  if (header) {
    document.documentElement.style.setProperty('--header-height', `${header.offsetHeight}px`);
  }
}

function updateNavPill(tab = currentTab) {
  const pill = document.getElementById('nav-pill-indicator');
  const activeBtn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
  if (!pill || !activeBtn) return;

  pill.style.left = '0px';
  pill.style.width = `${activeBtn.offsetWidth}px`;
  pill.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
}

function switchTab(tab, pushHistory = true) {
  currentTab = tab;
  document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
  document.getElementById(`view-${tab}`).classList.remove('hidden');

  document.querySelectorAll('.tab-btn').forEach(btn => {
    const isActive = btn.dataset.tab === tab;
    btn.className = isActive
      ? 'tab-btn relative z-10 flex-1 lg:flex-initial justify-center px-2 sm:px-4 py-1.5 text-[11px] sm:text-sm font-bold rounded-full text-white transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap'
      : 'tab-btn relative z-10 flex-1 lg:flex-initial justify-center px-2 sm:px-4 py-1.5 text-[11px] sm:text-sm font-semibold rounded-full text-emerald-100/75 hover:text-white transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap';
  });

  requestAnimationFrame(() => updateNavPill(tab));

  if (pushHistory && window.location.pathname !== TAB_PATHS[tab]) {
    window.history.pushState({ tab }, '', TAB_PATHS[tab]);
  }

  if (tab === 'map') initOrRefreshMap();
  lucide.createIcons();
}

window.addEventListener('resize', () => {
  syncHeaderHeight();
  updateNavPill();
});

// Handle browser Back / Forward buttons
window.addEventListener('popstate', () => {
  switchTab(getTabFromPath(window.location.pathname), false);
});

function updateHeaderStats() {
  const stats = computePeakStats();
  const activePeaks = PEAKS.filter(p => p.is_accessible !== 0);
  const totalPeaks = activePeaks.length; // 33

  let baseDone = 0;
  let winterCount = 0;
  let req4Count = 0;
  let patchDone = 0;

  activePeaks.forEach(p => {
    const s = stats[p.id];
    if (s.totalReached >= 1) baseDone++;
    if (s.winterReached >= 1) winterCount++;

    if (p.is_winter_four) {
      if (s.winterReached >= 1) {
        req4Count++;
        patchDone += Math.min(s.totalReached, 2);
      } else {
        patchDone += Math.min(s.totalReached, 1);
      }
    } else {
      patchDone += Math.min(s.totalReached, 1);
    }
  });

  const patchTotal = totalPeaks + 4; // 33 + 4 = 37

  // Dashboard cards
  const patchPct = patchTotal ? Math.round((patchDone / patchTotal) * 100) : 0;
  const wPct = totalPeaks ? Math.round((winterCount / totalPeaks) * 100) : 0;
  const rPct = Math.round((req4Count / 4) * 100);
  const totalEntriesDone = baseDone + winterCount;
  const tPct = totalPeaks ? Math.round((totalEntriesDone / (totalPeaks * 2)) * 100) : 0;

  // Card 1: Standard Patch (Required for Patch)
  document.getElementById('card-summer-pct').textContent = `${patchPct}%`;
  document.getElementById('card-summer-count').textContent = `${patchDone} / ${patchTotal} Peaks Climbed`;
  document.getElementById('bar-summer').style.width = `${patchPct}%`;

  // Card 2: Winter Round
  document.getElementById('card-winter-pct').textContent = `${wPct}%`;
  document.getElementById('card-winter-count').textContent = `${winterCount} / ${totalPeaks} Winter`;
  document.getElementById('bar-winter').style.width = `${wPct}%`;

  // Card 3: Required Winter 4 (now requires 2 climbs total incl. 1 winter)
  document.getElementById('card-req4-count').textContent = `${req4Count} / 4`;
  document.getElementById('bar-req4').style.width = `${rPct}%`;

  // Card 4: Combined Entries
  document.getElementById('card-entries-done').textContent = `${totalEntriesDone} / ${totalPeaks * 2}`;
  document.getElementById('bar-total').style.width = `${tPct}%`;
}

function setPeakStatusFilter(val) {
  peakStatusFilter = val;
  document.querySelectorAll('.status-filter-btn').forEach(b => {
    b.className = b.dataset.status === val
      ? 'status-filter-btn shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg bg-white text-forest-800 shadow-sm transition'
      : 'status-filter-btn shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 transition';
  });
  renderPeaksTable();
}

function viewHikesForPeak(peakName) {
  switchTab('hikes');
  const searchInput = document.getElementById('hike-search');
  if (searchInput) {
    searchInput.value = peakName;
  }
  const hikerFilter = document.getElementById('hike-hiker-filter');
  if (hikerFilter) {
    hikerFilter.value = '';
  }
  renderHikesList();
}

function renderPeaksTable() {
  const q = (document.getElementById('peak-search').value || '').trim().toLowerCase();
  const stats = computePeakStats();
  const rows = [];

  const statusRank = p => {
    const s = stats[p.id];
    const isInaccessible = p.is_accessible === 0;
    const required = p.is_winter_four ? 2 : 1;
    const patchDone = p.is_winter_four
      ? (s.winterReached >= 1 ? Math.min(s.totalReached, 2) : Math.min(s.totalReached, 1))
      : Math.min(s.totalReached, 1);

    if (!isInaccessible && patchDone >= required) return 4; // Completed
    if (p.is_winter_four && patchDone === 1) return 3;      // Needs Repeat / Winter (1/2)
    if (s.totalAttempts > 0) return 2;                      // Attempted
    if (!isInaccessible) return 1;                          // Remaining
    return 0;                                               // Inaccessible
  };

  const countSeasons = p => {
    const ss = stats[p.id].seasons;
    return [ss.spring, ss.summer, ss.fall, ss.winter].filter(Boolean).length;
  };

  const dir = peakSortDir === 'asc' ? 1 : -1;
  const sortedPeaks = [...PEAKS].sort((a, b) => {
    const sa = stats[a.id];
    const sb = stats[b.id];
    let cmp = 0;

    switch (peakSortCol) {
      case 'name':
        cmp = (a.name || '').localeCompare(b.name || '');
        break;
      case 'seasons':
        cmp = countSeasons(a) - countSeasons(b);
        break;
      case 'elevation':
        cmp = Number(a.elevation || 0) - Number(b.elevation || 0);
        break;
      case 'range':
        cmp = (a.range || 'Catskills').localeCompare(b.range || 'Catskills');
        break;
      case 'status':
        cmp = statusRank(a) - statusRank(b);
        break;
      case 'date': {
        const da = sa.lastDate || '';
        const db = sb.lastDate || '';
        if (!da && !db) cmp = 0;
        else if (!da) return 1;  // Keep unclimbed peaks at the bottom
        else if (!db) return -1;
        else cmp = da.localeCompare(db);
        break;
      }
      case 'attempts':
        cmp = sa.totalAttempts - sb.totalAttempts;
        break;
      default:
        cmp = Number(a.elevation || 0) - Number(b.elevation || 0);
    }

    // Tie-break by elevation descending
    return cmp !== 0 ? cmp * dir : Number(b.elevation || 0) - Number(a.elevation || 0);
  });

  const seasonMeta = [
    { key: 'spring', label: 'Spring', icon: 'sprout',    active: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    { key: 'summer', label: 'Summer', icon: 'sun',       active: 'bg-amber-100 text-amber-700 border-amber-200' },
    { key: 'fall',   label: 'Fall',   icon: 'leaf',      active: 'bg-orange-100 text-orange-700 border-orange-200' },
    { key: 'winter', label: 'Winter', icon: 'snowflake', active: 'bg-sky-100 text-sky-700 border-sky-200' }
  ];

  sortedPeaks.forEach(p => {
    const s = stats[p.id];
    const rangeLabel = p.range || 'Catskills';
    const isInaccessible = p.is_accessible === 0;

    if (q && !(`${p.name} ${rangeLabel}`.toLowerCase().includes(q))) return;

    // Standard 37-climb patch progress for this peak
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

    // Status filter
    if (peakStatusFilter === 'completed' && !anyDone) return;
    if (peakStatusFilter === 'remaining' && (anyDone || isInaccessible)) return;
    if (peakStatusFilter === 'patch_remaining' && (patchComplete || isInaccessible)) return;
    if (peakStatusFilter === 'req4' && !p.is_winter_four) return;

    // Compact 4-season icon strip
    const seasonsStrip = `
      <div class="inline-flex items-center gap-1 whitespace-nowrap">
        ${seasonMeta.map(m => {
          const dateDone = s.seasons[m.key];
          const isReqWinterUnmet = m.key === 'winter' && p.is_winter_four && !s.winterDone && !isInaccessible;
          const classes = dateDone
            ? `${m.active} border`
            : isReqWinterUnmet
              ? 'bg-slate-50 text-slate-300 border border-dashed border-sky-400'
              : 'bg-slate-50 text-slate-300 border border-slate-200/80';
          const tip = dateDone
            ? `${m.label}: ${dateDone}`
            : isReqWinterUnmet
              ? `${m.label}: Required for patch`
              : `${m.label}: Not climbed yet`;
          return `<span title="${tip}" class="inline-flex items-center justify-center w-5 h-5 rounded-md ${classes} transition">
            <i data-lucide="${m.icon}" class="w-3 h-3"></i>
          </span>`;
        }).join('')}
      </div>`;

    // Status badge (all single-line with matching icons)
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

    const reqBadge = p.is_winter_four
      ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-800 border border-amber-300 text-[10px] font-bold whitespace-nowrap">REQ W4</span>`
      : '';

    const safeName = p.name.replace(/'/g, "\\'");
    const attemptsHtml = s.totalAttempts > 0
      ? `<button type="button" onclick="viewHikesForPeak('${safeName}')" title="View hikes for ${p.name}" class="px-2 py-0.5 rounded-full text-xs font-bold bg-forest-100 text-forest-800 hover:bg-forest-200 hover:underline transition cursor-pointer">${s.totalAttempts}</button>`
      : `<span class="px-2 py-0.5 rounded-full text-xs font-bold text-slate-400">0</span>`;

    rows.push(`
      <tr class="${isInaccessible ? 'opacity-60 bg-slate-50/60' : 'hover:bg-forest-50/60'} transition">
        <td class="py-2.5 pl-5 pr-3 font-bold text-slate-800 whitespace-nowrap">${p.name}${reqBadge}</td>
        <td class="py-2 px-3 whitespace-nowrap">${seasonsStrip}</td>
        <td class="py-2 px-3 font-mono text-xs text-slate-600 whitespace-nowrap">${Number(p.elevation).toLocaleString()} ft</td>
        <td class="py-2 px-3 text-xs text-slate-500 whitespace-nowrap">${rangeLabel}</td>
        <td class="py-2 px-3 whitespace-nowrap">${statusBadge}</td>
        <td class="py-2 px-3 text-xs text-slate-600 whitespace-nowrap">${s.lastDate || '—'}</td>
        <td class="py-2 px-3 text-center whitespace-nowrap">${attemptsHtml}</td>
        <td class="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">
          <div class="inline-flex items-center justify-end gap-1">
            <button type="button" onclick="focusPeakOnMap(${p.id})" title="View on Map" aria-label="View on Map" class="p-1 rounded-lg text-forest-700 hover:bg-forest-100 transition">
              <i data-lucide="map" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="openHikeModalForPeak(${p.id}, ${needsWinter})" title="Log Hike" aria-label="Log Hike" class="admin-only p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition">
              <i data-lucide="plus" class="w-4 h-4"></i>
            </button>
          </div>
        </td>
      </tr>
    `);
  });

  document.getElementById('peaks-tbody').innerHTML = rows.length
    ? rows.join('')
    : `<tr><td colspan="8" class="py-10 text-center text-slate-400 text-sm">No peaks match your current filters.</td></tr>`;

  lucide.createIcons();
}

function getThumbKey(r2Key) {
  return r2Key.endsWith('.webp') ? r2Key.replace(/\.webp$/, '_thumb.webp') : r2Key;
}

function renderHikeStats() {
  const totalEl = document.getElementById('hk-stat-total');
  if (!totalEl) return;

  const totalHikes = hikes.length;
  totalEl.textContent = totalHikes;

  // Unique hiking partners (excluding Tom Zaki)
  const partnerSet = new Set();
  let soloCount = 0;
  hikes.forEach(h => {
    const others = (h.hikers || []).filter(hk => {
      const full = `${hk.firstname || ''} ${hk.lastname || ''}`.trim().toLowerCase();
      return full !== 'tom zaki' && (hk.firstname || '').trim().toLowerCase() !== 'tom';
    });
    if (others.length === 0) soloCount++;
    others.forEach(hk => partnerSet.add(String(hk.id)));
  });
  document.getElementById('hk-stat-partners').textContent =
    `${partnerSet.size} hiking partner${partnerSet.size === 1 ? '' : 's'}`;
  document.getElementById('hk-stat-solo').textContent =
    `${totalHikes - soloCount} group · ${soloCount} solo`;

  // Distance stats
  const dists = hikes.map(h => Number(h.distance_mi)).filter(n => Number.isFinite(n) && n > 0);
  const dTotal = dists.reduce((a, b) => a + b, 0);
  document.getElementById('hk-stat-dist-total').textContent = dTotal.toFixed(1);
  if (dists.length) {
    const dMin = Math.min(...dists).toFixed(1);
    const dMax = Math.max(...dists).toFixed(1);
    const dAvg = (dTotal / dists.length).toFixed(1);
    document.getElementById('hk-stat-dist-mmm').textContent =
      `Min ${dMin} · Avg ${dAvg} · Max ${dMax} mi`;
  }

  // Elevation stats
  const elevs = hikes.map(h => Number(h.elevation_gain_ft)).filter(n => Number.isFinite(n) && n > 0);
  const eTotal = elevs.reduce((a, b) => a + b, 0);
  document.getElementById('hk-stat-elev-total').textContent = Math.round(eTotal).toLocaleString();
  if (elevs.length) {
    const eMin = Math.round(Math.min(...elevs)).toLocaleString();
    const eMax = Math.round(Math.max(...elevs)).toLocaleString();
    const eAvg = Math.round(eTotal / elevs.length).toLocaleString();
    document.getElementById('hk-stat-elev-mmm').textContent =
      `Min ${eMin} · Avg ${eAvg} · Max ${eMax} ft`;
  }

  // Hikes by Season (pill-matched colors + icon/count)
  const counts = { spring: 0, summer: 0, fall: 0, winter: 0 };
  hikes.forEach(h => {
    const s = getDisplaySeason(h.date) || 'summer';
    if (counts[s] !== undefined) counts[s]++;
  });

const seasonUI = [
    { key: 'spring', label: 'Spring', icon: 'sprout',    bar: 'bg-emerald-400', pill: 'bg-emerald-100 text-emerald-800 border-emerald-200/80' },
    { key: 'summer', label: 'Summer', icon: 'sun',       bar: 'bg-amber-400',   pill: 'bg-amber-100 text-amber-800 border-amber-200/80' },
    { key: 'fall',   label: 'Fall',   icon: 'leaf',      bar: 'bg-orange-400',  pill: 'bg-orange-100 text-orange-800 border-orange-200/80' },
    { key: 'winter', label: 'Winter', icon: 'snowflake', bar: 'bg-sky-400',     pill: 'bg-sky-100 text-sky-800 border-sky-200/80' }
  ];

  const barEl = document.getElementById('hk-stat-seasons-bar');
  const legendEl = document.getElementById('hk-stat-seasons-legend');

  if (totalHikes > 0) {
    barEl.innerHTML = seasonUI
      .filter(s => counts[s.key] > 0)
      .map(s => {
        const pct = (counts[s.key] / totalHikes) * 100;
        return `<div class="${s.bar} first:rounded-l-full last:rounded-r-full transition-all" style="width:${pct}%" title="${s.label}: ${counts[s.key]} (${Math.round(pct)}%)"></div>`;
      }).join('');

    legendEl.innerHTML = seasonUI.map(s => {
      const n = counts[s.key];
      const pct = Math.round((n / totalHikes) * 100);
      const pillClasses = n > 0
        ? s.pill
        : 'bg-slate-50 text-slate-300 border-slate-100';
      return `
        <div class="inline-flex items-center justify-center gap-1 py-0.5 rounded-lg border ${pillClasses}" title="${s.label}: ${n} hikes (${pct}%)">
          <i data-lucide="${s.icon}" class="w-3.5 h-3.5 shrink-0"></i>
          <span class="text-xs font-bold tabular-nums">${n}</span>
        </div>`;
    }).join('');
  } else {
    barEl.innerHTML = '';
    legendEl.innerHTML = '';
  }
}

function renderHikesList() {
  const q = (document.getElementById('hike-search')?.value || '').trim().toLowerCase();
  const container = document.getElementById('hikes-list');
  if (!container) return;

  renderHikeStats();
  renderHikerSlicer();

  const seasonBadgeMeta = {
    spring: { icon: 'sprout',    classes: 'bg-emerald-100 text-emerald-800' },
    summer: { icon: 'sun',       classes: 'bg-amber-100 text-amber-800' },
    fall:   { icon: 'leaf',      classes: 'bg-orange-100 text-orange-800' },
    winter: { icon: 'snowflake', classes: 'bg-sky-100 text-sky-800' }
  };

  const filtered = [...hikes]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .filter(h => {
      if (selectedHikerFilter) {
        const hasHiker = (h.hikers || []).some(hk => {
          const f = (hk.firstname || '').trim().toLowerCase();
          return f === selectedHikerFilter;
        });
        if (!hasHiker) return false;
      }
      if (!q) return true;
      const peakNames = (h.peaks || []).map(hp => getPeakById(hp.peak_id)?.name || '').join(' ');
      const hikerNames = (h.hikers || []).map(hk => `${hk.firstname} ${hk.lastname || ''}`).join(' ');
      const hay = `${h.title || ''} ${h.notes || ''} ${h.date || ''} ${peakNames} ${hikerNames}`.toLowerCase();
      return hay.includes(q);
    });

  if (!filtered.length) {
    container.innerHTML = `
      <div class="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400 text-sm">
        No hikes match your current filters.
      </div>`;
    lucide.createIcons();
    return;
  }

  container.innerHTML = filtered.map(h => {
    const dispSeason = getDisplaySeason(h.date) || 'summer';
    const sMeta = seasonBadgeMeta[dispSeason] || seasonBadgeMeta.summer;

    const seasonPill = `
      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${sMeta.classes}">
        <i data-lucide="${sMeta.icon}" class="w-3 h-3"></i>
        ${dispSeason}
      </span>`;

    const peakBadges = (h.peaks || []).map(hp => {
      const p = getPeakById(hp.peak_id);
      if (!p) return '';
      const reached = hp.status === 'reached';
      return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
        reached
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-amber-100 text-amber-800'
      }">
        <i data-lucide="${reached ? 'check' : 'alert-circle'}" class="w-3 h-3"></i>
        ${p.name}${!reached && hp.reason ? ` (${hp.reason})` : ''}
      </span>`;
    }).join('');

    const hikerNames = (h.hikers || []).map(hk => hk.firstname).join(', ');
    const metricsHtml = [
      h.distance_mi ? `<span class="inline-flex items-center gap-1"><i data-lucide="footprints" class="w-3.5 h-3.5 text-slate-400"></i>${Number(h.distance_mi)} mi</span>` : '',
      h.elevation_gain_ft ? `<span class="inline-flex items-center gap-1"><i data-lucide="trending-up" class="w-3.5 h-3.5 text-slate-400"></i>${Number(h.elevation_gain_ft).toLocaleString()} ft gain</span>` : '',
      hikerNames ? `<span class="inline-flex items-center gap-1"><i data-lucide="users" class="w-3.5 h-3.5 text-slate-400"></i>${hikerNames}</span>` : ''
    ].filter(Boolean).join('');

    const photosHtml = (h.photos && h.photos.length)
      ? `<div class="flex flex-wrap gap-2 pt-2">
          ${h.photos.map(ph => {
            const fullUrl = `/api/media/${encodeURIComponent(ph.r2_key)}`;
            const thumbKey = typeof getThumbKey === 'function' ? getThumbKey(ph.r2_key) : ph.r2_key;
            const thumbUrl = `/api/media/${encodeURIComponent(thumbKey)}`;
            return `<img src="${thumbUrl}" onerror="this.onerror=null;this.src='${fullUrl}';" loading="lazy" onclick="openLightbox('${fullUrl}')" alt="${h.title}" class="w-20 h-20 object-cover rounded-xl border border-slate-200 cursor-pointer hover:opacity-90 transition" />`;
          }).join('')}
        </div>`
      : '';

    return `
      <article class="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-2.5">
        <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
          <div class="space-y-1">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-mono text-xs font-semibold text-slate-500">${h.date || '—'}</span>
              ${seasonPill}
            </div>
            <h3 class="text-base font-extrabold text-forest-900">${h.title}</h3>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap sm:justify-end shrink-0">
            ${h.simplified_geojson ? `
              <button type="button" onclick="zoomToHikeRoute('${h.id}')"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 text-xs font-semibold transition whitespace-nowrap">
                <i data-lucide="map" class="w-3.5 h-3.5"></i>
                View on Map
              </button>
            ` : ''}
            ${h.gpx_r2_key ? `
              <a href="/api/media/${encodeURIComponent(h.gpx_r2_key)}" download
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition whitespace-nowrap">
                <i data-lucide="download" class="w-3.5 h-3.5"></i>
                Download GPX
              </a>
            ` : ''}
            ${h.strava_url ? `
              <a href="${h.strava_url}" target="_blank" rel="noopener"
                class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-xs font-semibold transition whitespace-nowrap">
                <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
                Strava
              </a>
            ` : ''}
            <button type="button" onclick="openEditHikeModal('${h.id}')" title="Edit hike"
              class="admin-only p-1.5 rounded-lg text-slate-400 hover:text-forest-800 hover:bg-slate-100 transition">
              <i data-lucide="pencil" class="w-4 h-4"></i>
            </button>
            <button type="button" onclick="deleteHike('${h.id}')" title="Delete hike"
              class="admin-only p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition">
              <i data-lucide="trash-2" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        ${metricsHtml ? `<div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-500">${metricsHtml}</div>` : ''}
        ${peakBadges ? `<div class="flex flex-wrap gap-1.5 pt-0.5">${peakBadges}</div>` : ''}
        ${h.notes ? `<p class="text-sm text-slate-600 leading-relaxed whitespace-pre-line">${h.notes}</p>` : ''}
        ${photosHtml}
      </article>`;
  }).join('');

  lucide.createIcons();
}

function renderHikerChips() {
  const container = document.getElementById('hf-hikers-container');
  if (!container) return;
  if (!HIKERS.length) {
    container.innerHTML = `<span class="text-xs text-slate-400 italic">No hikers in database yet. Add one above.</span>`;
    return;
  }

  const priority = ['tom', 'jamie'];
  const sorted = [...HIKERS].sort((a, b) => {
    const aFirst = (a.firstname || '').trim().toLowerCase();
    const bFirst = (b.firstname || '').trim().toLowerCase();
    const aIdx = priority.indexOf(aFirst);
    const bIdx = priority.indexOf(bFirst);

    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;

    const firstCmp = aFirst.localeCompare(bFirst);
    if (firstCmp !== 0) return firstCmp;
    return (a.lastname || '').trim().toLowerCase().localeCompare((b.lastname || '').trim().toLowerCase());
  });

  container.innerHTML = sorted.map(h => {
    const active = selectedHikerIds.has(h.id);
    const label = `${h.firstname}${h.lastname ? ' ' + h.lastname : ''}`;
    return `<button type="button" onclick="toggleHikerSelection('${h.id}')" class="px-2.5 py-1 rounded-full text-xs font-semibold border transition ${
      active
        ? 'bg-forest-800 text-white border-forest-800'
        : 'bg-white text-slate-600 border-slate-200 hover:border-forest-600'
    }">${active ? '✓ ' : ''}${label}</button>`;
  }).join('');
}

function toggleHikerSelection(id) {
  if (selectedHikerIds.has(id)) selectedHikerIds.delete(id);
  else selectedHikerIds.add(id);
  renderHikerChips();
}

async function quickAddHiker() {
  const input = document.getElementById('hf-new-hiker');
  const raw = input.value.trim();
  if (!raw) return;
  const parts = raw.split(/\s+/);
  const firstname = parts[0];
  const lastname = parts.slice(1).join(' ');
  try {
    const created = await window.PeaksAPI.createHiker(firstname, lastname);
    HIKERS.push(created);
    selectedHikerIds.add(created.id);
    input.value = '';
    renderHikerChips();
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
}

function openHikeModal() {
  tempGpxFile = null;
  tempRoute = null;
  tempPhotoFiles = [];
  selectedHikerIds = new Set(getDefaultHikerIds());
  document.getElementById('hf-peaks-container').innerHTML = '';
  document.getElementById('hf-photo-previews').innerHTML = '';
  document.getElementById('hf-gpx-status').textContent = 'No GPX loaded yet.';
  document.getElementById('hf-gpx').value = '';
  document.getElementById('hf-photos').value = '';
  document.getElementById('hike-modal-title').innerHTML = `<i data-lucide="compass" class="w-5 h-5 text-emerald-300"></i> Log Hike / Attempt`;
  document.getElementById('hf-id').value = '';
  document.getElementById('hike-form').reset();
  document.getElementById('hf-date').value = new Date().toISOString().split('T')[0];
  renderHikerChips();
  renderExistingPhotos(null);
  document.getElementById('hike-modal').classList.remove('hidden');
  lucide.createIcons();
}

function openEditHikeModal(id) {
  const h = hikes.find(x => String(x.id) === String(id));
  if (!h) return;
  openHikeModal();
  document.getElementById('hike-modal-title').innerHTML = `<i data-lucide="pencil" class="w-5 h-5 text-emerald-300"></i> Edit Hike`;
  document.getElementById('hf-id').value = h.id;
  document.getElementById('hf-title').value = h.title || '';
  document.getElementById('hf-date').value = h.date || '';
  document.getElementById('hf-distance').value = h.distance_mi ?? '';
  document.getElementById('hf-gain').value = h.elevation_gain_ft ?? '';
  document.getElementById('hf-strava').value = h.strava_url || '';
  document.getElementById('hf-notes').value = h.notes || '';
  document.getElementById('hf-gpx-status').textContent = h.simplified_geojson
    ? 'Existing GPX route attached (upload a new .gpx to replace).'
    : 'No GPX loaded yet.';

  selectedHikerIds = new Set((h.hikers || []).map(hk => hk.id));
  renderHikerChips();
  renderExistingPhotos(h);

  (h.peaks || []).forEach(hp => addPeakRow(hp.peak_id, hp.status, hp.reason || ''));
  lucide.createIcons();
}

function openHikeModalForPeak(peakId, isWinter) {
  openHikeModal();
  const p = getPeakById(peakId);
  if (p) {
    document.getElementById('hf-title').value = `${p.name} ${isWinter ? 'Winter ' : ''}Hike`;
    if (isWinter) document.getElementById('hf-date').value = '2026-01-15';
    addPeakRow(p.id, 'reached', '');
  }
}

function closeHikeModal() {
  document.getElementById('hike-modal').classList.add('hidden');
}

function addPeakRow(peakId = '', status = 'reached', reason = '') {
  const container = document.getElementById('hf-peaks-container');
  const row = document.createElement('div');
  row.className = 'peak-row grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white p-2 rounded-lg border border-slate-200';
  const options = PEAKS.map(p => `<option value="${p.id}" ${Number(p.id) === Number(peakId) ? 'selected' : ''}>${p.name} (${p.elevation}')</option>`).join('');
  const reasons = ['', 'Weather', 'Time', 'Injury', 'Gear', 'Trail Conditions'];
  const reasonOpts = reasons.map(r => `<option value="${r}" ${r === reason ? 'selected' : ''}>${r || 'Reason...'}</option>`).join('');

  row.innerHTML = `
    <select class="pr-peak sm:col-span-5 px-2 py-1.5 rounded-lg border border-slate-200 text-xs">${options}</select>
    <select class="pr-status sm:col-span-3 px-2 py-1.5 rounded-lg border border-slate-200 text-xs" onchange="this.nextElementSibling.disabled = (this.value === 'reached')">
      <option value="reached" ${status === 'reached' ? 'selected' : ''}>Reached</option>
      <option value="attempted" ${status === 'attempted' ? 'selected' : ''}>Attempted</option>
    </select>
    <select class="pr-reason sm:col-span-3 px-2 py-1.5 rounded-lg border border-slate-200 text-xs disabled:opacity-40" ${status === 'reached' ? 'disabled' : ''}>${reasonOpts}</select>
    <button type="button" onclick="this.parentElement.remove()" class="sm:col-span-1 text-slate-400 hover:text-red-500 flex justify-center">
      <i data-lucide="x" class="w-4 h-4"></i>
    </button>`;
  container.appendChild(row);
  lucide.createIcons();
}

async function handleGpxUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  tempGpxFile = file;
  try {
    const { totalPoints, coords } = await window.PeaksAPI.parseGpx(file);
    tempRoute = coords;
    document.getElementById('hf-gpx-status').textContent = totalPoints
      ? `Parsed ${totalPoints} GPX points (${coords.length} saved).`
      : 'No trackpoints found in GPX.';
  } catch (e) {
    document.getElementById('hf-gpx-status').textContent = 'Error parsing GPX file.';
  }
}

function handlePhotoUpload(event) {
  tempPhotoFiles = Array.from(event.target.files || []);
  const box = document.getElementById('hf-photo-previews');
  box.innerHTML = '';
  tempPhotoFiles.forEach(file => {
    const url = URL.createObjectURL(file);
    const img = document.createElement('img');
    img.src = url;
    img.className = 'w-12 h-12 rounded-lg object-cover border border-slate-200';
    box.appendChild(img);
  });
}

async function saveHike(event) {
  event.preventDefault();
  const submitBtn = document.getElementById('hf-submit-btn');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Saving...';

  try {
    const existingId = document.getElementById('hf-id').value;
    const date = document.getElementById('hf-date').value;
    const season = isWinterDate(date) ? 'winter' : 'summer';

    let gpx_r2_key = null;
    if (tempGpxFile) {
      gpx_r2_key = await window.PeaksAPI.uploadFile(tempGpxFile);
    }

    const uploadedPhotos = [];
    for (const file of tempPhotoFiles) {
      // 1. Read EXIF GPS from the ORIGINAL file before canvas strips it
      let lat = null;
      let lng = null;
      if (window.exifr) {
        try {
          const gps = await window.exifr.gps(file);
          if (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)) {
            lat = gps.latitude;
            lng = gps.longitude;
          }
        } catch (e) {
          // No EXIF / unsupported format — leave null
        }
      }

      // 2. Generate 1600px full WebP and 400px thumbnail WebP
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const fullBlob = await compressImageToWebP(file, 1600, 0.8);
      const thumbBlob = await compressImageToWebP(file, 400, 0.75);

      const fullFile = new File([fullBlob], `${baseName}.webp`, { type: 'image/webp' });
      const key = await window.PeaksAPI.uploadFile(fullFile);

      // Upload thumbnail right next to it using the exact same key prefix
      const thumbKey = key.replace(/\.webp$/, '_thumb.webp');
      await window.PeaksAPI.uploadFile(
        new File([thumbBlob], `${baseName}_thumb.webp`, { type: 'image/webp' }),
        thumbKey
      );

      uploadedPhotos.push({ r2_key: key, caption: null, lat, lng });
    }

    const peaks = Array.from(document.querySelectorAll('#hf-peaks-container .peak-row')).map(r => ({
      peak_id: Number(r.querySelector('.pr-peak').value),
      season,
      status: r.querySelector('.pr-status').value,
      reason: r.querySelector('.pr-status').value === 'attempted' ? (r.querySelector('.pr-reason').value || null) : null
    }));

    const distVal = document.getElementById('hf-distance').value;
    const gainVal = document.getElementById('hf-gain').value;
    const payload = {
      title: document.getElementById('hf-title').value.trim(),
      date,
      distance_mi: distVal !== '' ? parseFloat(distVal) : null,
      elevation_gain_ft: gainVal !== '' ? parseInt(gainVal, 10) : null,
      strava_url: document.getElementById('hf-strava').value.trim() || null,
      notes: document.getElementById('hf-notes').value.trim() || null,
      gpx_r2_key,
      simplified_geojson: tempRoute,
      hiker_ids: Array.from(selectedHikerIds),
      peaks,
      photos: uploadedPhotos
    };

    if (existingId) {
      await window.PeaksAPI.updateHike(existingId, payload);
      showToast('Hike updated!');
    } else {
      await window.PeaksAPI.createHike(payload);
      showToast('Hike saved to Cloudflare!');
    }

    hikes = await window.PeaksAPI.loadHikes();
    closeHikeModal();
    refreshAll();
  } catch (err) {
    showToast(`Error: ${err.message}`);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Save Hike';
  }
}

async function deleteHike(id) {
  if (!confirm('Delete this hike entry?')) return;
  try {
    await window.PeaksAPI.deleteHike(id);
    hikes = await window.PeaksAPI.loadHikes();
    refreshAll();
    showToast('Hike deleted.');
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
}

function openCsvModal() {
  document.getElementById('csv-modal').classList.remove('hidden');
  lucide.createIcons();
}
function closeCsvModal() {
  document.getElementById('csv-modal').classList.add('hidden');
}
function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

function downloadCsvTemplate() {
  const csv = [
    'Date,Title,Peak,Status,Reason,Distance,Gain,Hikers,StravaURL,Notes',
    '2024-02-17,Blackhead Range Winter Traverse,Blackhead,reached,,8.4,2950,"Tom, Jamie, Faith, Chris",https://strava.com/,Icy conditions along the ridge',
    '2024-02-17,Blackhead Range Winter Traverse,Black Dome,reached,,8.4,2950,"Tom, Jamie, Faith, Chris",https://strava.com/,Icy conditions along the ridge',
    '2024-02-17,Blackhead Range Winter Traverse,Thomas Cole,reached,,8.4,2950,"Tom, Jamie, Faith, Chris",https://strava.com/,Icy conditions along the ridge'
  ].join('\n') + '\n';
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'catskill-3500-template.csv';
  a.click();
}

async function resolveHikerIdsFromCsv(hikersStr) {
  if (!hikersStr || !hikersStr.trim()) {
    return getDefaultHikerIds();
  }
  const names = hikersStr.split(/[,;]/).map(n => n.trim()).filter(Boolean);
  const ids = [];

  for (const rawName of names) {
    const lower = rawName.toLowerCase();
    let match = HIKERS.find(h => {
      const full = `${h.firstname} ${h.lastname || ''}`.trim().toLowerCase();
      return full === lower || (h.firstname || '').toLowerCase() === lower;
    });

    if (!match) {
      const parts = rawName.split(/\s+/);
      const firstname = parts[0];
      const lastname = parts.slice(1).join(' ');
      match = await window.PeaksAPI.createHiker(firstname, lastname);
      HIKERS.push(match);
    }

    if (!ids.includes(match.id)) ids.push(match.id);
  }
  return ids;
}

async function importCsvFile(event) {
  const file = event.target.files[0];
  if (!file) return;

  const statusEl = document.getElementById('csv-status');
  statusEl.textContent = 'Parsing and importing...';

  try {
    const text = await file.text();
    const rows = parseCsvRows(text);
    if (rows.length < 2) {
      statusEl.textContent = 'CSV file appears empty.';
      return;
    }

    // Header-aware mapping (supports optional Hikers column in any order)
    const headers = rows[0].map(h => h.trim().toLowerCase());
    const idx = name => headers.indexOf(name);
    const col = {
      date: idx('date'),
      title: idx('title'),
      peak: idx('peak'),
      status: idx('status'),
      reason: idx('reason'),
      distance: idx('distance'),
      gain: idx('gain'),
      hikers: idx('hikers'),
      strava: idx('stravaurl'),
      notes: idx('notes')
    };

    // Group rows by Date + Title
    const groups = new Map();

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const get = k => (col[k] >= 0 && r[col[k]] !== undefined ? r[col[k]].trim() : '');

      const date = get('date');
      const title = get('title');
      if (!date || !title) continue;

      const key = `${date}::${title.toLowerCase()}`;
      if (!groups.has(key)) {
        groups.set(key, {
          date,
          title,
          distance_mi: get('distance') ? parseFloat(get('distance')) : null,
          elevation_gain_ft: get('gain') ? parseInt(get('gain'), 10) : null,
          hikersStr: get('hikers'),
          strava_url: get('strava') || null,
          notesSet: new Set(),
          peaks: []
        });
      }

      const g = groups.get(key);
      if (g.distance_mi === null && get('distance')) g.distance_mi = parseFloat(get('distance'));
      if (g.elevation_gain_ft === null && get('gain')) g.elevation_gain_ft = parseInt(get('gain'), 10);
      if (!g.hikersStr && get('hikers')) g.hikersStr = get('hikers');
      if (!g.strava_url && get('strava')) g.strava_url = get('strava');
      if (get('notes')) g.notesSet.add(get('notes'));

      const peakName = get('peak');
      if (peakName) {
        const match = PEAKS.find(p => p.name.toLowerCase() === peakName.toLowerCase());
        if (match && !g.peaks.some(p => p.peak_id === match.id)) {
          const st = (get('status') || 'reached').toLowerCase() === 'attempted' ? 'attempted' : 'reached';
          g.peaks.push({
            peak_id: match.id,
            season: isWinterDate(date) ? 'winter' : 'summer',
            status: st,
            reason: st === 'attempted' ? (get('reason') || null) : null
          });
        }
      }
    }

    let added = 0;
    for (const g of groups.values()) {
      const hiker_ids = await resolveHikerIdsFromCsv(g.hikersStr);
      const notes = g.notesSet.size ? Array.from(g.notesSet).join(' | ') : null;

      await window.PeaksAPI.createHike({
        title: g.title,
        date: g.date,
        distance_mi: g.distance_mi,
        elevation_gain_ft: g.elevation_gain_ft,
        strava_url: g.strava_url,
        notes,
        gpx_r2_key: null,
        simplified_geojson: null,
        hiker_ids,
        peaks: g.peaks,
        photos: []
      });
      added++;
    }

    hikes = await window.PeaksAPI.loadHikes();
    refreshAll();
    statusEl.textContent = `Imported ${added} grouped hike(s)!`;
    showToast(`Imported ${added} hike(s) from CSV!`);
    event.target.value = '';
  } catch (err) {
    console.error(err);
    statusEl.textContent = `Import failed: ${err.message}`;
    showToast(`CSV import failed: ${err.message}`);
  }
}

function openLightbox(src) {
  document.getElementById('lightbox-img').src = src;
  document.getElementById('lightbox').classList.remove('hidden');
  lucide.createIcons();
}
function closeLightbox() {
  document.getElementById('lightbox').classList.add('hidden');
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;

  const overlays = [
    { id: 'lightbox', close: () => closeLightbox() },
    { id: 'admin-login-modal', close: () => closeAdminLoginModal() },
    { id: 'map-legend-card', close: () => toggleMapLegend?.(false) }
  ];

  for (const overlay of overlays) {
    const el = document.getElementById(overlay.id);
    if (el && !el.classList.contains('hidden')) {
      overlay.close();
      return;
    }
  }
});

let toastTimer;
function showToast(msg) {
  const el = document.getElementById('toast');
  document.getElementById('toast-msg').textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function refreshAll() {
  updateHeaderStats();
  populateHikerFilter();
  renderPeaksTable();
  renderHikesList();
  if (map) renderMapData();
}

function computeHikerSummitCounts() {
  const counts = {};
  hikes.forEach(h => {
    const reachedPeaks = (h.peaks || []).filter(p => p.status === 'reached').length;
    (h.hikers || []).forEach(hk => {
      counts[hk.id] = (counts[hk.id] || 0) + reachedPeaks;
    });
  });
  return counts;
}

function populateHikerFilter() {
  const sel = document.getElementById('hike-hiker-filter');
  if (!sel) return;
  const current = sel.value;
  const counts = computeHikerSummitCounts();
  sel.innerHTML = `<option value="">All Hikers</option>` + HIKERS.map(h => {
    const label = `${h.firstname}${h.lastname ? ' ' + h.lastname : ''}`;
    return `<option value="${h.id}">${label} (${counts[h.id] || 0} summits)</option>`;
  }).join('');
  sel.value = current;
}

window.openHikersModal = function() {
  const list = document.getElementById('hikers-manage-list');
  const counts = computeHikerSummitCounts();
  list.innerHTML = HIKERS.map(h => {
    const full = `${h.firstname}${h.lastname ? ' ' + h.lastname : ''}`;
    return `
      <div class="flex items-center gap-2 p-2 rounded-xl border border-slate-200">
        <div class="flex-1 min-w-0">
          <div class="text-sm font-semibold text-slate-800 truncate">${full}</div>
          <div class="text-xs text-slate-500">${counts[h.id] || 0} summits reached</div>
        </div>
        <button type="button" onclick="renameHiker('${h.id}')" class="px-2 py-1 text-xs font-semibold rounded-lg border border-slate-200 hover:bg-slate-50">Edit</button>
        <button type="button" onclick="removeHiker('${h.id}')" class="px-2 py-1 text-xs font-semibold rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50">Delete</button>
      </div>`;
  }).join('');
  document.getElementById('hikers-modal').classList.remove('hidden');
  lucide.createIcons();
};

window.closeHikersModal = function() {
  document.getElementById('hikers-modal').classList.add('hidden');
};

window.addHikerFromModal = async function(event) {
  event.preventDefault();
  const input = document.getElementById('hm-new-hiker');
  const raw = (input?.value || '').trim();
  if (!raw) return;

  const parts = raw.split(/\s+/);
  const firstname = parts[0];
  const lastname = parts.slice(1).join(' ');

  try {
    const created = await window.PeaksAPI.createHiker(firstname, lastname);
    HIKERS.push(created);
    input.value = '';
    refreshAll();
    openHikersModal();
    showToast(`Added ${firstname}!`);
  } catch (err) {
    showToast(`Error: ${err.message}`);
  }
};

window.renameHiker = async function(id) {
  const h = HIKERS.find(x => x.id === id);
  if (!h) return;
  const input = prompt('Update hiker name:', `${h.firstname}${h.lastname ? ' ' + h.lastname : ''}`);
  if (!input || !input.trim()) return;
  const parts = input.trim().split(/\s+/);
  const firstname = parts[0];
  const lastname = parts.slice(1).join(' ');
  const updated = await window.PeaksAPI.updateHiker(id, firstname, lastname);
  Object.assign(h, updated);
  hikes = await window.PeaksAPI.loadHikes();
  refreshAll();
  openHikersModal();
};

window.removeHiker = async function(id) {
  const h = HIKERS.find(x => x.id === id);
  if (!h || !confirm(`Remove ${h.firstname} from all hikes?`)) return;
  await window.PeaksAPI.deleteHiker(id);
  HIKERS = HIKERS.filter(x => x.id !== id);
  selectedHikerIds.delete(id);
  hikes = await window.PeaksAPI.loadHikes();
  refreshAll();
  openHikersModal();
};

window.addEventListener('DOMContentLoaded', async () => {
  updateAdminUI();
  setPeakStatusFilter('all');
  switchTab(getTabFromPath(window.location.pathname), false);
  syncHeaderHeight();
  requestAnimationFrame(() => updateNavPill());
  try {
    const [peaksData, hikesData, hikersData, authed] = await Promise.all([
      window.PeaksAPI.loadPeaks(),
      window.PeaksAPI.loadHikes(),
      window.PeaksAPI.loadHikers(),
      window.PeaksAPI.checkAuthStatus()
    ]);
    PEAKS = peaksData;
    hikes = hikesData;
    HIKERS = hikersData;
    setAdminUnlockedState(authed);
  } catch (err) {
    console.error(err);
    showToast('Failed to load data from Cloudflare API.');
  }
  refreshAll();
});

function renderExistingPhotos(hike) {
  const container = document.getElementById('hf-existing-photos');
  if (!container) return;
  const photos = (hike && hike.photos) ? hike.photos : [];
  if (!photos.length) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = photos.map(ph => {
    const fullUrl = `/api/media/${encodeURIComponent(ph.r2_key)}`;
    const thumbUrl = `/api/media/${encodeURIComponent(getThumbKey(ph.r2_key))}`;
    return `
      <div class="relative group w-16 h-16" data-photo-id="${ph.id}">
        <img src="${thumbUrl}" loading="lazy" onclick="openLightbox('${fullUrl}')" alt="${ph.caption || ''}" class="w-16 h-16 object-cover rounded-lg border border-slate-200 cursor-pointer hover:opacity-90 transition" />
        <button type="button" onclick="removeExistingPhoto('${hike.id}', '${ph.id}')" title="Delete photo"
          class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow hover:bg-rose-700 transition">
          ✕
        </button>
      </div>`;
    // $$$rewrite for thumbanil support -- old code below 
    //const url = `/api/media/${encodeURIComponent(ph.r2_key)}`;
    //return `
    //  <div class="relative group w-16 h-16" data-photo-id="${ph.id}">
    //    <img src="${url}" alt="${ph.caption || ''}" class="w-16 h-16 object-cover rounded-lg border border-slate-200" />
    //    <button type="button" onclick="removeExistingPhoto('${hike.id}', '${ph.id}')" title="Delete photo"
    //      class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow hover:bg-rose-700 transition">
    //      ✕
    //    </button>
    //  </div>`;
  }).join('');
}

window.removeExistingPhoto = async function(hikeId, photoId) {
  if (!confirm('Delete this photo permanently?')) return;
  try {
    await window.PeaksAPI.deletePhoto(photoId);
    const hike = hikes.find(h => h.id === hikeId);
    if (hike && hike.photos) {
      hike.photos = hike.photos.filter(ph => ph.id !== photoId);
      renderExistingPhotos(hike);
    }
    refreshAll();
    showToast('Photo deleted.');
  } catch (err) {
    console.error(err);
    showToast(`Delete failed: ${err.message}`);
  }
};

let adminUnlocked = false;

function isAdminUnlocked() {
  return adminUnlocked;
}

function setAdminUnlockedState(unlocked) {
  adminUnlocked = Boolean(unlocked);
  updateAdminUI();
}

function updateAdminUI() {
  document.body.classList.toggle('admin-unlocked', adminUnlocked);
  const btn = document.getElementById('admin-toggle-btn');
  if (btn) {
    btn.innerHTML = adminUnlocked
      ? `<i data-lucide="unlock" class="w-4 h-4 text-amber-300"></i>`
      : `<i data-lucide="lock" class="w-4 h-4 text-white/80"></i>`;
    btn.title = adminUnlocked ? 'Editing unlocked (click to lock)' : 'Editing locked (click to unlock)';
    lucide.createIcons();
  }
  requestAnimationFrame(() => {
    syncHeaderHeight();
    updateNavPill();
    if (typeof map !== 'undefined' && map) map.invalidateSize();
  });
}

window.openAdminLoginModal = function() {
  const modal = document.getElementById('admin-login-modal');
  const input = document.getElementById('admin-password-input');
  const errEl = document.getElementById('admin-login-error');
  if (!modal || !input) return;

  input.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  modal.classList.remove('hidden');
  lucide.createIcons();
  setTimeout(() => input.focus(), 50);
};

window.closeAdminLoginModal = function() {
  const modal = document.getElementById('admin-login-modal');
  if (modal) modal.classList.add('hidden');
};

window.submitAdminLogin = async function(event) {
  event.preventDefault();
  const input = document.getElementById('admin-password-input');
  const errEl = document.getElementById('admin-login-error');
  const submitBtn = document.getElementById('admin-login-submit');
  const password = input?.value || '';
  if (!password) return;

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Checking...';
  }
  if (errEl) errEl.classList.add('hidden');

  try {
    const ok = await window.PeaksAPI.login(password);
    if (!ok) {
      if (errEl) {
        errEl.textContent = 'Incorrect password. Please try again.';
        errEl.classList.remove('hidden');
      }
      input.select();
      return;
    }
    setAdminUnlockedState(true);
    closeAdminLoginModal();
    showToast('Editing unlocked.');
  } catch (err) {
    if (errEl) {
      errEl.textContent = 'Could not verify password right now.';
      errEl.classList.remove('hidden');
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Unlock';
    }
  }
};

window.toggleAdminMode = async function() {
  if (adminUnlocked) {
    await window.PeaksAPI.logout();
    setAdminUnlockedState(false);
    showToast('Read-only mode enabled.');
    return;
  }
  openAdminLoginModal();
};

async function compressImageToWebP(fileOrBlob, maxDim = 1600, quality = 0.8) {
  const bitmap = await createImageBitmap(fileOrBlob);
  let { width, height } = bitmap;

  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return await new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Canvas WebP export failed'))),
      'image/webp',
      quality
    );
  });
}

/* ==================== ADMIN TOOLS DROPDOWN ==================== */
window.toggleAdminMenu = function(event) {
  event.stopPropagation();
  const menu = document.getElementById('admin-menu-dropdown');
  if (menu) menu.classList.toggle('hidden');
};

window.closeAdminMenu = function() {
  const menu = document.getElementById('admin-menu-dropdown');
  if (menu) menu.classList.add('hidden');
};

document.addEventListener('click', (e) => {
  const wrapper = document.getElementById('admin-menu-wrapper');
  if (wrapper && !wrapper.contains(e.target)) {
    window.closeAdminMenu();
  }
});

/* ==================== GPX MERGE UTILITY ==================== */
window.openGpxMergeModal = function() {
  document.getElementById('gpx-merge-file-1').value = '';
  document.getElementById('gpx-merge-file-2').value = '';
  document.getElementById('gpx-merge-filename').value = 'merged-hike.gpx';
  document.getElementById('gpx-merge-status').textContent = '';
  document.getElementById('gpx-merge-modal').classList.remove('hidden');
  lucide.createIcons();
};

window.closeGpxMergeModal = function() {
  document.getElementById('gpx-merge-modal').classList.add('hidden');
};

window.mergeAndDownloadGpx = async function() {
  const f1 = document.getElementById('gpx-merge-file-1').files[0];
  const f2 = document.getElementById('gpx-merge-file-2').files[0];
  const statusEl = document.getElementById('gpx-merge-status');
  let outName = (document.getElementById('gpx-merge-filename').value || 'merged-hike.gpx').trim();
  if (!outName.toLowerCase().endsWith('.gpx')) outName += '.gpx';

  if (!f1 || !f2) {
    statusEl.textContent = 'Please select both GPX files first.';
    return;
  }

  try {
    const parser = new DOMParser();
    const serializer = new XMLSerializer();
    const segments = [];
    let totalPoints = 0;

    for (const file of [f1, f2]) {
      const text = await file.text();
      const doc = parser.parseFromString(text, 'text/xml');
      const trksegs = Array.from(doc.querySelectorAll('trkseg'));

      if (trksegs.length > 0) {
        trksegs.forEach(seg => {
          totalPoints += seg.querySelectorAll('trkpt').length;
          segments.push(serializer.serializeToString(seg));
        });
      } else {
        // Fallback if a GPX has bare <trkpt> elements without a <trkseg> wrapper
        const pts = Array.from(doc.querySelectorAll('trkpt'));
        if (pts.length > 0) {
          totalPoints += pts.length;
          const ptsXml = pts.map(p => serializer.serializeToString(p)).join('\n      ');
          segments.push(`<trkseg>\n      ${ptsXml}\n    </trkseg>`);
        }
      }
    }

    if (!segments.length) {
      statusEl.textContent = 'No trackpoints found in the selected files.';
      return;
    }

    const trackName = outName.replace(/\.gpx$/i, '');
    const mergedXml = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Catskill 3500 Peaks Tracker" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${trackName}</name>
    ${segments.join('\n    ')}
  </trk>
</gpx>
`;

    const blob = new Blob([mergedXml], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outName;
    a.click();
    URL.revokeObjectURL(url);

    statusEl.textContent = `Merged ${segments.length} segment(s) (${totalPoints.toLocaleString()} points) into ${outName}.`;
    showToast(`Downloaded ${outName}`);
  } catch (err) {
    console.error(err);
    statusEl.textContent = `Merge failed: ${err.message}`;
  }
};

