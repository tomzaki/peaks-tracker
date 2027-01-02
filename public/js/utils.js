// Shared frontend helpers for Catskill 3500' Peaks tracker

function getThumbKey(r2Key) {
  if (!r2Key || typeof r2Key !== 'string') return null;
  if (r2Key.endsWith('_thumb.webp')) return r2Key;
  return r2Key.replace(/\.[^/.]+$/, '') + '_thumb.webp';
}

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function encodeMediaKey(key) {
  return encodeURIComponent(key || '').replace(/'/g, '%27');
}

function safeHttpUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function getPeakPatchProgress(p, s) {
  const isInaccessible = p.is_accessible === 0;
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

  return {
    isInaccessible,
    required,
    patchDone,
    needsWinter,
    patchComplete: !isInaccessible && patchDone >= required,
    anyDone: s.totalReached >= 1
  };
}

const SEASON_ICON_META = [
  { key: 'spring', label: 'Spring', icon: 'sprout',    active: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
  { key: 'summer', label: 'Summer', icon: 'sun',       active: 'bg-amber-100 text-amber-700 border-amber-200' },
  { key: 'fall',   label: 'Fall',   icon: 'leaf',      active: 'bg-orange-100 text-orange-700 border-orange-200' },
  { key: 'winter', label: 'Winter', icon: 'snowflake', active: 'bg-sky-100 text-sky-700 border-sky-200' }
];

function renderSeasonBadges(p, s, { size = 'sm', inactiveBg = 'bg-slate-50' } = {}) {
  const isInaccessible = p.is_accessible === 0;
  const boxCls = size === 'md' ? 'w-6 h-6' : 'w-5 h-5';
  const iconCls = size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';

  return `
    <div class="inline-flex items-center gap-1 whitespace-nowrap">
      ${SEASON_ICON_META.map(m => {
        const dateDone = s.seasons[m.key];
        const isReqWinterUnmet = m.key === 'winter' && p.is_winter_four && !s.winterDone && !isInaccessible;
        const classes = dateDone
          ? `${m.active} border`
          : isReqWinterUnmet
            ? `${inactiveBg} text-slate-300 border border-dashed border-sky-400`
            : `${inactiveBg} text-slate-300 border border-slate-200/80`;
        const tip = dateDone
          ? `${m.label}: ${dateDone}`
          : isReqWinterUnmet
            ? `${m.label}: Required for patch`
            : `${m.label}: Not climbed yet`;
        return `<span title="${escapeHtml(tip)}" class="inline-flex items-center justify-center ${boxCls} rounded-md ${classes} transition">
          <i data-lucide="${m.icon}" class="${iconCls}"></i>
        </span>`;
      }).join('')}
    </div>`;
}

function renderPeakStatusPill(p, s, progress = getPeakPatchProgress(p, s)) {
  const { isInaccessible, anyDone, patchComplete, patchDone, needsWinter } = progress;

  if (isInaccessible && !anyDone) {
    return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap"><i data-lucide="lock" class="w-3 h-3 shrink-0"></i> Inaccessible</span>`;
  }
  if (patchComplete) {
    return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 whitespace-nowrap"><i data-lucide="check-circle-2" class="w-3 h-3 shrink-0"></i> Completed${p.is_winter_four ? ' (2/2)' : ''}</span>`;
  }
  if (p.is_winter_four && patchDone === 1) {
    return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 whitespace-nowrap"><i data-lucide="clock" class="w-3 h-3 shrink-0"></i> ${needsWinter ? 'Needs Winter (1/2)' : 'Needs Repeat (1/2)'}</span>`;
  }
  if (s.totalAttempts > 0) {
    return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 whitespace-nowrap"><i data-lucide="alert-circle" class="w-3 h-3 shrink-0"></i> Attempted</span>`;
  }
  return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 whitespace-nowrap"><i data-lucide="x-circle" class="w-3 h-3 shrink-0 text-slate-400"></i> Remaining</span>`;
}
