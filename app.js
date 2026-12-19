(() => {
  'use strict';

  const META = window.ZONA_META;
  const RAW_DATA = window.ZONA_DATA;
  const PAGE_SIZE = 30;
  const RECENT_KEY = 'trovazona_recent_v1';
  const THEME_KEY = 'trovazona_theme_v1';

  // --- Utilities ---
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n) {
    return Number(n).toLocaleString('it-IT');
  }

  function normalizeText(str) {
    return String(str)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’'`´]/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function expandAliases(norm) {
    return norm
      .replace(/\bp\s+zza\b/g, 'piazza')
      .replace(/\bpza\b/g, 'piazza')
      .replace(/\bv\s+le\b/g, 'viale')
      .replace(/\bc\s+so\b/g, 'corso')
      .replace(/\bvic\b/g, 'vicolo')
      .replace(/\bstr\b/g, 'strada')
      .replace(/\bstd\b/g, 'strada')
      .replace(/\bl\s+go\b/g, 'largo')
      .replace(/\bp\s+le\b/g, 'piazzale')
      .replace(/\bp\s+tta\b/g, 'piazzetta')
      .replace(/\briv\b/g, 'riviera')
      .replace(/\bgall\b/g, 'galleria')
      .replace(/\bpass\b/g, 'passaggio');
  }

  function zoneShort(rawZone) {
    return rawZone.replace(/\s*-\s*/g, '');
  }

  function zoneKind(rawZone) {
    if (/-\s*A$/i.test(rawZone)) return 'zone-a';
    if (/-\s*B$/i.test(rawZone)) return 'zone-b';
    return 'zone-s';
  }

  function zoneSortKey(rawZone) {
    const m = rawZone.match(/^(\d+)(?:\s*-\s*([A-Z]))?$/i);
    if (!m) return [9999, rawZone];
    return [parseInt(m[1], 10), (m[2] || '').toUpperCase()];
  }

  function compareZones(a, b) {
    const [na, la] = zoneSortKey(a);
    const [nb, lb] = zoneSortKey(b);
    if (na !== nb) return na - nb;
    return la.localeCompare(lb);
  }

  const ROMAN_RE = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX|XXI|XXII|XXIII|XXIV|XXV)$/;
  const LOWER_WORDS = new Set(['di', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'da', 'e', 'il', 'la', 'le', 'al', 'a', 'in', 'per', 'sul', 'tra']);

  function toTitleCase(raw) {
    const parts = raw.split(' ');
    return parts.map((word, idx) => {
      if (!word) return word;
      if (ROMAN_RE.test(word)) return word;
      if (idx > 0 && LOWER_WORDS.has(word.toLowerCase())) {
        return word.toLowerCase();
      }
      // Handle apostrophes like DELL'ARCO, SANT'ANDREA, D'ABANO, MONTA', CA'
      if (word.includes("'")) {
        const sub = word.split("'");
        return sub.map((s, si) => {
          if (!s) return '';
          if (si === 0 && (s === 'D' || s === 'L')) return s;
          if (si === 0 && (s === 'DE' || s === 'DELL' || s === 'DELLA' || s === 'ALL')) {
            return idx > 0 ? s.toLowerCase() : s.charAt(0) + s.slice(1).toLowerCase();
          }
          if (ROMAN_RE.test(s)) return s;
          return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
        }).join("'");
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    }).join(' ');
  }

  function highlightMatches(displayText, tokens) {
    if (!tokens || tokens.length === 0) return escapeHtml(displayText);
    const valid = tokens.filter(t => t.length >= 2);
    if (!valid.length) return escapeHtml(displayText);

    // Build normalized character mapping back to original indices
    const chars = Array.from(displayText);
    const normChars = [];
    const origIdx = [];
    for (let i = 0; i < chars.length; i++) {
      const n = chars[i].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      for (const ch of n) {
        normChars.push(/[a-z0-9]/.test(ch) ? ch : ' ');
        origIdx.push(i);
      }
    }
    const normStr = normChars.join('');
    const ranges = [];

    for (const tok of valid) {
      const cleanTok = tok.replace(/[^a-z0-9]/g, '');
      if (!cleanTok) continue;
      let start = 0;
      while (start < normStr.length) {
        const pos = normStr.indexOf(cleanTok, start);
        if (pos === -1) break;
        const oStart = origIdx[pos];
        const oEnd = origIdx[pos + cleanTok.length - 1] + 1;
        ranges.push([oStart, oEnd]);
        start = pos + cleanTok.length;
      }
    }

    if (!ranges.length) return escapeHtml(displayText);
    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    // Merge overlapping ranges
    const merged = [ranges[0]];
    for (let i = 1; i < ranges.length; i++) {
      const prev = merged[merged.length - 1];
      const curr = ranges[i];
      if (curr[0] <= prev[1]) {
        prev[1] = Math.max(prev[1], curr[1]);
      } else {
        merged.push(curr);
      }
    }

    let out = '';
    let cursor = 0;
    for (const [s, e] of merged) {
      if (s > cursor) out += escapeHtml(displayText.slice(cursor, s));
      out += `<mark>${escapeHtml(displayText.slice(s, e))}</mark>`;
      cursor = e;
    }
    if (cursor < displayText.length) out += escapeHtml(displayText.slice(cursor));
    return out;
  }

  function levenshtein(a, b, maxDist) {
    if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
    const m = a.length;
    const n = b.length;
    let prev = new Array(n + 1);
    let curr = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      curr[0] = i;
      let rowMin = curr[0];
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
        if (curr[j] < rowMin) rowMin = curr[j];
      }
      if (rowMin > maxDist) return maxDist + 1;
      [prev, curr] = [curr, prev];
    }
    return prev[n];
  }

  // --- Build Grouped Street Index ---
  const streetMap = new Map();
  const zoneRecordsMap = new Map();

  for (const [zona, comune, cap, via, civici] of RAW_DATA) {
    // Zone index for "Sfoglia zone"
    if (!zoneRecordsMap.has(zona)) zoneRecordsMap.set(zona, []);
    zoneRecordsMap.get(zona).push({ zona, comune, cap, via, civici });

    // Grouped street index by (via + comune)
    const key = `${via}||${comune}`;
    if (!streetMap.has(key)) {
      streetMap.set(key, {
        via,
        viaDisplay: toTitleCase(via),
        comune,
        comuneDisplay: toTitleCase(comune),
        zoneMap: new Map(),
        capsSet: new Set(),
        totalCivici: 0
      });
    }
    const entry = streetMap.get(key);
    entry.capsSet.add(cap);
    entry.totalCivici += civici;

    if (!entry.zoneMap.has(zona)) {
      entry.zoneMap.set(zona, { zona, short: zoneShort(zona), kind: zoneKind(zona), civici: 0, caps: new Set() });
    }
    const zEntry = entry.zoneMap.get(zona);
    zEntry.civici += civici;
    zEntry.caps.add(cap);
  }

  const STREETS = Array.from(streetMap.values()).map(entry => {
    const zones = Array.from(entry.zoneMap.values())
      .map(z => ({ ...z, caps: Array.from(z.caps).sort() }))
      .sort((a, b) => compareZones(a.zona, b.zona));
    const caps = Array.from(entry.capsSet).sort();
    const normVia = normalizeText(entry.via);
    const normComune = normalizeText(entry.comune);
    const normZones = zones.map(z => z.short.toLowerCase());
    const normAll = `${normVia} ${normComune} ${caps.join(' ')} ${normZones.join(' ')} ${zones.map(z => normalizeText(z.zona)).join(' ')}`;
    const viaWords = normVia.split(' ');
    const comuneWords = normComune.split(' ');
    const allWords = Array.from(new Set([...viaWords, ...comuneWords, ...caps, ...normZones]));

    return {
      via: entry.via,
      viaDisplay: entry.viaDisplay,
      comune: entry.comune,
      comuneDisplay: entry.comuneDisplay,
      zones,
      caps,
      totalCivici: entry.totalCivici,
      isMulti: zones.length > 1,
      normVia,
      normComune,
      normZones,
      normAll,
      allWords
    };
  });

  // --- State ---
  let activeQuery = '';
  let activeComuneFilter = 'ALL';
  let currentMatches = [];
  let currentHighlightTokens = [];
  let isFuzzyMode = false;
  let visibleCount = PAGE_SIZE;

  let zonesComuneFilter = 'ALL';
  let selectedZone = null;
  let zoneSortMode = 'alpha';
  let zoneStreetQuery = '';

  // --- DOM refs ---
  const searchView = document.getElementById('searchView');
  const zonesView = document.getElementById('zonesView');
  const tabSearch = document.getElementById('tabSearch');
  const tabZones = document.getElementById('tabZones');
  const brandHome = document.getElementById('brandHome');
  const themeToggle = document.getElementById('themeToggle');

  const heroEl = document.querySelector('.hero');
  const searchInput = document.getElementById('searchInput');
  const clearBtn = document.getElementById('clearBtn');
  const statsStrip = document.getElementById('statsStrip');
  const examplesRow = document.getElementById('examplesRow');
  const recentSection = document.getElementById('recentSection');
  const recentChips = document.getElementById('recentChips');
  const clearRecentBtn = document.getElementById('clearRecentBtn');

  const resultsSection = document.getElementById('resultsSection');
  const resultsCount = document.getElementById('resultsCount');
  const fuzzyBanner = document.getElementById('fuzzyBanner');
  const comuneFilters = document.getElementById('comuneFilters');
  const resultsGrid = document.getElementById('resultsGrid');
  const loadMoreWrap = document.getElementById('loadMoreWrap');
  const loadMoreBtn = document.getElementById('loadMoreBtn');
  const emptyState = document.getElementById('emptyState');
  const resetSearchBtn = document.getElementById('resetSearchBtn');

  const zonesComuneFilters = document.getElementById('zonesComuneFilters');
  const zonesGridView = document.getElementById('zonesGridView');
  const zoneDetailView = document.getElementById('zoneDetailView');
  const backToZonesBtn = document.getElementById('backToZonesBtn');
  const zoneDetailHero = document.getElementById('zoneDetailHero');
  const zoneStreetFilter = document.getElementById('zoneStreetFilter');
  const zoneStreetsList = document.getElementById('zoneStreetsList');
  const footerTotal = document.getElementById('footerTotal');
  const toastEl = document.getElementById('toast');

  // --- Toast & Copy ---
  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2100);
  }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label || `Copiato: ${text}`);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        showToast(label || `Copiato: ${text}`);
      } catch {
        showToast('Impossibile copiare');
      }
      ta.remove();
    }
  }

  // --- Theme ---
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
  }

  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch {}
    if (saved === 'dark' || saved === 'light') {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      applyTheme('dark');
    } else {
      applyTheme('light');
    }
  }

  themeToggle.addEventListener('click', () => {
    const curr = document.documentElement.getAttribute('data-theme');
    applyTheme(curr === 'dark' ? 'light' : 'dark');
  });

  // --- Recent searches ---
  function loadRecents() {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveRecent(query) {
    const q = query.trim();
    if (q.length < 3) return;
    const list = loadRecents().filter(item => item.toLowerCase() !== q.toLowerCase());
    list.unshift(q);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6))); } catch {}
  }

  function renderRecents() {
    const list = loadRecents();
    if (!list.length || activeQuery.trim()) {
      recentSection.hidden = true;
      return;
    }
    recentSection.hidden = false;
    recentChips.innerHTML = list.map(item => `
      <button type="button" class="recent-chip" data-query="${escapeHtml(item)}">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>
        </svg>
        ${escapeHtml(item)}
      </button>
    `).join('');
  }

  clearRecentBtn.addEventListener('click', () => {
    try { localStorage.removeItem(RECENT_KEY); } catch {}
    renderRecents();
  });

  // --- Render Stats ---
  function renderStats() {
    const stats = [
      { value: formatNumber(META.totalCivici), label: 'Civici' },
      { value: formatNumber(META.totalUniqueStreets), label: 'Vie uniche' },
      { value: formatNumber(META.totalZones), label: 'Zone' },
      { value: formatNumber(META.totalComuni), label: 'Comuni' }
    ];
    statsStrip.innerHTML = stats.map(s => `
      <div class="stat-card">
        <div class="stat-value">${s.value}</div>
        <div class="stat-label">${s.label}</div>
      </div>
    `).join('');
    footerTotal.textContent = `${formatNumber(META.totalCivici)} civici`;
  }

  // --- Search Engine ---
  function parseQuery(raw) {
    let norm = expandAliases(normalizeText(raw));
    // Check explicit zone query like "zona 26b", "zona 26 - a", "26b", "26 b", "38"
    const zoneMatch = norm.match(/^(?:zona\s+)?(\d{1,3})\s*([ab])?$/i);
    if (zoneMatch) {
      const code = `${zoneMatch[1]}${(zoneMatch[2] || '').toLowerCase()}`;
      return { norm, tokens: [code], zoneCode: code, isPureZone: true };
    }
    // Strip leading "zona " keyword if paired with more words
    norm = norm.replace(/\bzona\b/g, ' ').replace(/\s+/g, ' ').trim();
    const tokens = norm ? norm.split(' ').filter(Boolean) : [];
    return { norm, tokens, zoneCode: null, isPureZone: false };
  }

  function scoreStreet(street, parsed, allowFuzzy) {
    const { norm, tokens, zoneCode, isPureZone } = parsed;

    if (isPureZone && zoneCode) {
      // Exact zone match (e.g., 26b -> 26b)
      if (street.normZones.includes(zoneCode)) return 1000;
      // If user typed just a number like "26", match 26a and 26b
      if (/^\d+$/.test(zoneCode) && street.normZones.some(z => z.replace(/[ab]$/, '') === zoneCode)) {
        return 850;
      }
      // Also allow matching street names with numbers like "1848" or "1866" or "99" or "308"
      if (street.normVia.includes(zoneCode)) return 500;
      return 0;
    }

    let score = 0;

    // Combine tokens for exact/substring boosts
    for (const tok of tokens) {
      let matched = false;
      // Check if token is a zone code like "26a" or "26b"
      const isZoneTok = /^\d{1,3}[ab]$/i.test(tok);

      if (isZoneTok && street.normZones.includes(tok)) {
        score += 180;
        matched = true;
      } else if (street.caps.includes(tok)) {
        score += 160;
        matched = true;
      } else if (street.normVia.includes(tok)) {
        // Word boundary boost
        const wordIdx = street.normVia.split(' ').findIndex(w => w === tok);
        const prefixIdx = street.normVia.split(' ').findIndex(w => w.startsWith(tok));
        if (wordIdx !== -1) {
          score += 140;
        } else if (prefixIdx !== -1) {
          score += 105;
        } else {
          score += 70;
        }
        matched = true;
      } else if (street.normComune.includes(tok)) {
        if (street.normComune === tok) score += 120;
        else score += 90;
        matched = true;
      } else if (street.caps.some(c => c.startsWith(tok)) && /^\d+$/.test(tok)) {
        score += 80;
        matched = true;
      } else if (allowFuzzy && tok.length >= 4) {
        const maxDist = tok.length >= 7 ? 2 : 1;
        let best = maxDist + 1;
        for (const w of street.allWords) {
          if (w.length < 3) continue;
          const d = levenshtein(tok, w, maxDist);
          if (d < best) best = d;
          if (best === 1) break;
        }
        if (best <= maxDist) {
          score += (maxDist - best + 1) * 35;
          matched = true;
        }
      }

      if (!matched) return 0; // All tokens must match
    }

    // Bonus for full phrase match inside via
    if (norm && street.normVia === norm) score += 300;
    else if (norm && street.normVia.includes(norm)) score += 120;

    // Bonus for street having more civici (breaks ties naturally)
    score += Math.min(street.totalCivici, 400) / 100;

    // Slight boost for multi-zone streets when searching by name
    if (street.isMulti) score += 5;

    return score;
  }

  function runSearch(rawQuery, { resetFilter = true } = {}) {
    activeQuery = rawQuery;
    const trimmed = rawQuery.trim();
    clearBtn.hidden = !trimmed;

    if (!trimmed) {
      heroEl.classList.remove('compact');
      examplesRow.hidden = false;
      resultsSection.hidden = true;
      emptyState.hidden = true;
      currentMatches = [];
      currentHighlightTokens = [];
      isFuzzyMode = false;
      activeComuneFilter = 'ALL';
      renderRecents();
      return;
    }

    heroEl.classList.add('compact');
    recentSection.hidden = true;

    const parsed = parseQuery(trimmed);
    if (!parsed.tokens.length) {
      resultsSection.hidden = true;
      emptyState.hidden = true;
      return;
    }

    let scored = [];
    let fuzzy = false;

    for (const s of STREETS) {
      const sc = scoreStreet(s, parsed, false);
      if (sc > 0) scored.push({ street: s, score: sc });
    }

    if (!scored.length && !parsed.isPureZone) {
      fuzzy = true;
      for (const s of STREETS) {
        const sc = scoreStreet(s, parsed, true);
        if (sc > 0) scored.push({ street: s, score: sc });
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.street.viaDisplay.localeCompare(b.street.viaDisplay, 'it');
    });

    currentMatches = scored.map(x => x.street);
    currentHighlightTokens = parsed.tokens.filter(t => !/^\d{1,3}[ab]?$/.test(t) || /^\d{5}$/.test(t));
    isFuzzyMode = fuzzy;
    visibleCount = PAGE_SIZE;

    if (resetFilter) activeComuneFilter = 'ALL';

    renderResults();
  }

  function renderComuneFilterPills() {
    const counts = new Map();
    for (const s of currentMatches) {
      counts.set(s.comune, (counts.get(s.comune) || 0) + 1);
    }
    if (counts.size <= 1) {
      comuneFilters.innerHTML = '';
      return;
    }

    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    let html = `<button type="button" class="filter-pill ${activeComuneFilter === 'ALL' ? 'active' : ''}" data-comune="ALL">Tutti (${currentMatches.length})</button>`;
    for (const [com, cnt] of sorted) {
      html += `<button type="button" class="filter-pill ${activeComuneFilter === com ? 'active' : ''}" data-comune="${escapeHtml(com)}">${escapeHtml(toTitleCase(com))} (${cnt})</button>`;
    }
    comuneFilters.innerHTML = html;
  }

  function renderResults() {
    if (!currentMatches.length) {
      resultsSection.hidden = true;
      emptyState.hidden = false;
      return;
    }

    emptyState.hidden = true;
    resultsSection.hidden = false;
    fuzzyBanner.hidden = !isFuzzyMode;

    renderComuneFilterPills();

    const filtered = activeComuneFilter === 'ALL'
      ? currentMatches
      : currentMatches.filter(s => s.comune === activeComuneFilter);

    const total = filtered.length;
    resultsCount.textContent = total === 1
      ? '1 via trovata'
      : `${formatNumber(total)} vie trovate`;

    const slice = filtered.slice(0, visibleCount);

    resultsGrid.innerHTML = slice.map((s, idx) => {
      const zonesHtml = s.zones.map(z => `
        <button type="button" class="zone-badge ${z.kind}" data-copy="${escapeHtml(z.short)}" data-copy-label="Zona ${escapeHtml(z.short)} copiata" title="Clicca per copiare Zona ${escapeHtml(z.short)}">
          <span class="z-label">Zona</span>
          <span class="z-code">${escapeHtml(z.short)}</span>
        </button>
      `).join('');

      const capsHtml = s.caps.map(c =>
        `<span class="meta-pill cap-pill">${highlightMatches(c, currentHighlightTokens)}</span>`
      ).join('');

      const multiBadge = s.isMulti
        ? `<span class="meta-pill multi-pill">${s.zones.length} zone</span>`
        : '';

      let breakdownHtml = '';
      if (s.isMulti) {
        const barSegments = s.zones.map(z => {
          const pct = Math.max(4, Math.round((z.civici / s.totalCivici) * 100));
          return `<div class="dist-seg ${z.kind}" style="width:${pct}%" title="Zona ${escapeHtml(z.short)}: ${z.civici} civici"></div>`;
        }).join('');

        const legendItems = s.zones.map(z => {
          const pct = Math.round((z.civici / s.totalCivici) * 100);
          const capNote = s.caps.length > 1 ? ` <span class="breakdown-cap">(${z.caps.join(', ')})</span>` : '';
          return `
            <span class="breakdown-item">
              <span class="breakdown-dot ${z.kind}"></span>
              <span class="breakdown-zone">${escapeHtml(z.short)}</span>
              <span>${formatNumber(z.civici)} civici (${pct}%)${capNote}</span>
            </span>
          `;
        }).join('');

        breakdownHtml = `
          <div class="breakdown-wrap">
            <div class="dist-bar" aria-hidden="true">${barSegments}</div>
            <div class="breakdown-list">${legendItems}</div>
          </div>
        `;
      }

      const copySummary = `${s.viaDisplay} (${s.comuneDisplay}) — ${s.zones.length > 1 ? 'Zone' : 'Zona'}: ${s.zones.map(z => z.short).join(', ')}`;
      const delay = Math.min(idx * 18, 180);

      return `
        <article class="result-card ${s.isMulti ? 'is-multi' : ''}" style="animation-delay:${delay}ms">
          <div class="card-top">
            <div class="street-info">
              <h3 class="street-name">${highlightMatches(s.viaDisplay, currentHighlightTokens)}</h3>
              <div class="street-meta">
                <span class="meta-pill comune-pill">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>
                  </svg>
                  ${highlightMatches(s.comuneDisplay, currentHighlightTokens)}
                </span>
                ${capsHtml}
                ${multiBadge}
              </div>
            </div>
            <div class="zones-cluster">${zonesHtml}</div>
          </div>
          ${breakdownHtml}
          <div class="card-actions">
            <span class="civici-summary">${formatNumber(s.totalCivici)} ${s.totalCivici === 1 ? 'civico' : 'civici'} censiti</span>
            <button type="button" class="copy-all-btn" data-copy="${escapeHtml(copySummary)}" data-copy-label="Riepilogo copiato">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
              </svg>
              Copia
            </button>
          </div>
        </article>
      `;
    }).join('');

    loadMoreWrap.hidden = visibleCount >= total;
  }

  // --- Zones Explorer ---
  function renderZonesComuneFilters() {
    let html = `<button type="button" class="filter-pill ${zonesComuneFilter === 'ALL' ? 'active' : ''}" data-zcomune="ALL">Tutti i comuni (${META.totalZones})</button>`;
    for (const c of META.comuni) {
      const cnt = META.zones.filter(z => META.zoneStats[z].comuni.includes(c)).length;
      html += `<button type="button" class="filter-pill ${zonesComuneFilter === c ? 'active' : ''}" data-zcomune="${escapeHtml(c)}">${escapeHtml(toTitleCase(c))} (${cnt})</button>`;
    }
    zonesComuneFilters.innerHTML = html;
  }

  function renderZonesGrid() {
    renderZonesComuneFilters();
    const list = zonesComuneFilter === 'ALL'
      ? META.zones
      : META.zones.filter(z => META.zoneStats[z].comuni.includes(zonesComuneFilter));

    zonesGridView.innerHTML = list.map(z => {
      const info = META.zoneStats[z];
      const kind = zoneKind(z);
      const comuniLabel = info.comuni.map(toTitleCase).join(' · ');
      return `
        <button type="button" class="zone-tile" data-zone="${escapeHtml(z)}">
          <div class="zone-tile-top">
            <span class="zone-badge compact ${kind}">
              <span class="z-code">${escapeHtml(info.short)}</span>
            </span>
            <span class="zone-tile-count">${formatNumber(info.civici)} civ.</span>
          </div>
          <div class="zone-tile-comuni" title="${escapeHtml(comuniLabel)}">${escapeHtml(comuniLabel)}</div>
          <div class="zone-tile-meta">${info.vie} ${info.vie === 1 ? 'via' : 'vie'}</div>
        </button>
      `;
    }).join('');
  }

  function openZoneDetail(rawZone) {
    selectedZone = rawZone;
    zoneStreetQuery = '';
    zoneStreetFilter.value = '';
    zonesGridView.hidden = true;
    zonesComuneFilters.hidden = true;
    zoneDetailView.hidden = false;

    const info = META.zoneStats[rawZone];
    const kind = zoneKind(rawZone);
    const comuniLabel = info.comuni.map(toTitleCase).join(', ');

    zoneDetailHero.innerHTML = `
      <div class="zone-detail-left">
        <button type="button" class="zone-badge ${kind}" data-copy="${escapeHtml(info.short)}" data-copy-label="Zona ${escapeHtml(info.short)} copiata" title="Clicca per copiare">
          <span class="z-label">Zona</span>
          <span class="z-code">${escapeHtml(info.short)}</span>
        </button>
        <div>
          <h3 class="zone-detail-title">Zona ${escapeHtml(info.short)}</h3>
          <p class="zone-detail-sub">${escapeHtml(comuniLabel)}</p>
        </div>
      </div>
      <div class="zone-detail-stats">
        <div class="zd-stat">
          <div class="zd-stat-val">${formatNumber(info.vie)}</div>
          <div class="zd-stat-lbl">Vie</div>
        </div>
        <div class="zd-stat">
          <div class="zd-stat-val">${formatNumber(info.civici)}</div>
          <div class="zd-stat-lbl">Civici</div>
        </div>
      </div>
    `;

    renderZoneStreets();
  }

  function renderZoneStreets() {
    if (!selectedZone) return;
    const rawList = zoneRecordsMap.get(selectedZone) || [];
    const normQ = normalizeText(zoneStreetQuery);

    let filtered = rawList;
    if (normQ) {
      const toks = normQ.split(' ');
      filtered = rawList.filter(r => {
        const hay = `${normalizeText(r.via)} ${normalizeText(r.comune)} ${r.cap}`;
        return toks.every(t => hay.includes(t));
      });
    }

    const sorted = [...filtered].sort((a, b) => {
      if (zoneSortMode === 'civici') {
        if (b.civici !== a.civici) return b.civici - a.civici;
      }
      return a.via.localeCompare(b.via, 'it');
    });

    if (!sorted.length) {
      zoneStreetsList.innerHTML = `<div class="zone-street-row"><span class="zsr-meta">Nessuna via trovata con questo filtro.</span></div>`;
      return;
    }

    const qToks = normQ ? normQ.split(' ') : [];
    zoneStreetsList.innerHTML = sorted.map(r => `
      <div class="zone-street-row">
        <div class="zsr-main">
          <div class="zsr-name">${highlightMatches(toTitleCase(r.via), qToks)}</div>
          <div class="zsr-meta">${escapeHtml(toTitleCase(r.comune))} · ${escapeHtml(r.cap)}</div>
        </div>
        <span class="zsr-civici">${formatNumber(r.civici)} civ.</span>
      </div>
    `).join('');
  }

  function closeZoneDetail() {
    selectedZone = null;
    zoneDetailView.hidden = true;
    zonesGridView.hidden = false;
    zonesComuneFilters.hidden = false;
  }

  // --- Mode Switch ---
  function switchMode(mode) {
    const isSearch = mode === 'search';
    tabSearch.classList.toggle('active', isSearch);
    tabSearch.setAttribute('aria-selected', String(isSearch));
    tabZones.classList.toggle('active', !isSearch);
    tabZones.setAttribute('aria-selected', String(!isSearch));

    searchView.classList.toggle('active', isSearch);
    searchView.hidden = !isSearch;
    zonesView.classList.toggle('active', !isSearch);
    zonesView.hidden = isSearch;

    if (isSearch) {
      searchInput.focus();
    } else if (!selectedZone) {
      renderZonesGrid();
    }
  }

  // --- Event Listeners ---
  tabSearch.addEventListener('click', () => switchMode('search'));
  tabZones.addEventListener('click', () => switchMode('zones'));

  brandHome.addEventListener('click', e => {
    e.preventDefault();
    switchMode('search');
    searchInput.value = '';
    runSearch('');
    searchInput.focus();
  });

  let inputTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => runSearch(searchInput.value), 55);
  });

  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && searchInput.value.trim()) {
      saveRecent(searchInput.value);
    } else if (e.key === 'Escape') {
      searchInput.value = '';
      runSearch('');
    }
  });

  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    runSearch('');
    searchInput.focus();
  });

  resetSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    runSearch('');
    searchInput.focus();
  });

  loadMoreBtn.addEventListener('click', () => {
    visibleCount += PAGE_SIZE;
    renderResults();
  });

  // Delegate clicks on examples, recents, copy buttons, filters
  document.addEventListener('click', e => {
    const queryBtn = e.target.closest('[data-query]');
    if (queryBtn) {
      const q = queryBtn.getAttribute('data-query');
      switchMode('search');
      searchInput.value = q;
      saveRecent(q);
      runSearch(q);
      return;
    }

    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      const txt = copyBtn.getAttribute('data-copy');
      const lbl = copyBtn.getAttribute('data-copy-label');
      copyText(txt, lbl);
      if (searchInput.value.trim()) saveRecent(searchInput.value);
      return;
    }

    const comBtn = e.target.closest('[data-comune]');
    if (comBtn) {
      activeComuneFilter = comBtn.getAttribute('data-comune');
      visibleCount = PAGE_SIZE;
      renderResults();
      return;
    }

    const zComBtn = e.target.closest('[data-zcomune]');
    if (zComBtn) {
      zonesComuneFilter = zComBtn.getAttribute('data-zcomune');
      renderZonesGrid();
      return;
    }

    const zoneTile = e.target.closest('[data-zone]');
    if (zoneTile) {
      openZoneDetail(zoneTile.getAttribute('data-zone'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const sortBtn = e.target.closest('[data-sort]');
    if (sortBtn) {
      zoneSortMode = sortBtn.getAttribute('data-sort');
      document.querySelectorAll('.sort-btn').forEach(b => b.classList.toggle('active', b === sortBtn));
      renderZoneStreets();
    }
  });

  backToZonesBtn.addEventListener('click', closeZoneDetail);

  zoneStreetFilter.addEventListener('input', () => {
    zoneStreetQuery = zoneStreetFilter.value;
    renderZoneStreets();
  });

  // Global keyboard shortcut: "/" or Cmd/Ctrl+K focuses search
  document.addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      switchMode('search');
      searchInput.focus();
      searchInput.select();
    } else if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
      e.preventDefault();
      switchMode('search');
      searchInput.focus();
    }
  });

  // --- Init ---
  initTheme();
  renderStats();
  renderRecents();
  renderZonesGrid();
})();
