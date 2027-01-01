// ============================
// CRIME BOARD (panel side) - the players' shared investigation board.
//
// Opened from the "Crime Board" button under the panel (players and the GM only - panel.js calls
// CrimeBoard.setAccess() from applyFeatureFlags). It covers the whole extension frame:
//   - in the normal 318px panel it's a searchable list of every card, with notes and details;
//   - popped out and widened past 640px it becomes the full board: cards in scenario areas,
//     arrows between them, drag to rearrange, notes in a side drawer.
//
// Talks to backend/crimeboard.js:
//   GET  /api/crimeboard?rev=&cat=   polled every 4s while open; only sends what changed
//   POST /api/crimeboard/op          one change (add card, note, arrow, move...); returns the board
//
// TWO BOARDS (2026-11-01): the same code also runs the Perps' own Crime Board (/api/blockmarket -
// the route name is left over from when it was called the Block Market; dark red instead of blue).
// Judges and Perps each only see their own board; the GM gets both buttons, labelled by side. Only one is open at a
// time; setBoard() switches between them. The red look is the blue look with every blue/cyan colour
// turned dark red: retint() below for the board canvas, and the generated "#cb.market" section at
// the end of crimeboard.css for everything else (tools/make_market_css.py rebuilds it).
//
// Needs cytoscape.min.js loaded first, and panel.js's window.BigHeistPanel bridge for the backend
// URL and auth headers. Everything is drawn into <div id="cb"> in panel.html.
// ============================
(function () {
  'use strict';

  const POLL_MS = 4000;
  // Set by crimeboard-obs.html (the OBS browser source page): read-only, no login, a key instead.
  const OBS = window.CRIMEBOARD_OBS || null;
  // ---------- which board ----------
  const BOARD_CFG = {
    crime: {
      key: 'crime', api: '/api/crimeboard', title: 'CRIME BOARD', name: 'Crime Board', button: 'crimeboard-open-button',
      readout: 'M.A.C. // Sector 21 case files', terminal: 'M.A.C. terminal 21-07', link: 'M.A.C.', bg: 'cb-bg.webp',
      notPlayer: 'The Crime Board is for the Judges playing in the RPG. If that\'s you, ask the GM to link your character.'
    },
    market: {
      key: 'market', api: '/api/blockmarket', title: 'CRIME BOARD', name: 'Crime Board', button: 'blockmarket-open-button',
      readout: 'Under the counter // Sector 21 street files', terminal: 'Street terminal 21-13', link: 'the Crime Board', bg: 'cb-bg-market.webp',
      notPlayer: 'This Crime Board is for the Perps playing in the RPG. If that\'s you, ask the GM to link your character.'
    }
  };
  let B = BOARD_CFG[(OBS && OBS.board) || 'crime'] || BOARD_CFG.crime;

  // Perps' board colours: every blue or cyan becomes the same lightness of dark red. Team colours
  // are the GM's choice and never pass through here.
  function tintRgb(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (d < 0.0001) return null;
    const sat = d / (1 - Math.abs(2 * l - 1));
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    if (h < 165 || h > 265 || sat < 0.12) return null;
    const S = Math.min(1, sat * 0.9), L = l > 0.8 ? l : l * 0.72, H = 352;
    const c = (1 - Math.abs(2 * L - 1)) * S, x = c * (1 - Math.abs((H / 60) % 2 - 1)), m = L - c / 2;
    const [R, G, Bl] = [c, 0, x]; // H between 300 and 360
    return [R, G, Bl].map(v => Math.round((v + m) * 255));
  }
  function retint(str) {
    if (B.key !== 'market' || typeof str !== 'string') return str;
    return str.replace(/#([0-9a-fA-F]{6})\b/g, (all, hex) => {
      const t = tintRgb(parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16));
      return t ? '#' + t.map(v => v.toString(16).padStart(2, '0')).join('') : all;
    }).replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(,\s*[\d.]+\s*)?\)/g, (all, r, g, b, a) => {
      const t = tintRgb(+r, +g, +b);
      return t ? (a ? 'rgba(' : 'rgb(') + t.join(', ') + (a || '') + ')' : all;
    }).replace(/cb-bg\.webp/g, B.bg);
  }

  const GM_TEAM = { name: 'GM', color: '#2bb9c9' };
  const NO_TEAM = { name: 'No team', color: '#8a93a6' };
  const TYPES = {
    Person:   { color: '#566a8f', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>' },
    Robot:    { color: '#6d5a94', icon: '<rect x="5" y="7" width="14" height="11" rx="2"/><path d="M12 3v4M9 12h.01M15 12h.01M9 15h6"/>' },
    Location: { color: '#3a7076', icon: '<path d="M4 21V8l6-4v17M10 21V10h10v11M14 13h2M14 16h2M6 10h2M6 13h2"/>' },
    Evidence: { color: '#8d6a37', icon: '<circle cx="10" cy="10" r="5"/><path d="M14 14l6 6"/>' },
    Group:    { color: '#7c4555', icon: '<circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M2 20c1-4 3-5 6-5s5 1 6 5M12 20c.5-3 2-5 4-5 3 0 5 1 6 5"/>' },
    Crime:    { color: '#8e3a3a', icon: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>' },
    Event:    { color: '#4b7848', icon: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>' }
  };
  // ---------- flags on people (added 2026-11-01) ----------
  // Order here is the order they're shown in. Colours are the same on both boards.
  const FLAGS = [
    { id: 'investigate', label: 'Investigate', stamp: 'INVESTIGATE', bg: '#ffd21f', fg: '#050608', on: 'Under investigation' },
    { id: 'apb',         label: 'APB',         stamp: 'APB',         bg: '#e8322a', fg: '#ffffff', on: 'APB out' },
    { id: 'cubed',       label: 'Cubed',       stamp: 'CUBED',   bg: '#a9b8d4', fg: '#050608', on: 'Cubed (arrested)' },
    { id: 'dead',        label: 'Dead',        stamp: 'DECEASED',    bg: '#050608', fg: '#ff4a3d', on: 'Dead' }
  ];
  const FLAG = Object.fromEntries(FLAGS.map(f => [f.id, f]));
  const flagsOf = i => FLAGS.filter(f => Array.isArray(i.flags) && i.flags.includes(f.id));
  const flagChips = i => flagsOf(i).map(f => `<span class="flag-chip" style="background:${f.bg};color:${f.fg}">${f.label}</span>`).join('');
  // The stamp drawn over a flagged card's picture on the board (same shape as the card).
  const flagCache = {};
  function flagOverlay(flags, tall) {
    const key = flags.join() + (tall ? 't' : '');
    if (flagCache[key]) return flagCache[key];
    const W = tall ? 62 : 96, H = tall ? 119 : 96, band = tall ? 14 : 16, fs = tall ? 9 : 11;
    let b = '';
    if (flags.includes('cubed')) for (let x = 6; x < W; x += 10) b += `<rect x="${x}" y="0" width="2.5" height="${H}" fill="#c8d2e6" fill-opacity=".85"/>`;
    if (flags.includes('dead')) {
      b += `<rect width="${W}" height="${H}" fill="#000" fill-opacity=".45"/>
        <g transform="translate(${W / 2} ${H * 0.42}) rotate(-24)"><rect x="${-W * 0.48}" y="-9" width="${W * 0.96}" height="18" fill="none" stroke="#ff4a3d" stroke-width="2.5" rx="2"/>
        <text x="0" y="5" text-anchor="middle" font-family="Impact, Arial Black, sans-serif" font-size="${tall ? 10 : 14}" fill="#ff4a3d" textLength="${Math.round(W * 0.84)}" lengthAdjust="spacingAndGlyphs">DECEASED</text></g>`;
    }
    const bands = ['apb', 'investigate', 'cubed'].filter(f => flags.includes(f));
    bands.forEach((f, k) => {
      const y = H - band * (k + 1);
      b += `<rect x="0" y="${y}" width="${W}" height="${band}" fill="${FLAG[f].bg}"/>
        <text x="${W / 2}" y="${y + band / 2 + fs * 0.36}" text-anchor="middle" font-family="Impact, Arial Black, sans-serif" font-size="${fs}" fill="${FLAG[f].fg}" letter-spacing=".5"${FLAG[f].stamp.length * fs * 0.62 > W - 6 ? ` textLength="${W - 6}" lengthAdjust="spacingAndGlyphs"` : ''}>${FLAG[f].stamp}</text>`;
    });
    return flagCache[key] = 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${b}</svg>`);
  }

  // ---------- GM: hidden things and crime families (added 2026-11-01) ----------
  // Anything the GM adds (card, arrow, note) can be hidden from players until the GM reveals it.
  // "New things I add start hidden" is remembered in the GM's browser.
  const hideNewKey = 'cbGmHideNew';
  function gmHideNew() { try { return localStorage.getItem(hideNewKey) !== '0'; } catch (e) { return true; } }
  function setGmHideNew(on) { try { localStorage.setItem(hideNewKey, on ? '1' : '0'); } catch (e) { /* storage blocked - fine */ } }
  const hiddenChip = '<span class="hidden-chip" title="Only you (GM) can see this">Hidden</span>';
  const gmHideToggle = id => `<label class="toggle gm-hide"><input type="checkbox" id="${id}"${gmHideNew() ? ' checked' : ''}>Hidden from players until I reveal it</label>`;
  const readHide = id => { const c = $(id); if (!c) return false; setGmHideNew(c.checked); return c.checked; };

  // Crime families: org charts kept once for both boards. Players only ever receive revealed people.
  const RANKS = ['Boss', 'Underboss', 'Consigliere', 'Capo', 'Soldier', 'Associate'];
  const RANK_COLOR = { Boss: '#ffd21f', Underboss: '#ffb21f', Consigliere: '#c9a0ff', Capo: '#66fbfd', Soldier: '#9fd0ff', Associate: '#a9b8d4' };
  const RING = { Boss: 0, Underboss: 1, Consigliere: 1, Capo: 1, Soldier: 2, Associate: 2 };
  const families = () => state.families || [];
  const famById = id => families().find(f => f.id === id);
  const famRec = p => REC_INDEX.get(nameKey(p.name));
  const famRevealed = p => !p.show || p.show.crime || p.show.market;
  const rankChip = r => `<span class="rank-chip" style="background:${RANK_COLOR[r] || '#a9b8d4'}">${esc(r)}</span>`;
  const rankSort = (a, b) => RANKS.indexOf(a.rank) - RANKS.indexOf(b.rank) || a.name.localeCompare(b.name);
  function famImg(p) {
    const r = famRec(p);
    if (r && r.img) { probe(r.img); if (imgState[r.img] !== 'bad') return r.img; }
    return standInPicture(r && r.kind === 'robot' ? 'Robot' : 'Person', p.name);
  }
  const famThumb = p => `<span class="ico tall" style="border-color:${TYPES.Person.color}"><img src="${esc(famImg(p))}" alt=""></span>`;

  const KIND_TYPE = { person: 'Person', robot: 'Robot', place: 'Location', item: 'Evidence', crime: 'Crime', group: 'Group' };
  const KIND_GROUP = { person: 'People', robot: 'People', place: 'Places', item: 'Items', crime: 'Crimes', group: 'Perp Groups' };
  const isTall = type => type === 'Person' || type === 'Robot';
  const typeOf = t => TYPES[t] ? t : 'Evidence';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nameKey = n => String(n || '').replace(/[‐-―−]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  // Teams are made by the GM, so their names and colours come from the board.
  const teamInfo = id => (state.teams || []).find(t => t.id === id) || (state.retiredTeams || {})[id] || (id === 'GM' ? GM_TEAM : NO_TEAM);
  const tColor = id => teamInfo(id).color;
  const tName = id => teamInfo(id).name;
  // A lighter version of a team colour, for text on the dark holographic glass.
  const tText = id => { const c = tColor(id).slice(1); const ch = k => Math.round(parseInt(c.substr(k, 2), 16) * 0.55 + 255 * 0.45).toString(16).padStart(2, '0'); return '#' + ch(0) + ch(2) + ch(4); };
  // Arrows are beams of light: the team colour pushed toward white.
  const tBeam = id => { const c = tColor(id).slice(1); const ch = k => Math.round(parseInt(c.substr(k, 2), 16) * 0.7 + 255 * 0.3).toString(16).padStart(2, '0'); return '#' + ch(0) + ch(2) + ch(4); };
  const dot = (id, title) => `<span class="team-dot" style="background:${tColor(id)}"${title ? ` title="${esc(title)}"` : ''}></span>`;
  const teamWord = id => `<span style="color:${tText(id)}">${esc(tName(id))}</span>`;

  // ---------- stand-in pictures (cards with no art yet) ----------
  // Drawn at the same proportions as the real artwork: people/robots tall, everything else square.
  const picCache = {};
  function standInPicture(type, name) {
    const key = type + '|' + name;
    if (picCache[key]) return picCache[key];
    const seed = [...String(name)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const rnd = k => ((seed * (k + 3) * 2654435761) >>> 0) % 1000 / 1000;
    const ink = '#050608', dark = '#1d2330', blue = '#0b2a86', yellow = '#ffd21f', red = '#e8322a', cyan = '#66fbfd';
    const tall = isTall(type);
    const W = 160, H = tall ? 308 : 160;
    let b = '';
    if (tall) {
      b += `<rect width="${W}" height="${H}" fill="#c9ced6"/>`;
      for (let k = 0; k <= 10; k++) {
        const y = 18 + k * 26;
        b += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#8a92a1" stroke-width="${k % 2 ? 1 : 2}"/>` +
             `<text x="5" y="${y - 4}" font-size="9" font-family="monospace" fill="#5c6372">${(7 - k * 0.5).toFixed(1)}</text>`;
      }
      const sh = 0.92 + rnd(1) * 0.12;
      const top = 270 - 236 * sh;
      if (type === 'Robot') {
        b += `<g fill="${dark}">
          <rect x="56" y="${top + 6}" width="48" height="40" rx="6"/><rect x="77" y="${top - 12}" width="6" height="18"/>
          <rect x="44" y="${top + 52}" width="72" height="88" rx="8"/><rect x="26" y="${top + 58}" width="14" height="78" rx="6"/><rect x="120" y="${top + 58}" width="14" height="78" rx="6"/>
          <rect x="54" y="${top + 144}" width="20" height="${270 - top - 144}" rx="5"/><rect x="86" y="${top + 144}" width="20" height="${270 - top - 144}" rx="5"/></g>
          <circle cx="80" cy="${top - 14}" r="6" fill="${red}"/>
          <rect x="64" y="${top + 20}" width="11" height="8" fill="${cyan}"/><rect x="85" y="${top + 20}" width="11" height="8" fill="${cyan}"/>
          <rect x="60" y="${top + 72}" width="40" height="22" rx="3" fill="#2f3a52"/><circle cx="70" cy="${top + 83}" r="4" fill="${yellow}"/>`;
      } else {
        b += `<g fill="${dark}">
          <circle cx="80" cy="${top + 26}" r="${22 + rnd(2) * 4}"/>
          <path d="M80 ${top + 54}c-26 0-40 8-44 26l-10 74c-1 8 10 10 13 3l11-52 2 ${270 - top - 132}h20l6-${Math.round((270 - top - 140) * 0.6)} 6 ${Math.round((270 - top - 140) * 0.6)}h20l2-${270 - top - 132} 11 52c3 7 14 5 13-3l-10-74c-4-18-18-26-44-26z"/></g>`;
      }
      b += `<rect x="0" y="270" width="${W}" height="38" fill="${ink}"/>
        <text x="80" y="294" text-anchor="middle" font-size="13" font-family="monospace" fill="${yellow}">S21-${10000 + seed % 89999}</text>`;
    } else if (type === 'Location') {
      b = `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a1f"/><stop offset="1" stop-color="${yellow}"/></linearGradient></defs>
        <rect width="${W}" height="${H}" fill="url(#g)"/>`;
      let x = -6;
      for (let k = 0; x < W; k++) {
        const w = 22 + rnd(k) * 22, h = 60 + rnd(k + 9) * 80;
        b += `<rect x="${x}" y="${H - h}" width="${w}" height="${h}" fill="${k % 2 ? dark : blue}" stroke="${ink}" stroke-width="2"/>`;
        for (let wy = H - h + 8; wy < H - 6; wy += 11) for (let wx = x + 5; wx < x + w - 5; wx += 8)
          if (rnd(wx + wy) > .45) b += `<rect x="${wx}" y="${wy}" width="3" height="5" fill="#ffe14a"/>`;
        x += w - 2;
      }
    } else if (type === 'Evidence') {
      b = `<rect width="${W}" height="${H}" fill="#b9b2a0"/>
        <rect x="22" y="14" width="116" height="132" rx="8" fill="#eef1f3" fill-opacity=".9" stroke="${ink}" stroke-width="3"/>
        <rect x="22" y="14" width="116" height="26" fill="${red}" stroke="${ink}" stroke-width="3"/>
        <text x="80" y="33" text-anchor="middle" font-size="14" font-weight="700" font-family="Impact, Arial Black, sans-serif" fill="#fff">EVIDENCE</text>
        <line x1="30" x2="130" y1="48" y2="48" stroke="#7f8796" stroke-width="2" stroke-dasharray="4 3"/>
        <g transform="translate(52 56) scale(2.3)" fill="none" stroke="${blue}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${TYPES.Evidence.icon}</g>
        <text x="80" y="136" text-anchor="middle" font-size="10" font-family="monospace" fill="#3d4452">ITEM #${1000 + seed % 8999}</text>`;
    } else if (type === 'Group') {
      b = `<rect width="${W}" height="${H}" fill="#9aa3b4"/>` +
        [[42, 1], [118, 1], [80, 0]].map(([cx, back]) => { const c = back ? '#3a4150' : dark, y = back ? 62 : 74;
          return `<circle cx="${cx}" cy="${y}" r="20" fill="${c}"/><path d="M${cx - 38} ${H}c3-36 18-${H - y - 28} 38-${H - y - 28}s35 ${H - y - 64} 38 ${H - y - 28}z" fill="${c}"/>`; }).join('');
    } else if (type === 'Crime') {
      b = `<defs><pattern id="h" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="16" fill="${ink}" fill-opacity=".15"/></pattern></defs>
        <rect width="${W}" height="${H}" fill="${red}"/><rect width="${W}" height="${H}" fill="url(#h)"/>
        <path d="M80 22l60 108H20z" fill="${yellow}" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>
        <rect x="75" y="58" width="10" height="40" fill="${ink}"/><rect x="75" y="106" width="10" height="10" fill="${ink}"/>`;
    } else {
      b = `<rect width="${W}" height="${H}" fill="${blue}"/><circle cx="80" cy="80" r="56" fill="${yellow}" stroke="${ink}" stroke-width="5"/>
        <path d="M80 44v38l24 16" fill="none" stroke="${ink}" stroke-width="7" stroke-linecap="round"/>`;
    }
    return picCache[key] = 'data:image/svg+xml;utf8,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${b}</svg>`);
  }

  // Record pictures live on GitHub Pages. A missing one (a name that doesn't match its file) is
  // swapped for a stand-in once the browser reports it can't load, and the board redraws.
  const imgState = {};
  function probe(url) {
    if (imgState[url]) return;
    imgState[url] = 'loading';
    const im = new Image();
    im.onload = () => { imgState[url] = 'ok'; };
    im.onerror = () => { imgState[url] = 'bad'; scheduleRender(); };
    im.src = url;
  }
  function imgFor(i) {
    const r = recordFor(i);
    if (r && r.img && i.src === 'record') { probe(r.img); if (imgState[r.img] !== 'bad') return r.img; }
    if (typeof i.img === 'string' && i.img.startsWith('data:image/')) return i.img;
    if (r && r.img) { probe(r.img); if (imgState[r.img] !== 'bad') return r.img; }
    return standInPicture(typeOf(i.type), i.name);
  }
  // A card's type colour mixed toward hologram cyan, so frames still differ by type.
  const holoFrame = c => { const h = c.slice(1), m = (k, t) => Math.round(parseInt(h.substr(k, 2), 16) * 0.45 + t * 0.55).toString(16).padStart(2, '0'); return '#' + m(0, 120) + m(2, 245) + m(4, 255); };
  const thumb = (i, big) => `<span class="ico${big ? ' big' : ''}${isTall(i.type) ? ' tall' : ''}" style="border-color:${TYPES[typeOf(i.type)].color}"><img src="${esc(imgFor(i))}" alt=""></span>`;

  // Shrinks an uploaded picture so a card stays small enough to save.
  function readPicture(input) {
    return new Promise(res => {
      const f = input && input.files && input.files[0];
      if (!f) return res(null);
      const r = new FileReader();
      r.onerror = () => res(null);
      r.onload = () => {
        const im = new Image();
        im.onerror = () => res(null);
        im.onload = () => {
          const k = Math.min(1, 320 / Math.max(im.width, im.height));
          const c = document.createElement('canvas');
          c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          res(c.toDataURL('image/jpeg', 0.8));
        };
        im.src = r.result;
      };
      r.readAsDataURL(f);
    });
  }

  // ---------- state from the backend ----------
  let state = { cases: [], teams: {}, players: [], items: [], links: [], notes: [], events: [] };
  let RECORDS = [], REC_INDEX = new Map();
  let me = { name: '', team: null, isGM: false };
  let CARD_TYPES = Object.keys(TYPES), gm = null;
  let rev = '', cat = '', loaded = false, online = true;
  let lastEventAt = null;

  const reindex = () => { REC_INDEX = new Map(RECORDS.map(r => [nameKey(r.name), r])); };
  // How close a typed name is to a M.A.C. name: -1 = not close, else a small distance (lower = closer).
  // Compares the whole name and each word, ignoring case, spaces and punctuation.
  function editDist(a, b, cap) {
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        low = Math.min(low, cur[j]);
      }
      if (low > cap) return cap + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function nearness(typed, name) {
    const clean = v => String(v).toLowerCase().replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
    const t = clean(typed), n = clean(name);
    if (!t || !n) return -1;
    if (t.replace(/ /g, '') === n.replace(/ /g, '')) return 0;
    const cap = t.length <= 5 ? 1 : 2;
    const whole = editDist(t, n, cap);
    if (whole <= cap) return whole;
    // one typed word close to one word of the name ("bashr" ~ "bashar"), for longer words only
    const tw = t.split(' ').filter(w => w.length >= 4), nw = n.split(' ').filter(w => w.length >= 4);
    let best = 99;
    tw.forEach(a => nw.forEach(b => { const d = editDist(a, b, a.length <= 5 ? 1 : 2); if (d <= (a.length <= 5 ? 1 : 2)) best = Math.min(best, d + 1); }));
    return best < 99 ? best : -1;
  }
  const recordFor = i => (i.src === 'record' || i.src === 'pending') ? REC_INDEX.get(nameKey(i.name)) : null;
  const item = id => state.items.find(i => i.id === id);
  const caseOf = id => state.cases.find(c => c.id === id) || { id, name: 'Unknown scenario' };
  const notesFor = id => state.notes.filter(n => n.itemId === id).sort((a, b) => a.at - b.at);
  const myScenario = () => { const t = (state.teams || []).find(x => x.id === me.team); return (t && t.caseId) || (state.cases[0] && state.cases[0].id); };
  const copiesOf = i => i.src === 'record' ? state.items.filter(x => x.id !== i.id && x.src === 'record' && nameKey(x.name) === nameKey(i.name)) : [];
  const allNotesFor = i => [i, ...copiesOf(i)].flatMap(c => notesFor(c.id).map(n => Object.assign({ where: c.caseId }, n))).sort((a, b) => a.at - b.at);
  const linksFor = id => state.links.filter(l => l.from === id || l.to === id);
  const teamsOn = id => [...new Set([item(id).team, ...notesFor(id).map(n => n.team), ...linksFor(id).map(l => l.team)])];
  const myTeam = () => me.team || (me.isGM ? 'GM' : null);
  const canChange = obj => me.isGM || (obj.team && obj.team === me.team);
  const scenarioOptions = sel => state.cases.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}${c.id === myScenario() ? ' (your scenario)' : ''}</option>`).join('');
  const detailsOf = i => { const r = i.src === 'record' ? recordFor(i) : null; return r ? r.details : i.details; };

  function api(path, opts) {
    if (OBS) return fetch(OBS.backendUrl + path, { cache: 'no-store' }).then(res => res.json().catch(() => ({})).then(data => ({ status: res.status, data })));
    const bridge = window.BigHeistPanel;
    const headers = Object.assign({ 'Content-Type': 'application/json' }, bridge ? bridge.getAuthHeaders() : {});
    return fetch((bridge ? bridge.backendUrl : '') + path, Object.assign({}, opts, { headers }))
      .then(res => res.json().catch(() => ({})).then(data => ({ status: res.status, data })));
  }

  // (2026-12-28) card moves are kept locally and sent to the server in one go every 10 seconds
  // (and when the board closes), instead of one request per drag - fewer "slow down" messages.
  const pendingMoves = new Map(); let moveTimer = null;
  function queueMoves(moves) { moves.forEach(m => pendingMoves.set(m.id, { id: m.id, x: m.x, y: m.y })); if (!moveTimer) moveTimer = setTimeout(flushMoves, 10000); }
  function flushMoves() { clearTimeout(moveTimer); moveTimer = null; if (!pendingMoves.size) return; const moves = [...pendingMoves.values()]; pendingMoves.clear(); op({ op: 'move', moves }); }
  window.addEventListener('beforeunload', () => { try { flushMoves(); } catch (e) {} });
  // (2026-12-28) one editor per scenario (the server holds the lock; it frees after 30s of doing nothing)
  let locks = {};
  function renderLock() {
    const btn = document.getElementById('editBtn'), meEl = document.getElementById('bMe');
    if (!btn || !me) return;
    let sc = null; try { sc = myScenario(); } catch (e) { sc = null; }  // board may not be loaded yet - never let this break the rest of the render
    const who = sc ? locks[sc] : null, mine = who && who === me.name, other = who && !mine;
    btn.textContent = mine ? 'Done editing' : other ? who + ' is editing' : 'Edit';
    btn.disabled = !!(other && !me.isGM);
    btn.classList.toggle('on', !!mine);
    if (meEl) { meEl.innerHTML = who ? '&#128274; ' + esc(who) + ' is editing' : 'Nobody is editing'; meEl.classList.toggle('locked', !!who); }  // white when free, orange with a padlock when someone's editing
    if (cy && !OBS) cy.autoungrabify(!!(other && !me.isGM));
  }
  function applyBoard(b) {
    if (!b) return;
    state = b;
    if (pendingMoves.size) (state.items || []).forEach(i => { const m = pendingMoves.get(i.id); if (m) { i.x = m.x; i.y = m.y; } });  // keep unsent moves
    // New announcements (e.g. "the GM added a case file") pop up once, never the old ones.
    const evs = b.events || [];
    const newest = evs.length ? Math.max(...evs.map(e => e.at)) : 0;
    if (lastEventAt === null) lastEventAt = newest;
    else { evs.filter(e => e.at > lastEventAt).forEach(e => announce(e.text)); lastEventAt = Math.max(lastEventAt, newest); }
  }

  let pollTimer = null, polling = false;
  function poll() {
    if (polling || !isOpen) return;
    polling = true;
    api((OBS ? B.api + '/obs?key=' + encodeURIComponent(OBS.key) + '&' : B.api + '?') + 'rev=' + encodeURIComponent(rev) + '&cat=' + encodeURIComponent(cat))
      .then(({ status, data }) => {
        setOnline(true);
        if (status !== 200) { showGate(data && data.error, data && data.message, status); return; }
        hideGate();
        const meChanged = JSON.stringify(me) !== JSON.stringify(data.me);
        if (!OBS) { me = data.me; CARD_TYPES = data.types || CARD_TYPES; }
        let changed = meChanged || !loaded;
        if (data.catalog) { RECORDS = data.catalog; reindex(); cat = data.cat; changed = true; }
        if (data.board) { applyBoard(data.board); changed = true; }
        if (data.gm && JSON.stringify(data.gm) !== JSON.stringify(gm)) { gm = data.gm; changed = true; }
        if (data.locks) { locks = data.locks; try { renderLock(); } catch (e) { console.error('lock display', e); } }  // (2026-12-28) after the GM data, and never allowed to stop it
        rev = data.rev;
        if (!loaded) { loaded = true; applyView(true); }
        if (changed) renderAll();
        if (OBS && data.focus && data.focus.seq !== obsSeq) { obsSeq = data.focus.seq; setTimeout(() => obsFocus(data.focus), changed ? 250 : 0); }
      })
      .catch(() => { setOnline(false); if (!loaded) showGate('offline'); })
      .finally(() => { polling = false; });
  }

  function op(body) {
    return api(B.api + '/op', { method: 'POST', body: JSON.stringify(body) })
      .then(({ status, data }) => {
        setOnline(true);
        if (data && data.locks) { locks = data.locks; try { renderLock(); } catch (e) {} }
        if (status !== 200 || !data.ok) { announce((data && data.message) || 'That didn\'t save. Try again.'); return null; }
        applyBoard(data.board); rev = data.rev;
        if (data.gm) gm = data.gm;
        renderAll();
        return data;
      })
      .catch(() => { setOnline(false); announce('Can\'t reach ' + B.link + ' right now. Try again in a moment.'); return null; });
  }

  // ---------- open / close ----------
  let keysWired = false;
  let root = null, isOpen = false, built = false, access = { crime: false, market: false };

  // panel.js says which boards this viewer may open: { crime, market }. (A plain true/false, from an
  // older panel.js, means the Crime Board only.)
  function setAccess(allowed) {
    access = (allowed && typeof allowed === 'object') ? { crime: !!allowed.crime, market: !!allowed.market } : { crime: !!allowed, market: false };
    // Both boards are called the Crime Board; only someone who can open both (the GM) needs them told apart.
    const both = access.crime && access.market;
    const labels = { crime: both ? 'Crime Board - Judges' : 'Crime Board', market: both ? 'Crime Board - Perps' : 'Crime Board' };
    Object.values(BOARD_CFG).forEach(c => {
      const btn = document.getElementById(c.button);
      if (!btn) return;
      btn.style.display = access[c.key] ? '' : 'none';
      btn.textContent = labels[c.key];
    });
    if (isOpen && !access[B.key]) close();
  }

  // Switches to the other board: everything from the old one is dropped and the screen is rebuilt.
  // The M.A.C. list is the same for both, so it's kept.
  function setBoard(key) {
    const next = BOARD_CFG[key];
    if (!next || next === B) return;
    if (isOpen) close();
    B = next;
    state = { cases: [], teams: [], players: [], items: [], links: [], notes: [], events: [] };
    me = { name: '', team: null, isGM: false }; gm = null;
    rev = ''; loaded = false; lastEventAt = null;
    selected = null; editing = null; pView = null; pAddCase = null; mode = null;
    Object.keys(shown).forEach(k => delete shown[k]);
    if (cy) { cy.destroy(); cy = null; }
    built = false;
  }

  function openBoard(key) {
    if (typeof key === 'string') setBoard(key);
    root = document.getElementById('cb');
    if (!root) return;
    root.classList.toggle('market', B.key === 'market');
    if (!built) build();
    root.hidden = false;
    isOpen = true;
    applyView(true);
    poll();
    clearInterval(pollTimer);
    pollTimer = setInterval(poll, POLL_MS);
    clearInterval(clockTimer);
    clockTimer = setInterval(updateFoot, 30000);
  }
  function close() {
    flushMoves();
    isOpen = false;
    clearInterval(pollTimer); clearInterval(clockTimer);
    // (2026-12-28) closing plays the opening in reverse (slides out clear of the sheet, goes behind it, shrinks away)
    if (root && root.classList.contains('cbFly')) {
      root.classList.remove('cbFly'); void root.offsetWidth; root.classList.add('cbBack');
      setTimeout(() => { root.classList.remove('cbBack'); if (!isOpen) root.hidden = true; }, 1300);
    } else if (root) root.hidden = true;
    endArrow && endArrow();
  }
  let clockTimer = null;

  // ---------- markup ----------
  function build() {
    built = true;
    root.innerHTML = `
  <div class="toast" id="cbToast" role="status" hidden></div>
  <div class="stage" id="cbStage">
    <div class="gate" id="cbGate"><div class="gate-card"><h1 class="logo">${B.title}</h1><p id="cbGateMsg">Connecting to ${B.link}…</p><button class="x-close" data-close>Back to terminal</button></div></div>

    <div class="panel-wrap fill" id="panelWrap" hidden>
      <div class="panel-frame">
        <div class="p-head">
          <div class="p-title">
            <h1 class="logo">${B.title}</h1>
            <span class="head-tools"><button class="x-close gm" id="pGm" hidden>GM</button><button class="x-close" data-close>Close</button></span>
            <span class="me" id="pMe"></span>
          </div>
          <input class="field" id="pSearch" type="search" placeholder="Search people, places, evidence" autocomplete="off">
          <div style="display:flex;gap:8px"><button class="btn primary" id="pAdd" style="flex:1;justify-content:center">Add a card</button></div>
          <div class="popout-hint">For the full board with arrows, pop this panel out and widen the window.</div>
        </div>
        <div class="p-body" id="pBody"></div>
      </div>
    </div>

    <div class="board" id="board" hidden>
      <div class="b-bar">
        <h1 class="logo">${B.title}</h1>
        <div class="sub"><span class="readout">${B.readout}</span><span class="kicker">Shared by every team</span></div>
        <div class="search">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="7" cy="7" r="5"/><path d="M11 11l4 4"/></svg>
          <input class="field" id="bSearch" type="text" placeholder="Find a card" autocomplete="off">
          <div class="b-sug" id="bSug" hidden></div>
          <datalist id="cbNames"></datalist>
        </div>
        <button class="btn" id="arrowBtn" title="Shortcut: A">Draw arrow</button>
        <button class="btn" id="pinBtn">Add a card</button>
        <button class="btn" id="mineBtn">My scenario</button>
        <button class="btn" id="fitBtn">Fit board</button>
        <button class="btn" id="tidyBtn" title="Lay the cards out neatly to fill the board">Tidy board</button>
        <button class="btn" id="untidyBtn" hidden>Undo tidy</button>
        <span class="grow"></span>
        <span class="me" id="bMe"></span>
        <span class="head-tools"><button class="x-close gm" id="bGm" hidden>GM tools</button><button class="btn" id="editBtn">Edit</button><button class="x-close" data-close>Close</button></span>
      </div>
      <div class="canvas-wrap">
        <div id="cy" aria-label="Investigation board"></div>
        <div class="holo-floor" aria-hidden="true"></div>
        <div class="holo-sweep" aria-hidden="true"></div>
        <div class="overlay-left">
          <button type="button" class="btn small key-btn" id="keyBtn">Key &#9662;</button>
          <div class="key-body">
          <span class="caption">Show arrows</span>
          <div id="teamToggles" style="display:grid;gap:8px"></div>
          <span class="caption" style="margin-top:6px">Frame colour</span>
          <div class="legend" id="legend"></div>
          </div>
        </div>
        <div class="status" id="status" hidden></div>
        <div class="obs-caption" id="obsCaption" hidden></div>
        <form class="popover" id="arrowForm" hidden>
          <span class="caption">New arrow</span><span class="readout" id="arrowFormTitle"></span>
          <input class="field" id="arrowLabel" placeholder="What connects them? e.g. paid off, seen at" maxlength="40" autocomplete="off">
          <div id="arrowHideWrap"></div>
          <div class="row"><button type="button" class="btn small" id="arrowCancel">Cancel</button><button class="btn small primary">Draw arrow</button></div>
        </form>
        <form class="popover" id="pinForm" hidden>
          <span class="caption">Add to the board</span>
          <span class="pick-one">Choose one:</span>
          <div class="seg" role="group" aria-label="Where the card comes from - choose one">
            <button type="button" id="srcLaw" aria-pressed="true">From M.A.C.</button>
            <button type="button" id="srcNew" aria-pressed="false">New clue</button>
          </div>
          <div id="lawFields" style="display:grid;gap:8px"><div class="combo" id="pinCombo"></div></div>
          <div id="newFields" style="display:grid;gap:8px" hidden>
            <input class="field" id="pinName" placeholder="Name, e.g. Torn betting slip" maxlength="60" autocomplete="off">
            <select class="field" id="pinType"></select>
            <textarea class="field" id="pinDetails" placeholder="What is it? Where was it found? Any player can edit this later."></textarea>
            <label class="picfield" for="pinImg"><span class="kicker">Picture (optional)</span><input type="file" id="pinImg" accept="image/*"></label>
          </div>
          <label class="picfield" for="pinCase"><span class="kicker">Scenario</span><select class="field" id="pinCase"></select></label>
          <textarea class="field" id="pinNote" placeholder="Your team's first note (optional)"></textarea>
          <div id="pinHideWrap"></div>
          <div class="row"><button type="button" class="btn small" id="pinCancel">Cancel</button><button class="btn small primary">Pin to board</button></div>
        </form>
        <aside class="drawer" id="drawer" hidden></aside>
      </div>
      <div class="b-foot" aria-label="Terminal status">
        <span><span class="led on" id="fLed"></span><span id="fLink">Link online</span></span>
        <span>Cards <b id="fCards">0</b></span>
        <span>Arrows <b id="fArrows">0</b></span>
        <span>Scenarios <b id="fCases">0</b></span>
        <span class="grow"></span>
        <span>${B.terminal}</span>
        <span id="fClock"></span>
        <span class="vents" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      </div>
    </div>
  </div>`;
    root.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
    wirePanel();
    wireBoard();
  }

  const $ = id => document.getElementById(id);

  function setOnline(on) {
    if (online === on) return;
    online = on;
    const led = $('fLed'), txt = $('fLink');
    if (led) led.className = 'led ' + (on ? 'on' : 'off');
    if (txt) txt.textContent = on ? 'Link online' : 'Link down · retrying';
  }

  function showGate(error, message, status) {
    const gate = $('cbGate');
    if (!gate) return;
    // Once the board has loaded, a hiccup shouldn't hide it; the footer LED shows the link is down.
    if (loaded && (error === 'loading' || error === 'offline' || status >= 500)) return;
    let text = message || 'Connecting to ' + B.link + '…';
    if (error === 'not_a_player') text = (message && /removed you/.test(message)) ? message : B.notPlayer;
    if (error === 'identity_not_shared') text = 'Share your Twitch identity with this extension to open the ' + B.name + '.';
    if (error === 'offline') text = 'Can\'t reach ' + B.link + ' right now. Trying again…';
    if (error === 'bad_key') text = 'This OBS view needs the right key at the end of its address (…?key=). Check CRIMEBOARD_OBS_KEY on Render.';
    $('cbGateMsg').textContent = text;
    gate.hidden = false;
    $('panelWrap').hidden = true; $('board').hidden = true;
    if (error === 'not_a_player') loaded = false;
  }
  function hideGate() { const g = $('cbGate'); if (g) g.hidden = true; }

  let announceTimer;
  function announce(text) {
    const el = $('cbToast');
    if (!el) return;
    el.textContent = text; el.hidden = false;
    clearTimeout(announceTimer); announceTimer = setTimeout(() => { el.hidden = true; }, 6000);
  }

  // ---------- view: list in the panel, full board when popped out ----------
  let mode = null;
  function applyView(force) {
    if (!isOpen || !loaded) return;
    hideGate();
    const w = $('cbStage').clientWidth;
    const next = (OBS || w >= 640) ? 'board' : 'panel';
    if (next === mode && !force) { if (mode === 'board' && cy) cy.resize(); return; }
    const first = mode !== next;
    mode = next;
    $('panelWrap').hidden = mode !== 'panel';
    $('board').hidden = mode !== 'board';
    if (mode === 'board') {
      initCy(); cy.resize();
      if (first) { cy.fit(undefined, 40); setTimeout(goMine, 150); }
    }
    renderAll();
  }
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => applyView()).observe(document.documentElement);
  } else {
    window.addEventListener('resize', () => applyView());
  }

  function renderMe() {
    const t = myTeam();
    const sc = myScenario();
    const teamLabel = t && tName(t) !== me.name ? ' · ' + teamWord(t) : '';
    const html = `${dot(t || 'none')}${esc(me.name)}${teamLabel}${sc && me.team ? ' · ' + esc(caseOf(sc).name) : ''}`;
    $('pMe').innerHTML = html;
    try { renderLock(); } catch (e) { console.error('lock display', e); }
    $('pGm').hidden = !me.isGM;
    $('bGm').hidden = !me.isGM;
  }
  const noTeamHtml = () => (!me.team && !me.isGM) ? '<p class="no-team">You can read the board, but you need a team to add things. Ask the GM to put you on one.</p>' : '';

  // Re-rendering a form throws away what's been typed. While someone is typing in a panel or
  // drawer, a background update waits until they click away, and typed text is carried over.
  let renderPending = false;
  let renderTimer = null;
  function scheduleRender() { clearTimeout(renderTimer); renderTimer = setTimeout(() => { if (isOpen) renderAll(); }, 300); }
  function busyIn(container) {
    const a = document.activeElement;
    return !!(container && a && container.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName));
  }
  function keepTyping(container, fn) {
    const vals = {};
    container.querySelectorAll('input[id]:not([type=file]), textarea[id], select[id]').forEach(el => { vals[el.id] = el.value; });
    fn();
    Object.entries(vals).forEach(([id, v]) => { const el = $(id); if (el && container.contains(el) && v && !el.value) el.value = v; });
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (renderPending && isOpen) { renderPending = false; renderAll(); } }, 150));

  function renderAll() {
    if (!isOpen || !loaded) return;
    if (OBS && OBS.interactive) { fillObsPicker(); holdZoomHook(); }
    renderMe();
    if (mode === 'panel') {
      if (busyIn($('pBody'))) { renderPending = true; return; }
      keepTyping($('pBody'), renderPanel);
    }
    if (mode === 'board') {
      refreshCy();
      if (busyIn($('drawer'))) { renderPending = true; return; }
      keepTyping($('drawer'), renderDrawer);
    }
  }

  // ---------- shared pieces (panel and drawer) ----------
  function connectionsHtml(i) {
    const ls = linksFor(i.id);
    if (!ls.length) return '<p class="empty">No arrows to or from this card yet.</p>';
    return ls.map(l => {
      const out = l.from === i.id, other = item(out ? l.to : l.from);
      if (!other) return '';
      return `<div class="conn">${dot(l.team, tName(l.team) + ' · ' + l.by)}
        <span class="arrow">${out ? '→' : '←'}</span>
        <span style="min-width:0"><button class="go" data-go="${other.id}">${esc(other.name)}</button>${other.caseId !== i.caseId ? ` <span class="kicker">in ${esc(caseOf(other.caseId).name)}</span>` : ''}
        <span class="sub" style="color:var(--muted);font-size:12px"> ${esc(l.label || '')}</span></span></div>`;
    }).join('');
  }
  function notesHtml(i) {
    const ns = allNotesFor(i);
    if (!ns.length) return '<p class="empty">No notes yet. Be the first team to add one.</p>';
    return ns.map(n => `<div class="note" style="--tc:${tColor(n.team)}"><span class="who"><span class="chip" style="background:${tColor(n.team)}">${esc(tName(n.team))}</span>${esc(n.by)} · ${ago(n.at)}${n.where !== i.caseId ? ` · in ${esc(caseOf(n.where).name)}` : ''}${n.hidden ? ' ' + hiddenChip : ''}${me.isGM ? `<button class="del" data-shownote="${n.id}" data-on="${n.hidden ? 1 : 0}">${n.hidden ? 'Reveal' : 'Hide'}</button>` : ''}${(me.isGM || n.by === me.name) ? `<button class="del" data-delnote="${n.id}">Delete</button>` : ''}</span><p>${esc(n.text)}</p></div>`).join('');
  }
  function alsoHtml(i) {
    const cs = copiesOf(i);
    if (!cs.length) return '';
    return `<section class="also"><span class="caption">Also on the board in</span>${cs.map(c =>
      `<div class="conn"><span class="arrow">⇄</span><button class="go" data-go="${c.id}">${esc(caseOf(c.caseId).name)}</button><span class="kicker">pinned by ${teamWord(c.team)}</span></div>`).join('')}
      <p class="sub" style="margin:0;font-size:12px;color:var(--muted)">Notes from every copy are shown together below.</p></section>`;
  }
  let editing = null;
  function detailsHtml(i, prefix) {
    const law = i.src === 'record';
    const rec = recordFor(i);
    if (editing === i.id && !law) {
      return `<form class="details" id="${prefix}EditForm">
        <span class="kicker">Edit details</span>
        <input class="field" id="${prefix}EditName" value="${esc(i.name)}" maxlength="60" required>
        ${i.src === 'player' ? `<select class="field" id="${prefix}EditType">${CARD_TYPES.map(t => `<option${t === i.type ? ' selected' : ''}>${t}</option>`).join('')}</select>` : ''}
        <textarea class="field" id="${prefix}EditText" rows="5">${esc(i.details || '')}</textarea>
        ${i.src === 'player' ? `<label class="picfield" for="${prefix}EditImg"><span class="kicker">Change picture</span><input type="file" id="${prefix}EditImg" accept="image/*"></label>` : ''}
        <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn small" id="${prefix}EditCancel">Cancel</button><button class="btn small primary">Save</button></div>
      </form>`;
    }
    const edited = i.editedBy ? 'Edited by ' + esc(i.editedBy) + ' · ' + ago(i.editedAt) : '';
    const meta = law ? (rec ? `<span class="src">Case file</span><span>${esc(rec.sub || 'From M.A.C. · kept up to date')}</span>`
                            : '<span class="src gone">Case file</span><span>No longer in M.A.C.</span>')
      : i.src === 'pending' ? `<span class="src lead">New lead</span><span>Waiting for the GM to add it${edited ? ' · ' + edited : ''}</span>`
      : `<span class="src player">Player clue</span><span>${edited}</span>`;
    const text = detailsOf(i);
    // A lead whose name is a near miss for a M.A.C. record is probably a typo: offer to link it.
    const near = (i.src === 'pending' && canChange(i)) ? RECORDS.map(r => ({ r, d: nearness(i.name, r.name) })).filter(x => x.d >= 0)
      .sort((a, b) => a.d - b.d).slice(0, 3) : [];
    const fix = near.length ? `<div class="lead-fix"><span class="kicker">Typo? Did you mean…</span>${near.map(({ r }) =>
      `<button type="button" class="btn small" data-linkrec="${esc(r.name)}">Link to M.A.C.: ${esc(r.name)}</button>`).join('')}</div>` : '';
    return `<div class="details${i.src === 'pending' ? ' lead' : ''}"><div class="meta">${meta}</div>
      <p>${text ? esc(text) : '<span class="empty">No details yet.</span>'}</p>${fix}
      ${law ? '' : `<button class="btn small" id="${prefix}Edit" style="justify-self:start">Edit details</button>`}</div>`;
  }
  function wireDetails(i, prefix) {
    document.querySelectorAll('#cb [data-linkrec]').forEach(btn => btn.onclick = () =>
      op({ op: 'editCard', id: i.id, name: btn.dataset.linkrec }).then(ok => { if (ok) renderAll(); }));
    const eb = $(prefix + 'Edit');
    if (eb) eb.onclick = () => { editing = i.id; renderAll(); const t = $(prefix + 'EditText'); if (t) t.focus(); };
    const f = $(prefix + 'EditForm');
    if (f) {
      $(prefix + 'EditCancel').onclick = () => { editing = null; renderAll(); };
      f.onsubmit = async e => {
        e.preventDefault();
        const pic = await readPicture($(prefix + 'EditImg'));
        const body = { op: 'editCard', id: i.id, name: $(prefix + 'EditName').value.trim(), details: $(prefix + 'EditText').value.trim() };
        if ($(prefix + 'EditType')) body.type = $(prefix + 'EditType').value;
        if (pic) body.img = pic;
        const ok = await op(body);
        if (ok) { editing = null; renderAll(); }
      };
    }
  }
  // GM: the "who can see this" switch at the top of a card, arrow or family person.
  function gmShowHtml(hidden, prefix, what) {
    if (!me.isGM) return '';
    return `<section class="gm-reveal${hidden ? '' : ' on'}"><span class="caption">Players</span>
      <p class="sub">${hidden ? 'Hidden - only you can see ' + what + '.' : 'Players can see ' + what + '.'}</p>
      <button type="button" class="btn small${hidden ? ' primary' : ''}" id="${prefix}Show">${hidden ? 'Reveal to players' : 'Hide from players'}</button></section>`;
  }
  function wireShow(prefix, body) { const b = $(prefix + 'Show'); if (b) b.onclick = () => { b.disabled = true; op(body(b)).then(() => { b.disabled = false; }); }; }

  // One person in a crime family: who they are, who they answer to, who answers to them. The GM
  // also gets the reveal switch and an edit form.
  function famPersonHtml(f, p, prefix) {
    const rec = famRec(p);
    const boss = f.people.find(x => x.id === p.reportsTo);
    const crew = f.people.filter(x => x.reportsTo === p.id).sort(rankSort);
    const text = [p.details, rec && rec.details].filter(Boolean).join('\n\n');
    const go = x => `<button class="go" data-famgo="${x.id}">${esc(x.name)}</button> ${rankChip(x.rank)}${me.isGM && !famRevealed(x) ? ' ' + hiddenChip : ''}`;
    let html = gmShowHtml(!famRevealed(p), prefix + 'Fam', 'them (a reveal shows them to the Judges and the Perps)');
    html += `<div class="details"><div class="meta"><span class="src">${rec ? 'Case file' : 'Family file'}</span><span>${esc(rec ? (rec.sub || 'From M.A.C.') : f.name + ' family')}</span></div>
      <p>${text ? esc(text) : '<span class="empty">No details yet.</span>'}</p></div>`;
    html += `<section><span class="caption">Answers to</span>${boss ? `<div class="conn"><span class="arrow">↑</span><span>${go(boss)}</span></div>` : '<p class="empty">Nobody - top of the family.</p>'}</section>`;
    html += `<section><span class="caption">Runs</span>${crew.length ? crew.map(x => `<div class="conn"><span class="arrow">↓</span><span>${go(x)}</span></div>`).join('') : '<p class="empty">Nobody under them.</p>'}</section>`;
    if (me.isGM) {
      const others = f.people.filter(x => x.id !== p.id).sort(rankSort);
      html += `<form class="details" id="${prefix}FamEdit"><span class="caption">Edit (GM)</span>
        <input class="field" name="name" value="${esc(p.name)}" maxlength="60" list="cbMacPeople" aria-label="Name">
        <select class="field" name="rank" aria-label="Rank">${RANKS.map(r => `<option${r === p.rank ? ' selected' : ''}>${r}</option>`).join('')}</select>
        <select class="field" name="reportsTo" aria-label="Answers to"><option value="">Answers to nobody</option>${others.map(x => `<option value="${x.id}"${x.id === p.reportsTo ? ' selected' : ''}>Answers to ${esc(x.name)} (${x.rank})</option>`).join('')}</select>
        <textarea class="field" name="details" rows="3" placeholder="Family notes (players see these once revealed)">${esc(p.details || '')}</textarea>
        <div class="card-tools"><button class="btn small primary">Save</button><button type="button" class="btn small danger" id="${prefix}FamRemove">Remove from family</button></div></form>`;
    }
    return html;
  }
  function wireFamPerson(f, p, prefix, goTo, after) {
    document.querySelectorAll('#cb [data-famgo]').forEach(b => b.onclick = () => goTo(b.dataset.famgo));
    wireShow(prefix + 'Fam', () => ({ op: 'gmFamShow', familyId: f.id, personId: p.id, board: 'both', on: !famRevealed(p) }));
    const form = $(prefix + 'FamEdit');
    if (form) form.onsubmit = e => { e.preventDefault(); if (document.activeElement) document.activeElement.blur();
      op({ op: 'gmFamEditPerson', familyId: f.id, personId: p.id, name: form.elements.name.value, rank: form.elements.rank.value,
        reportsTo: form.elements.reportsTo.value || null, details: form.elements.details.value }); };
    const rm = $(prefix + 'FamRemove');
    if (rm) rm.onclick = async () => { if (!armed(rm, 'Click again - their people move up to their boss')) return;
      const ok = await op({ op: 'gmFamRemovePerson', familyId: f.id, personId: p.id }); if (ok && after) after(); };
  }
  const macPeopleList = () => `<datalist id="cbMacPeople">${RECORDS.filter(r => r.kind === 'person' || r.kind === 'robot').map(r => `<option value="${esc(r.name)}">`).join('')}</datalist>`;

  const canFlag = i => isTall(i.type) && !!myTeam();
  function flagsHtml(i, prefix) {
    if (!isTall(i.type)) return '';
    const set = flagsOf(i);
    if (!canFlag(i)) return set.length ? `<section><span class="caption">Status</span><div class="flag-row">${flagChips(i)}</div></section>` : '';
    const who = f => set.includes(f)
      ? ` title="${esc(f.on)}${i.flagBy && i.flagBy[f.id] ? ' - set by ' + esc(i.flagBy[f.id].by) + ', ' + ago(i.flagBy[f.id].at) : ''}. Click to clear."`
      : ` title="Flag as ${esc(f.on.toLowerCase())}"`;
    return `<section><span class="caption">Status</span><div class="flag-row" id="${prefix}Flags">${FLAGS.map(f => {
      const on = set.includes(f);
      // A lit status shows an x: clicking it again clears it.
      return `<button type="button" class="flag-btn${on ? ' on' : ''}" data-flag="${f.id}" aria-pressed="${on}" aria-label="${esc(f.label)}${on ? ' (on - click to clear)' : ''}" style="--fb:${f.bg};--ff:${f.fg}"${who(f)}>${f.label}${on ? '<span class="flag-x" aria-hidden="true">✕</span>' : ''}</button>`;
    }).join('')}</div>${set.length ? '<p class="flag-hint">Click a lit status to clear it.</p>' : ''}</section>`;
  }
  function wireFlags(i, prefix) {
    const row = $(prefix + 'Flags');
    if (!row) return;
    row.querySelectorAll('[data-flag]').forEach(btn => btn.onclick = () => {
      btn.disabled = true;
      op({ op: 'setFlag', id: i.id, flag: btn.dataset.flag, on: btn.getAttribute('aria-pressed') !== 'true' }).then(() => { btn.disabled = false; });
    });
  }
  function cardToolsHtml(i, prefix) {
    if (!canChange(i)) return '';
    return `<div class="card-tools">${me.isGM ? `<button class="btn small" id="${prefix}ShowCard">Show on stream</button>` : ''}<button class="btn small danger" id="${prefix}DelCard">Take this card down</button></div>`;
  }
  function wireCardTools(i, prefix, after) {
    const sh = $(prefix + 'ShowCard');
    if (sh) sh.onclick = () => showOnStream('card:' + i.id);
    const b = $(prefix + 'DelCard');
    if (!b) return;
    b.onclick = async () => {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Click again to remove it, its arrows and notes'; return; }
      const ok = await op({ op: 'deleteCard', id: i.id });
      if (ok && after) after();
    };
  }
  function addNoteForm(prefix) {
    if (!myTeam()) return '';
    return `<form class="addnote" id="${prefix}NoteForm">
      <textarea class="field" id="${prefix}NoteText" placeholder="Add a note for ${esc(tName(myTeam()))}" required></textarea>
      ${me.isGM ? gmHideToggle(prefix + 'NoteHide') : ''}
      <button class="btn primary" style="justify-self:end">Add note</button></form>`;
  }
  function wireNoteForm(prefix, itemId, container) {
    const f = $(prefix + 'NoteForm');
    if (f) f.onsubmit = async e => {
      e.preventDefault();
      const ta = $(prefix + 'NoteText');
      const t = ta.value.trim();
      if (!t) return;
      ta.blur();
      const ok = await op(Object.assign({ op: 'addNote', itemId, text: t }, me.isGM ? { hidden: readHide(prefix + 'NoteHide') } : {}));
      if (ok) { const again = $(prefix + 'NoteText'); if (again) again.value = ''; }
    };
    container.querySelectorAll('[data-shownote]').forEach(b => b.onclick = () => op({ op: 'gmShowThing', kind: 'note', id: b.dataset.shownote, on: b.dataset.on === '1' }));
    container.querySelectorAll('[data-delnote]').forEach(b => b.onclick = () => {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Sure?'; return; }
      op({ op: 'deleteNote', id: b.dataset.delnote });
    });
  }

  // New cards fill the first empty spot on a grid inside their scenario, so they never spill
  // into a neighbouring scenario's area.
  function freeSpot(caseId) {
    const sib = state.items.filter(x => x.caseId === caseId);
    if (!sib.length) {
      // An empty scenario goes to the right of everything else on the board.
      const maxX = state.items.length ? Math.max(...state.items.map(s => s.x)) : 0;
      return { x: state.items.length ? maxX + 400 : 200, y: 200 };
    }
    const left = Math.min(...sib.map(s => s.x)), top = Math.min(...sib.map(s => s.y));
    const cols = Math.max(4, Math.round((Math.max(...sib.map(s => s.x)) - left) / 150) + 1);
    const free = (px, py) => !sib.some(s => Math.abs(s.x - px) < 110 && Math.abs(s.y - py) < 150);
    let x = left, y = top;
    for (let n = 0; n < 400; n++) { x = left + (n % cols) * 150; y = top + Math.floor(n / cols) * 170; if (free(x, y)) break; }
    return { x, y };
  }
  async function createCard(card) {
    const spot = freeSpot(card.caseId);
    const res = await op(Object.assign({ op: 'addCard' }, card, spot));
    return res ? res.id : null;
  }

  // ---------- type-ahead over every M.A.C. record ----------
  let comboSeq = 0;
  function makeCombo(rootEl, getCaseId) {
    const uid = 'cbcombo' + (++comboSeq);
    rootEl.innerHTML = `<div class="combo-box">
        <input class="field" id="${uid}" role="combobox" aria-expanded="false" aria-controls="${uid}-list" aria-autocomplete="list"
          placeholder="Type a name, or open the list" autocomplete="off">
        <button type="button" class="combo-toggle" aria-label="Show everything" tabindex="-1">▾</button>
      </div>
      <ul class="combo-list" id="${uid}-list" role="listbox" hidden></ul>`;
    const input = rootEl.querySelector('input'), list = rootEl.querySelector('ul'), toggle = rootEl.querySelector('.combo-toggle');
    let picked = -1, active = -1;
    const whereIs = r => state.items.filter(x => x.src !== 'player' && nameKey(x.name) === nameKey(r.name));
    function render() {
      const q = input.value.trim().toLowerCase();
      const caseId = getCaseId();
      const score = r => { const n = r.name.toLowerCase(); return !q ? 1 : n.startsWith(q) ? 4 : n.split(/\s+/).some(w => w.startsWith(q)) ? 3 : n.includes(q) ? 2 : (r.details || '').toLowerCase().includes(q) ? 1 : 0; };
      const shown = RECORDS.map((r, k) => ({ r, k, sc: score(r) })).filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc || a.r.name.localeCompare(b.r.name));
      let html = `<li class="combo-count" role="presentation">${shown.length} of ${RECORDS.length} in M.A.C.</li>`;
      const best = g => Math.max(0, ...shown.filter(({ r }) => KIND_GROUP[r.kind] === g).map(x => x.sc));
      ['People', 'Places', 'Items'].sort((a, b) => best(b) - best(a)).forEach(g => {
        const rows = shown.filter(({ r }) => KIND_GROUP[r.kind] === g);
        if (!rows.length) return;
        html += `<li class="combo-group" role="presentation">${g}</li>`;
        rows.forEach(({ r, k }) => {
          const where = whereIs(r), here = where.some(x => x.caseId === caseId);
          const status = here ? 'Already in this scenario' : where.length ? 'Also in ' + [...new Set(where.map(x => caseOf(x.caseId).name))].join(', ') : (r.sub || '');
          const t = KIND_TYPE[r.kind];
          html += `<li role="option" id="${uid}-o${k}" data-k="${k}" aria-disabled="${here}" class="${here ? 'off' : ''}">
            <span class="ico${isTall(t) ? ' tall' : ''}"><img src="${esc(imgState[r.img] === 'bad' || !r.img ? standInPicture(t, r.name) : r.img)}" data-fallback="${esc(t)}|${esc(r.name)}" data-url="${esc(r.img || '')}" alt="" loading="lazy"></span>
            <span class="txt"><b>${esc(r.name)}</b><small>${t}${status ? ' · ' + esc(status) : ''}</small></span></li>`;
        });
      });
      if (!shown.length) html += `<li class="combo-empty" role="presentation">Nothing in M.A.C. matches “${esc(input.value)}”.</li>`;
      const typed = input.value.trim();
      if (typed && !REC_INDEX.has(nameKey(typed))) {
        // A near miss ("Bashr Tarr", "bashar tar") is almost always a typo: offer the real record
        // first so nobody makes a lead that never turns into the case file.
        const shownK = new Set(shown.map(x => x.k));
        const near = typed.length >= 3 ? RECORDS.map((r, k) => ({ r, k, d: nearness(typed, r.name) }))
          .filter(x => x.d >= 0 && !shownK.has(x.k)).sort((a, b) => a.d - b.d).slice(0, 4) : [];
        if (near.length) {
          html += `<li class="combo-group warn" role="presentation">Did you mean…?</li>`;
          near.forEach(({ r, k }) => {
            const where = whereIs(r), here = where.some(x => x.caseId === caseId), t = KIND_TYPE[r.kind];
            html += `<li role="option" id="${uid}-o${k}" data-k="${k}" aria-disabled="${here}" class="${here ? 'off' : ''}">
              <span class="ico${isTall(t) ? ' tall' : ''}"><img src="${esc(imgState[r.img] === 'bad' || !r.img ? standInPicture(t, r.name) : r.img)}" data-fallback="${esc(t)}|${esc(r.name)}" data-url="${esc(r.img || '')}" alt="" loading="lazy"></span>
              <span class="txt"><b>${esc(r.name)}</b><small>${t} in M.A.C.${here ? ' · Already in this scenario' : ''}</small></span></li>`;
          });
        }
        html += `<li class="combo-group" role="presentation">${near.length ? 'No, it really is new' : 'Not in M.A.C. yet?'}</li>`;
        [['person', 'Add as a new person'], ['place', 'Add as a new place'], ['item', 'Add as a new item'], ['crime', 'Add as a new crime'], ['group', 'Add as a new group']].forEach(([kind, label]) => {
          html += `<li role="option" class="new" id="${uid}-n${kind}" data-new="${kind}">
            <span class="ico${kind === 'person' ? ' tall' : ''} plus">+</span>
            <span class="txt"><b>${label}: “${esc(typed)}”</b><small>A new lead until the GM adds the case file</small></span></li>`;
        });
      }
      list.innerHTML = html;
      list.querySelectorAll('img[data-fallback]').forEach(im => im.onerror = () => {
        const [t, n] = im.dataset.fallback.split('|');
        if (im.dataset.url) imgState[im.dataset.url] = 'bad';
        im.onerror = null; im.src = standInPicture(t, n);
      });
      list.querySelectorAll('[role=option]').forEach(li => li.onmousedown = e => { e.preventDefault(); if (li.classList.contains('off')) return; pickOption(li); });
      active = -1;
    }
    const options = () => [...list.querySelectorAll('[role=option]:not(.off)')];
    function setActive(n) {
      const os = options(); if (!os.length) return;
      active = (n + os.length) % os.length;
      os.forEach((o, i) => o.classList.toggle('act', i === active));
      os[active].scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', os[active].id);
    }
    function open() { render(); list.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
    function choose(k) { picked = { name: RECORDS[k].name }; input.value = RECORDS[k].name; rootEl.classList.add('picked'); rootEl.classList.remove('newlead'); close(); }
    function pickOption(li) {
      if (li.dataset.new) { picked = { newKind: li.dataset.new, name: input.value.trim() }; rootEl.classList.add('picked', 'newlead'); close(); }
      else choose(+li.dataset.k);
    }
    let quietFocus = false;
    input.onfocus = () => { if (quietFocus) { quietFocus = false; return; } open(); };
    input.oninput = () => { picked = -1; rootEl.classList.remove('picked', 'need', 'newlead'); open(); };
    input.onblur = () => setTimeout(close, 120);
    toggle.onmousedown = e => { e.preventDefault(); if (list.hidden) { input.focus(); open(); } else close(); };
    input.onkeydown = e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) open(); setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); const os = options(); if (active >= 0 && os[active]) pickOption(os[active]); else if (os.length === 1) pickOption(os[0]); }
      else if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); close(); }
    };
    return {
      // -1 nothing picked, a record (by name), or { newKind, name } for a new lead
      value: () => picked,
      reset() { picked = -1; input.value = ''; rootEl.classList.remove('picked', 'need', 'newlead'); close(); },
      refresh() { if (picked !== -1 && !picked.newKind && whereIs(picked).some(x => x.caseId === getCaseId())) this.reset(); if (!list.hidden) render(); },
      flag() { rootEl.classList.add('need'); input.focus(); },
      // Puts the cursor in the name box without dropping the whole list open; typing opens it.
      focus() { quietFocus = true; input.focus(); if (document.activeElement !== input) quietFocus = false; }
    };
  }
  function cardFromCombo(v, caseId, note) {
    if (v.newKind) return { src: 'pending', name: v.name, kind: v.newKind, caseId, note };
    return { src: 'record', name: v.name, caseId, note };
  }

  // ---------- GM tools ----------
  // Teams (name, colour, scenario, members), scenarios, players, what's on stream, and whether the
  // board is being saved. Every change goes through op() and is checked again on the server.
  const memberValue = p => p.character || p.name;
  function gmHtml() {
    if (!gm) return '<p class="empty">Loading GM tools…</p>';
    const caseOpts = sel => state.cases.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
    const known = [...new Set(gm.players.map(memberValue).concat(gm.players.map(p => p.name)))].sort();
    const teams = (state.teams || []).map(t => `
      <div class="gm-team" style="--tc:${t.color}">
        <form class="gm-row team-head" data-editteam="${t.id}">
          <input class="field" name="name" value="${esc(t.name)}" maxlength="40" aria-label="Team name">
          <input type="color" name="color" value="${esc(t.color)}" aria-label="Team colour">
          <button class="btn small">Save</button>
        </form>
        <label class="picfield"><span class="kicker">Playing</span><select class="field" data-teamcase="${t.id}">${caseOpts(t.caseId)}</select></label>
        <div class="members">${t.members.length ? t.members.map(m => `<span class="member">${esc(m)}<button type="button" aria-label="Take ${esc(m)} off the team" data-unmember="${esc(m)}">×</button></span>`).join('') : '<span class="empty">No Judges yet</span>'}</div>
        <form class="gm-row" data-addmember="${t.id}"><input class="field" name="name" list="cbKnown" placeholder="Add a Judge (character or Twitch name)" maxlength="60" autocomplete="off"><button class="btn small primary">Add</button></form>
        <div class="card-tools"><button type="button" class="btn small" data-show="team:${t.id}">Show on stream</button><button type="button" class="btn small danger" data-delteam="${t.id}">Delete team</button></div>
      </div>`).join('');
    const cases = state.cases.map(c => {
      const used = state.items.filter(i => i.caseId === c.id).length;
      // Each scenario is its own box: the name on a full-width line (so you can see which one
      // you're editing), then how many cards it has, who's investigating it, and its buttons.
      const on = (state.teams || []).filter(t => t.caseId === c.id);
      return `<form class="gm-case" data-rename="${c.id}" style="--tc:${on[0] ? on[0].color : retint('#66fbfd')}">
        <input class="field" value="${esc(c.name)}" maxlength="60" aria-label="Scenario name">
        <span class="kicker">${used} card${used === 1 ? '' : 's'} · ${on.length ? on.map(t => teamWord(t.id)).join(', ') : 'no team on it'}</span>
        <span class="card-tools"><button class="btn small">Rename</button><button type="button" class="btn small" data-show="case:${c.id}">Show on stream</button>${used ? '' : `<button type="button" class="btn small danger" data-delcase="${c.id}">Delete</button>`}</span></form>`;
    }).join('');
    const players = gm.players.length ? gm.players.map(p => `<div class="gm-row three"><span class="who"><b>${esc(p.character || p.name)}</b><small>${esc(p.name)} · ${p.team ? teamWord(p.team) : 'no team'}</small></span>
        <select class="field" data-moveplayer="${esc(memberValue(p))}" aria-label="Team for ${esc(memberValue(p))}"><option value="">No team</option>${(state.teams || []).map(t => `<option value="${t.id}"${p.team === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
        <button class="btn small" data-removeplayer="${esc(p.uid)}">Remove</button></div>`).join('')
      : '<p class="empty">Players appear here the first time they open the board.</p>';
    const blocked = gm.blocked.length ? `<section><span class="caption">Removed from the board</span><div class="gm-list">${gm.blocked.map(b => `<div class="gm-row"><span class="who"><b>${esc(b.name)}</b></span><button class="btn small" data-allow="${esc(b.uid)}">Let back in</button></div>`).join('')}</div></section>` : '';
    const sv = gm.saving || {};
    const status = [
      sv.persistent ? `Saved to GitHub${sv.lastSavedAt ? ' · last save ' + ago(Date.parse(sv.lastSavedAt)) : ''} · daily backups on` : '<b>Not saved between restarts</b> - add GITHUB_TOKEN on Render',
      sv.channelLocked ? 'GM locked to your channel' : '<b>Set TWITCH_CHANNEL_ID on Render</b>',
      sv.obs ? 'OBS view on' : 'OBS view off - set CRIMEBOARD_OBS_KEY on Render'
    ].map(x => `<li>${x}</li>`).join('');
    return `<datalist id="cbKnown">${known.map(k => `<option value="${esc(k)}">`).join('')}</datalist>
      <section><span class="caption">On stream</span>
        <div class="card-tools"><button type="button" class="btn small primary" data-show="all">Show whole board</button></div>
        <label class="toggle"><input type="checkbox" id="gmSwitch"${gmSwitchScene ? ' checked' : ''}>Also switch OBS to the board</label>
        <p class="sub hint">“Show on stream” buttons on cards, teams and scenarios move the OBS view there.</p></section>
      <section><span class="caption">Teams</span><div class="gm-list">${teams}</div>
        <form class="gm-row" id="gmAddTeam"><input class="field" name="name" placeholder="New team, e.g. Blue Judge Team" maxlength="40"><input type="color" name="color" value="#1f63ff" aria-label="New team colour"><button class="btn small primary">Add</button></form></section>
      <section><span class="caption">Scenarios</span><div class="gm-list">${cases}</div>
        <form class="gm-row" id="gmAddCase"><input class="field" id="gmNewCase" placeholder="New scenario, e.g. The Good Cheat" maxlength="60"><button class="btn small primary">Add</button></form></section>
      <section><span class="caption">Players</span><div class="gm-list">${players}</div></section>
      ${blocked}
      <section><span class="caption">Hidden things</span>
        <label class="toggle"><input type="checkbox" id="gmHideNew"${gmHideNew() ? ' checked' : ''}>New cards, arrows and notes I add start hidden</label>
        <p class="sub hint">Hidden things are faded with a dashed frame and only you can see them. Reveal or hide anything from its card, arrow or note. ${(() => { const n = state.items.filter(i => i.hidden).length + state.links.filter(l => l.hidden).length + state.notes.filter(x => x.hidden).length; return n ? n + ' hidden on this board now.' : 'Nothing hidden on this board right now.'; })()}</p></section>
      ${famGmHtml()}
      <section><span class="caption">Saving</span><ul class="gm-status">${status}</ul></section>`;
  }
  // GM tools: crime families. Families are shared by both boards; people are added hidden and
  // revealed one at a time (to the Judges and the Perps together).
  function famGmHtml() {
    const fams = families().map(f => {
      const ppl = [...f.people].sort(rankSort);
      return `<div class="gm-team" style="--tc:${f.color}">
        <form class="gm-row team-head" data-famedit="${f.id}">
          <input class="field" name="name" value="${esc(f.name)}" maxlength="60" aria-label="Family name">
          <input type="color" name="color" value="${esc(f.color)}" aria-label="Family colour"><button class="btn small">Save</button></form>
        <div class="gm-list">${ppl.length ? ppl.map(p => `<div class="gm-row three"><span class="who"><b>${esc(p.name)}</b><small>${esc(p.rank)} · ${famRevealed(p) ? 'revealed' : 'hidden'}</small></span>
            <button type="button" class="btn small" data-famopen="${f.id}:${p.id}">Open</button>
            <button type="button" class="btn small${famRevealed(p) ? '' : ' primary'}" data-famshow="${f.id}:${p.id}" data-on="${famRevealed(p) ? 0 : 1}">${famRevealed(p) ? 'Hide' : 'Reveal'}</button></div>`).join('')
          : '<p class="empty">Nobody in this family yet.</p>'}</div>
        <form class="gm-fam-add" data-famadd="${f.id}">
          <input class="field" name="name" list="cbMacPeople" placeholder="Add someone (M.A.C. name or new)" maxlength="60" autocomplete="off">
          <select class="field" name="rank" aria-label="Rank">${RANKS.map(r => `<option${r === 'Soldier' ? ' selected' : ''}>${r}</option>`).join('')}</select>
          <select class="field" name="reportsTo" aria-label="Answers to"><option value="">Answers to nobody</option>${ppl.map(x => `<option value="${x.id}">Answers to ${esc(x.name)}</option>`).join('')}</select>
          <button class="btn small primary">Add (hidden)</button></form>
        <div class="card-tools"><button type="button" class="btn small danger" data-famdel="${f.id}">Delete family</button></div>
      </div>`;
    }).join('');
    return `${macPeopleList()}<section><span class="caption">Crime families</span>
      <p class="sub hint">Shown below the scenarios on both boards. Everyone you add starts hidden; reveal people one at a time and they appear for the Judges and the Perps.</p>
      <div class="gm-list">${fams}</div>
      <form class="gm-row" id="gmAddFam"><input class="field" name="name" placeholder="New family, e.g. Sinatra" maxlength="60"><input type="color" name="color" value="#c8913a" aria-label="Family colour"><button class="btn small primary">Add</button></form></section>`;
  }
  function wireFamGm(container) {
    const hn = container.querySelector('#gmHideNew'); if (hn) hn.onchange = () => setGmHideNew(hn.checked);
    const addF = container.querySelector('#gmAddFam');
    if (addF) addF.onsubmit = async e => { e.preventDefault(); const v = addF.elements.name.value.trim(); if (!v) return; addF.elements.name.blur();
      const ok = await op({ op: 'gmFamAdd', name: v, color: addF.elements.color.value }); if (ok) addF.elements.name.value = ''; };
    container.querySelectorAll('[data-famedit]').forEach(f => f.onsubmit = e => { e.preventDefault(); if (document.activeElement) document.activeElement.blur();
      op({ op: 'gmFamEdit', familyId: f.dataset.famedit, name: f.elements.name.value, color: f.elements.color.value }); });
    container.querySelectorAll('[data-famdel]').forEach(b => b.onclick = () => { if (armed(b, 'Click again to delete the family and everyone in it')) op({ op: 'gmFamDelete', familyId: b.dataset.famdel }); });
    container.querySelectorAll('[data-famadd]').forEach(f => f.onsubmit = async e => { e.preventDefault();
      const v = f.elements.name.value.trim(); if (!v) return f.elements.name.focus();
      if (document.activeElement) document.activeElement.blur();
      const ok = await op({ op: 'gmFamAddPerson', familyId: f.dataset.famadd, name: v, rank: f.elements.rank.value, reportsTo: f.elements.reportsTo.value || null });
      if (ok) { const again = container.querySelector(`[data-famadd="${f.dataset.famadd}"] input[name=name]`); if (again) { again.value = ''; again.focus(); } } });
    container.querySelectorAll('[data-famshow]').forEach(b => b.onclick = () => { const [fid, pid] = b.dataset.famshow.split(':');
      op({ op: 'gmFamShow', familyId: fid, personId: pid, board: 'both', on: b.dataset.on === '1' }); });
    container.querySelectorAll('[data-famopen]').forEach(b => b.onclick = () => { const [fid, pid] = b.dataset.famopen.split(':');
      if (mode === 'board') { const n = cy.getElementById('fm:' + fid + ':' + pid); select({ kind: 'fam', id: n.id(), fid, pid }); if (n.length) cy.animate({ center: { eles: n } }, { duration: 350 }); }
      else { pView = 'fm:' + fid + ':' + pid; renderPanel(); $('pBody').scrollTop = 0; } });
  }

  let gmSwitchScene = true;
  const showOnStream = target => op({ op: 'gmShow', target, switchScene: gmSwitchScene }).then(ok => { if (ok) announce('On stream now: ' + (target === 'all' ? 'the whole board' : 'your pick') + '.'); });
  function armed(b, text) { if (b.dataset.armed === '1') return true; b.dataset.armed = '1'; b.textContent = text; return false; }
  function wireGm(container) {
    wireFamGm(container);
    const sw = container.querySelector('#gmSwitch');
    if (sw) sw.onchange = () => { gmSwitchScene = sw.checked; };
    container.querySelectorAll('[data-show]').forEach(b => b.onclick = () => showOnStream(b.dataset.show));
    container.querySelectorAll('[data-editteam]').forEach(f => f.onsubmit = e => { e.preventDefault(); f.querySelector('input').blur();
      op({ op: 'gmEditTeam', teamId: f.dataset.editteam, name: f.elements.name.value, color: f.elements.color.value }); });
    container.querySelectorAll('[data-teamcase]').forEach(s => s.onchange = () => { s.blur(); op({ op: 'gmEditTeam', teamId: s.dataset.teamcase, caseId: s.value }); });
    container.querySelectorAll('[data-unmember]').forEach(b => b.onclick = () => op({ op: 'gmRemoveMember', name: b.dataset.unmember }));
    container.querySelectorAll('[data-addmember]').forEach(f => f.onsubmit = async e => { e.preventDefault();
      const v = f.elements.name.value.trim(); if (!v) return; f.elements.name.blur();
      const ok = await op({ op: 'gmAddMember', teamId: f.dataset.addmember, name: v }); if (ok) f.elements.name.value = ''; });
    container.querySelectorAll('[data-delteam]').forEach(b => b.onclick = () => { if (armed(b, 'Click again to delete the team')) op({ op: 'gmDeleteTeam', teamId: b.dataset.delteam }); });
    container.querySelectorAll('[data-rename]').forEach(f => f.onsubmit = e => { e.preventDefault(); f.querySelector('input').blur(); op({ op: 'gmRenameCase', id: f.dataset.rename, name: f.querySelector('input').value }); });
    container.querySelectorAll('[data-delcase]').forEach(b => b.onclick = () => op({ op: 'gmDeleteCase', id: b.dataset.delcase }));
    container.querySelectorAll('[data-moveplayer]').forEach(s => s.onchange = () => { s.blur();
      op(s.value ? { op: 'gmAddMember', teamId: s.value, name: s.dataset.moveplayer } : { op: 'gmRemoveMember', name: s.dataset.moveplayer }); });
    container.querySelectorAll('[data-removeplayer]').forEach(b => b.onclick = () => { if (armed(b, 'Sure?')) op({ op: 'gmRemovePlayer', uid: b.dataset.removeplayer }); });
    container.querySelectorAll('[data-allow]').forEach(b => b.onclick = () => op({ op: 'gmAllowPlayer', uid: b.dataset.allow }));
    const addTeam = container.querySelector('#gmAddTeam');
    if (addTeam) addTeam.onsubmit = async e => { e.preventDefault(); const v = addTeam.elements.name.value.trim(); if (!v) return; addTeam.elements.name.blur();
      const ok = await op({ op: 'gmAddTeam', name: v, color: addTeam.elements.color.value, caseId: state.cases[0] && state.cases[0].id }); if (ok) addTeam.elements.name.value = ''; };
    const add = container.querySelector('#gmAddCase');
    if (add) add.onsubmit = async e => { e.preventDefault(); const v = $('gmNewCase').value.trim(); if (!v) return; $('gmNewCase').blur(); const ok = await op({ op: 'gmAddCase', name: v }); if (ok) $('gmNewCase').value = ''; };
  }

  // ---------- PANEL (318px list) ----------
  let pView = null; // item id, 'add', 'gm' or null
  let pAddSrc = 'record', pAddCase = null;

  // The scenario picked when you last added a card is picked again next time (per board, remembered
  // in this browser). Falls back to your team's scenario if that one has since been deleted.
  const lastCaseKey = () => 'cbLastCase:' + B.key;
  function lastCase() {
    let id = null;
    try { id = localStorage.getItem(lastCaseKey()); } catch (e) { /* storage blocked - fine */ }
    return id && state.cases.some(c => c.id === id) ? id : myScenario();
  }
  function rememberCase(id) { try { localStorage.setItem(lastCaseKey(), id); } catch (e) { /* storage blocked - fine */ } }
  function wirePanel() {
    $('pSearch').oninput = () => { pView = null; renderPanel(); };
    $('pAdd').onclick = () => { pView = 'add'; renderPanel(); };
    $('pGm').onclick = () => { pView = pView === 'gm' ? null : 'gm'; renderPanel(); };
  }
  function renderPanel() {
    if (mode !== 'panel') return;
    const pBody = $('pBody');
    if (pView === 'add') return renderPanelAdd();
    if (pView === 'gm' && me.isGM) {
      pBody.innerHTML = `<div class="p-detail"><button class="back" id="pBack">← All cards</button><h3>GM tools</h3>${gmHtml()}</div>`;
      $('pBack').onclick = () => { pView = null; renderPanel(); };
      wireGm(pBody);
      return;
    }
    if (pView && pView.startsWith('fm:')) { const [, fid, pid] = pView.split(':'); return renderPanelFam(fid, pid); }
    if (pView && item(pView)) return renderPanelDetail(item(pView));
    const q = $('pSearch').value.trim().toLowerCase();
    let html = noTeamHtml();
    const order = [...state.cases].sort((a, b) => (b.id === myScenario()) - (a.id === myScenario()));
    order.forEach(c => {
      const rows = state.items.filter(i => i.caseId === c.id && (!q || i.name.toLowerCase().includes(q) || String(detailsOf(i) || '').toLowerCase().includes(q)));
      if (!rows.length) return;
      const teams = (state.teams || []).filter(t => t.caseId === c.id).map(t => t.id);
      html += `<div class="p-case"><span class="kicker">${me.team && c.id === myScenario() ? 'Your scenario' : 'Scenario'} · ${teams.map(teamWord).join(' · ') || 'no team'}</span><h2 class="caption">${esc(c.name)}</h2>`;
      rows.forEach(i => {
        const n = allNotesFor(i).length, l = linksFor(i.id).length, also = copiesOf(i).length;
        html += `<button class="p-row" data-id="${i.id}">${thumb(i)}
          <span><div class="name">${esc(i.name)}${i.hidden ? ' ' + hiddenChip : ''}</div>${flagsOf(i).length ? `<div class="flag-row small">${flagChips(i)}</div>` : ''}<div class="sub">${esc(i.type)} · ${n} note${n === 1 ? '' : 's'} · ${l} link${l === 1 ? '' : 's'}${also ? ' · also in another scenario' : ''}${i.src === 'pending' ? ' · new lead' : ''}</div></span>
          <span class="dots">${teamsOn(i.id).map(t => dot(t, tName(t))).join('')}</span></button>`;
      });
      html += '</div>';
    });
    families().forEach(f => {
      const rows = f.people.filter(p => !q || p.name.toLowerCase().includes(q) || p.rank.toLowerCase().includes(q)).sort(rankSort);
      if (!rows.length) return;
      html += `<div class="p-case p-fam" style="--tc:${f.color}"><span class="kicker">Crime family</span><h2 class="caption">${esc(f.name)}</h2>`;
      rows.forEach(p => {
        const boss = f.people.find(x => x.id === p.reportsTo);
        html += `<button class="p-row" data-fam="${f.id}:${p.id}">${famThumb(p)}
          <span><div class="name">${esc(p.name)}${me.isGM && !famRevealed(p) ? ' ' + hiddenChip : ''}</div><div class="flag-row small">${rankChip(p.rank)}</div><div class="sub">${boss ? 'Answers to ' + esc(boss.name) : 'Top of the family'}</div></span></button>`;
      });
      html += '</div>';
    });
    if (!state.items.length && !families().length) html += '<p class="empty" style="margin-top:14px">The board is empty. Add the first card.</p>';
    else if (q && html === noTeamHtml()) html += `<p class="empty">Nothing on the board matches “${esc(q)}”.</p>`;
    pBody.innerHTML = html;
    pBody.querySelectorAll('.p-row').forEach(b => b.onclick = () => { pView = b.dataset.fam ? 'fm:' + b.dataset.fam : b.dataset.id; renderPanel(); pBody.scrollTop = 0; });
  }
  function renderPanelFam(fid, pid) {
    const pBody = $('pBody');
    const f = famById(fid), p = f && f.people.find(x => x.id === pid);
    if (!p) { pView = null; return renderPanel(); }
    pBody.innerHTML = `<div class="p-detail">
      <button class="back" id="pBack">← All cards</button>
      <div style="display:flex;gap:12px;align-items:center">${famThumb(p)}
        <div style="min-width:0"><h3>${esc(p.name)}</h3><span class="kicker">${esc(f.name)} family</span><div class="flag-row small">${rankChip(p.rank)}${me.isGM && !famRevealed(p) ? hiddenChip : ''}</div></div></div>
      ${macPeopleList()}${famPersonHtml(f, p, 'p')}</div>`;
    $('pBack').onclick = () => { pView = null; renderPanel(); };
    wireFamPerson(f, p, 'p', id => { pView = 'fm:' + f.id + ':' + id; renderPanel(); pBody.scrollTop = 0; }, () => { pView = null; renderPanel(); });
  }
  function renderPanelAdd() {
    const pBody = $('pBody');
    if (!myTeam()) { pView = null; pBody.innerHTML = noTeamHtml(); return; }
    pBody.innerHTML = `<form class="p-detail" id="pAddForm">
      <button type="button" class="back" id="pBack">← All cards</button>
      <h3>Add a card</h3>
      <span class="pick-one">Choose one:</span>
      <div class="seg" role="group" aria-label="Where the card comes from - choose one">
        <button type="button" id="pSrcLaw" aria-pressed="${pAddSrc === 'record'}">From M.A.C.</button>
        <button type="button" id="pSrcNew" aria-pressed="${pAddSrc === 'player'}">New clue</button>
      </div>
      ${pAddSrc === 'record'
        ? `<div class="combo" id="pCombo"></div>`
        : `<input class="field" id="pName" placeholder="Name, e.g. Torn betting slip" maxlength="60" required autocomplete="off">
           <select class="field" id="pType" aria-label="Card type">${CARD_TYPES.map(t => `<option${t === 'Evidence' ? ' selected' : ''}>${t}</option>`).join('')}</select>
           <textarea class="field" id="pDetails" placeholder="What is it? Where was it found? Any player can edit this later."></textarea>
           <label class="picfield" for="pImg"><span class="kicker">Picture (optional)</span><input type="file" id="pImg" accept="image/*"></label>`}
      <label class="picfield" for="pCase"><span class="kicker">Scenario</span><select class="field" id="pCase">${scenarioOptions(pAddCase || lastCase())}</select></label>
      <textarea class="field" id="pNote" placeholder="Your team's first note (optional)"></textarea>
      ${me.isGM ? gmHideToggle('pHide') : ''}
      <button class="btn primary" style="justify-self:end">Add to board</button>
    </form>`;
    $('pBack').onclick = () => { pView = null; pAddCase = null; renderPanel(); };
    const pCombo = pAddSrc === 'record' ? makeCombo($('pCombo'), () => $('pCase').value) : null;
    $('pCase').onchange = e => { pAddCase = e.target.value; if (pCombo) pCombo.refresh(); };
    $('pSrcNew').onclick = () => { pAddSrc = 'player'; renderPanelAdd(); };
    $('pSrcLaw').onclick = () => { pAddSrc = 'record'; renderPanelAdd(); };
    // Ready to type the name straight away.
    if (pCombo) pCombo.focus(); else $('pName').focus();
    $('pAddForm').onsubmit = async e => {
      e.preventDefault();
      const caseId = $('pCase').value, note = $('pNote').value.trim();
      let card;
      if (pAddSrc === 'record') {
        const v = pCombo.value();
        if (v === -1) return pCombo.flag();
        card = cardFromCombo(v, caseId, note);
      } else {
        const img = await readPicture($('pImg'));
        card = { src: 'player', name: $('pName').value.trim(), type: $('pType').value, details: $('pDetails').value.trim(), caseId, note };
        if (img) card.img = img;
      }
      if (me.isGM) card.hidden = readHide('pHide');
      if (document.activeElement) document.activeElement.blur();
      const id = await createCard(card);
      if (id) { rememberCase(caseId); pView = id; pAddCase = null; renderPanel(); $('pBody').scrollTop = 0; }
    };
  }
  function renderPanelDetail(i) {
    const pBody = $('pBody');
    pBody.innerHTML = `<div class="p-detail">
      <button class="back" id="pBack">← All cards</button>
      <div style="display:flex;gap:12px;align-items:center">${thumb(i, true)}
        <div style="min-width:0"><h3>${esc(i.name)}</h3><span class="kicker">${esc(i.type)} · ${esc(caseOf(i.caseId).name)}</span></div></div>
      ${gmShowHtml(!!i.hidden, 'pCard', 'this card, its arrows and notes')}
      ${flagsHtml(i, 'p')}
      ${detailsHtml(i, 'p')}
      ${alsoHtml(i)}
      <section><span class="caption">Connections</span>${connectionsHtml(i)}</section>
      <section style="display:grid;gap:8px"><span class="caption">Team notes</span>${notesHtml(i)}</section>
      ${addNoteForm('p')}
      ${cardToolsHtml(i, 'p')}
      <p class="sub" style="color:var(--muted);font-size:12px;margin:0">Arrows are drawn on the full board (pop the panel out).</p>
    </div>`;
    $('pBack').onclick = () => { pView = null; renderPanel(); };
    pBody.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { pView = b.dataset.go; renderPanel(); pBody.scrollTop = 0; });
    wireNoteForm('p', i.id, pBody);
    wireDetails(i, 'p');
    wireFlags(i, 'p');
    wireShow('pCard', () => ({ op: 'gmShowThing', kind: 'card', id: i.id, on: !!i.hidden }));
    wireCardTools(i, 'p', () => { pView = null; renderPanel(); });
  }

  // ---------- BOARD (popped out) ----------
  let cy = null, selected = null; // { kind: 'item' | 'link' | 'gm', id }
  const shown = {};
  let dragging = false;

  function elements() {
    const els = [];
    // Each scenario is framed in the colour of the team investigating it (a second team adds an
    // outer frame in its colour), and its title says who's on it.
    state.cases.forEach(c => {
      const teams = (state.teams || []).filter(t => t.caseId === c.id);
      const c1 = teams[0] ? teams[0].color : retint('#66fbfd'), c2 = teams[1] ? teams[1].color : c1;
      const who = teams.map(t => t.name.toUpperCase()).join('  ·  ');
      els.push({ group: 'nodes', data: { id: c.id, label: c.name.toUpperCase(), isCase: 1,
        tc: c1, tc2: c2, ow: teams.length > 1 ? 3 : 0, bw: teams.length ? 3 : 1 } });
      // Who's investigating goes on its own small line just inside the top of the box (a canvas
      // label is one size, so it's a separate little marker that follows the box around).
      if (who) els.push({ group: 'nodes', data: { id: 'tag:' + c.id, label: who, isTag: 1, of: c.id, tc: c1 } });
    });
    state.items.forEach(i => els.push({ group: 'nodes',
      data: { id: i.id, label: i.name, parent: i.caseId, color: TYPES[typeOf(i.type)].color, frame: holoFrame(TYPES[typeOf(i.type)].color), img: imgFor(i), tall: isTall(i.type) ? 1 : 0, lead: i.src === 'pending' ? 1 : 0,
        // Always set, even when empty: cy.json() merges data into existing nodes, so a key left out
        // would keep its old value and a cleared stamp would stay on the card until a refresh.
        hiddenCard: i.hidden ? 1 : 0,
        ...(isTall(i.type) && flagsOf(i).length ? { flagged: 1, flagImg: flagOverlay(flagsOf(i).map(f => f.id), isTall(i.type)),
          dead: i.flags.includes('dead') ? 1 : 0, apb: i.flags.includes('apb') ? 1 : 0 } : { flagged: 0, flagImg: '', dead: 0, apb: 0 }) },
      position: { x: i.x, y: i.y } }));
    state.links.forEach(l => { if (item(l.from) && item(l.to)) els.push({ group: 'edges',
      data: { id: l.id, source: l.from, target: l.to, label: l.label || '', color: tBeam(l.team), team: l.team, hiddenLink: l.hidden ? 1 : 0 } }); });
    const done = new Set();
    state.items.forEach(i => copiesOf(i).forEach(c => {
      const key = [i.id, c.id].sort().join('|');
      if (done.has(key)) return; done.add(key);
      els.push({ group: 'edges', data: { id: 'same:' + key, source: i.id, target: c.id, label: 'SAME', same: 1, color: '#050608' } });
    }));
    return els.concat(familyElements());
  }

  // Crime families sit below the scenarios, one after another, each as rings: the Boss in the
  // middle, the inner circle (Underboss, Consigliere, Capos) on the first ring and the street crew
  // (Soldiers, Associates) on the outer ring, near whoever they answer to.
  function familyElements() {
    const els = [];
    const fams = families().filter(f => f.people.length);
    if (!fams.length) return els;
    const xs = state.items.map(i => i.x), ys = state.items.map(i => i.y);
    let left = xs.length ? Math.min(...xs) - 100 : 0;
    const top = (ys.length ? Math.max(...ys) : 0) + 480;
    const SX = 1.25;
    fams.forEach(f => {
      const ring = [[], [], []];
      f.people.forEach(p => ring[RING[p.rank] === undefined ? 2 : RING[p.rank]].push(p));
      const n1 = ring[1].length, n2 = ring[2].length;
      const R1 = Math.max(190, n1 * 150 / (2 * Math.PI) / SX);
      const R2 = Math.max(R1 + 190, n2 * 140 / (2 * Math.PI) / SX);
      const cx = left + R2 * SX + 80, cy = top + R2 + 40;
      const pos = {}, ang = {};
      ring[0].sort(rankSort).forEach((p, k) => { pos[p.id] = { x: cx + (k - (ring[0].length - 1) / 2) * 130, y: cy }; });
      ring[1].sort(rankSort).forEach((p, k) => {
        const a = -Math.PI / 2 + (k + 0.5) * 2 * Math.PI / n1;
        ang[p.id] = a; pos[p.id] = { x: cx + R1 * SX * Math.cos(a), y: cy + R1 * Math.sin(a) };
      });
      // Street crew: aim for the angle of the inner-circle boss above them, then share the ring out evenly.
      const byId = new Map(f.people.map(p => [p.id, p]));
      const aim = p => { let up = p.reportsTo, g = 0; while (up && g++ < 50) { if (ang[up] !== undefined) return ang[up]; const x = byId.get(up); up = x ? x.reportsTo : null; } return Math.PI / 2; };
      const outer = ring[2].map(p => ({ p, t: aim(p) })).sort((a, b) => a.t - b.t || rankSort(a.p, b.p));
      const step = n2 ? 2 * Math.PI / n2 : 0;
      const start = n2 ? outer.reduce((sum, o, k) => sum + (o.t - k * step), 0) / n2 : 0;
      outer.forEach((o, k) => { const a = start + k * step; pos[o.p.id] = { x: cx + R2 * SX * Math.cos(a), y: cy + R2 * Math.sin(a) }; });

      const fid = 'fam:' + f.id;
      els.push({ group: 'nodes', data: { id: fid, label: f.name.toUpperCase() + ' FAMILY', isFam: 1, famPart: 1, tc: f.color } });
      els.push({ group: 'nodes', data: { id: 'ring2:' + f.id, parent: fid, ring: 1, outer: 1, label: n2 ? 'THE STREET' : '', w: R2 * SX * 2 + 150, h: R2 * 2 + 150, tc: f.color, famPart: 1 }, position: { x: cx, y: cy } });
      els.push({ group: 'nodes', data: { id: 'ring1:' + f.id, parent: fid, ring: 1, label: 'INNER CIRCLE', w: R1 * SX * 2 + 130, h: R1 * 2 + 130, tc: f.color, famPart: 1 }, position: { x: cx, y: cy } });
      f.people.forEach(p => els.push({ group: 'nodes', position: pos[p.id],
        data: { id: 'fm:' + f.id + ':' + p.id, fid: f.id, pid: p.id, parent: fid, famPart: 1, famPerson: 1, label: p.name + '\n' + p.rank.toUpperCase(),
          color: f.color, frame: holoFrame(f.color), img: famImg(p), tall: 1, lead: 0, hiddenCard: famRevealed(p) ? 0 : 1,
          flagged: 0, flagImg: '', dead: 0, apb: 0 } }));
      f.people.forEach(p => { if (p.reportsTo && byId.has(p.reportsTo)) els.push({ group: 'edges',
        data: { id: 'fe:' + f.id + ':' + p.id, source: 'fm:' + f.id + ':' + p.reportsTo, target: 'fm:' + f.id + ':' + p.id, famLink: 1, color: f.color, label: '',
          hiddenLink: famRevealed(p) && famRevealed(byId.get(p.reportsTo)) ? 0 : 1 } }); });
      left += R2 * SX * 2 + 320;
    });
    return els;
  }

  function retintStyles(list) {
    if (B.key !== 'market') return list;
    return list.map(r => ({ selector: r.selector, style: Object.fromEntries(Object.entries(r.style).map(([k, v]) => [k, retint(v)])) }));
  }

  function initCy() {
    if (cy) return;
    const cyEl = $('cy');
    cyEl.style.backgroundImage = (OBS && OBS.clear) ? 'none' : retint('radial-gradient(ellipse 70% 45% at 50% 100%, rgba(40, 200, 255, .22), transparent 70%), linear-gradient(180deg, rgba(1, 6, 20, .72), rgba(1, 8, 26, .9)), url("cb-bg.webp")');
    if (OBS && OBS.clear) cyEl.style.backgroundColor = 'transparent';
    cyEl.style.backgroundSize = 'cover, cover';
    cyEl.style.backgroundPosition = 'center, center';
    cyEl.style.backgroundRepeat = 'no-repeat, no-repeat';
    const ink = '#050608', yellow = '#ffcc00', captionInk = '#ffe14a', blue = '#0b2a86', readout = '#ffcc00';  /* (2026-12-28) panel yellow instead of cyan */
    cy = cytoscape({
      container: cyEl,
      elements: elements(),
      layout: { name: 'preset' },
      minZoom: 0.2, maxZoom: 2.5,
      autoungrabify: !!OBS, userPanningEnabled: !OBS || !!OBS.interactive, userZoomingEnabled: !OBS || !!OBS.interactive, boxSelectionEnabled: false, autounselectify: !!OBS,
      style: retintStyles([
        // Everything on the board is projected light: see-through hologram pictures in thin glowing
        // frames, glowing labels with no solid boxes, glowing team-coloured beams between cards.
        { selector: 'node', style: {
          'background-color': '#0d1118', 'background-opacity': 0.6, 'shape': 'rectangle', 'width': 96, 'height': 96,
          'background-image': 'data(img)', 'background-fit': 'cover', 'background-clip': 'node', 'background-image-crossorigin': 'null',
          // The original artwork, just slightly see-through so the city glows through it.
          'background-image-opacity': 0.8,
          'border-width': 2, 'border-color': 'data(frame)', 'border-opacity': 0.95,
          'outline-width': 0, 'outline-color': readout, 'outline-opacity': 0.45, 'outline-offset': 4,
          'underlay-color': '#000', 'underlay-opacity': 0, 'underlay-padding': 6, 'underlay-shape': 'rectangle',  /* (2026-12-28) no shadow behind cards */
          'label': 'data(label)', 'color': '#e8eef6', 'font-family': 'Orbitron, sans-serif', 'text-transform': 'uppercase',
          'font-size': 12, 'font-weight': 700, 'text-valign': 'bottom', 'text-margin-y': 10,
          'text-wrap': 'wrap', 'text-max-width': 150,
          'text-background-color': '#0d1118', 'text-background-opacity': 0.85, 'text-background-padding': 3, 'text-background-shape': 'rectangle',
          'text-border-width': 1, 'text-border-color': '#2d3a4f', 'text-border-opacity': 1,
          'transition-property': 'opacity, underlay-opacity', 'transition-duration': '200ms' } },
        { selector: 'node[?tall]', style: { 'width': 62, 'height': 119, 'background-position-y': '0%' } },
        // Flagged people: the stamp is a second picture laid over the artwork.
        { selector: 'node[?flagged]', style: {
          'background-image': e => [e.data('img'), e.data('flagImg')], 'background-fit': 'cover none', 'background-clip': 'node node',
          'background-width': 'auto 100%', 'background-height': 'auto 100%', 'background-position-x': '50% 50%', 'background-position-y': '50% 50%',
          'background-image-opacity': '0.8 1', 'background-image-crossorigin': 'null null', 'background-image-containment': 'inside inside' } },
        { selector: 'node[?flagged][?tall]', style: { 'background-position-y': '0% 50%' } },
        { selector: 'node[?dead]', style: { 'background-image-opacity': '0.5 1' } },
        { selector: 'node[?apb]', style: { 'underlay-color': '#ff2a2a', 'underlay-opacity': 0.4 } },
        // Hidden from players (only the GM ever receives these): faded with a dashed frame.
        { selector: 'node[?hiddenCard]', style: { 'opacity': 0.5, 'border-style': 'dashed', 'outline-opacity': 0.15 } },
        { selector: 'edge[?hiddenLink]', style: { 'line-style': 'dashed', 'opacity': 0.5 } },
        // Crime families: a frame in the family colour, and the darker rings behind the people.
        { selector: 'node[?isFam]', style: {
          'shape': 'round-rectangle', 'background-color': '#120a02', 'background-opacity': 0.3, 'background-image': 'none',
          'border-width': 3, 'border-color': 'data(tc)', 'border-opacity': 0.9, 'outline-width': 0, 'underlay-color': 'data(tc)', 'underlay-opacity': 0.08, 'underlay-padding': 10,
          'label': 'data(label)', 'text-valign': 'top', 'text-halign': 'center', 'text-margin-y': -10, 'color': '#ffe6b8',
          'font-family': '"Black Ops One", Impact, sans-serif', 'font-size': 26, 'font-weight': 400, 'text-transform': 'none',
          'text-background-color': '#140c03', 'text-background-opacity': 0.9, 'text-background-padding': 10, 'text-background-shape': 'round-rectangle',
          'text-border-width': 2, 'text-border-color': 'data(tc)', 'text-border-opacity': 1, 'text-wrap': 'none', 'padding': 50 } },
        { selector: 'node[?ring]', style: {
          'shape': 'ellipse', 'width': 'data(w)', 'height': 'data(h)', 'background-color': '#01030a', 'background-opacity': 0.55, 'background-image': 'none',
          'border-width': 2, 'border-style': 'dashed', 'border-color': 'data(tc)', 'border-opacity': 0.55, 'outline-width': 0, 'underlay-opacity': 0,
          'label': 'data(label)', 'text-valign': 'top', 'text-margin-y': 30, 'color': '#ffd21f', 'font-family': 'Share Tech Mono, monospace',
          'font-size': 14, 'font-weight': 400, 'text-background-opacity': 0, 'events': 'no', 'z-compound-depth': 'bottom' } },
        { selector: 'node[?ring][?outer]', style: { 'background-opacity': 0.72 } },
        { selector: 'node[?famPerson]', style: { 'text-wrap': 'wrap', 'line-height': 1.05 } },
        { selector: 'node[?lead]', style: { 'border-style': 'dashed', 'border-color': yellow, 'outline-color': yellow, 'underlay-color': yellow, 'underlay-opacity': 0.12 } },
        { selector: 'node[?isCase]', style: {
          'background-color': '#000000', 'background-opacity': OBS ? 0.3 : 0.5, 'background-image': 'none',  /* (2026-12-28) neutral near-black, no blue; panel colours: dark fill, yellow edge. (2026-12-29) OBS views: 70% see-through black (per Matt), so the scene behind doesn't tint it teal */
          'shape': 'rectangle', 'border-width': 2, 'border-style': 'solid', 'border-color': '#ffcc00', 'border-opacity': 1,
          'outline-width': 0, 'outline-color': 'data(tc2)', 'outline-opacity': 0.85, 'outline-offset': 5,
          'underlay-color': '#000', 'underlay-opacity': 0, 'underlay-padding': 12,
          'label': 'data(label)', 'text-valign': 'top', 'text-halign': 'center', 'text-margin-y': -2.2,  /* (2027-01-01) the name is a tab sitting on the box's top edge, per Matt */
          'color': '#ffcc00', 'font-family': 'Orbitron, sans-serif', 'font-size': 22, 'font-weight': 800, 'text-transform': 'none',
          'line-height': 1, 'text-justification': 'center',
          'text-background-color': '#0d1118', 'text-background-opacity': 0.92, 'text-background-padding': 2.2, 'text-background-shape': 'rectangle',
          'text-border-width': 2, 'text-border-color': '#ffcc00', 'text-border-opacity': 1,
          'text-wrap': 'wrap', 'text-max-width': 2000, 'padding': 44 } },
        { selector: 'node[?isTag]', style: {
          'width': 1, 'height': 1, 'background-opacity': 0, 'background-image': 'none', 'border-width': 0, 'outline-width': 0, 'underlay-opacity': 0,
          'events': 'no', 'label': 'data(label)', 'text-valign': 'center', 'text-halign': 'center', 'text-margin-y': 0,
          'font-family': 'Orbitron, sans-serif', 'font-size': 13, 'font-weight': 700, 'color': '#111', 'text-transform': 'uppercase',
          'text-wrap': 'none', 'text-background-color': '#ffcc00', 'text-background-opacity': 1, 'text-background-padding': 4, 'text-background-shape': 'rectangle',
          'text-border-width': 0, 'text-border-color': 'data(tc)', 'text-border-opacity': 0 } },
        { selector: 'edge', style: {
          'width': 2, 'line-color': 'data(color)', 'line-opacity': 0.95, 'target-arrow-color': 'data(color)', 'target-arrow-shape': 'triangle',
          'arrow-scale': 1.2, 'curve-style': 'bezier', 'control-point-step-size': 50,
          'underlay-color': 'data(color)', 'underlay-opacity': 0, 'underlay-padding': 4,
          'label': 'data(label)', 'font-size': 11, 'color': '#e8eef6', 'font-family': 'Orbitron, sans-serif', 'text-transform': 'uppercase',
          'text-rotation': 'autorotate', 'text-background-color': '#0d1118', 'text-background-opacity': 0.9, 'text-background-padding': 3, 'text-background-shape': 'rectangle',
          'text-border-width': 1, 'text-border-color': 'data(color)', 'text-border-opacity': 0.9, 'line-cap': 'round',
          'transition-property': 'opacity', 'transition-duration': '200ms' } },
        { selector: 'edge[?same]', style: { 'line-color': readout, 'line-opacity': 0.5, 'line-style': 'dashed', 'line-dash-pattern': [8, 8], 'width': 1.5,
          'underlay-opacity': 0, 'target-arrow-shape': 'none', 'color': '#e8eef6', 'text-background-opacity': 0.3, 'text-border-color': readout, 'font-size': 11 } },
        { selector: '.hiddenTeam', style: { 'display': 'none' } },
        // Family lines: plain lines in the family colour (after the main edge style so it wins).
        { selector: 'edge[?famLink]', style: { 'width': 2.5, 'line-color': 'data(color)', 'target-arrow-shape': 'none', 'source-arrow-shape': 'none', 'curve-style': 'straight', 'underlay-opacity': 0, 'label': '', 'line-opacity': 0.85 } },
        { selector: 'edge[?famLink][?hiddenLink]', style: { 'line-style': 'dashed', 'opacity': 0.4 } },
        { selector: '.faded', style: { 'opacity': 0.08 } },
        { selector: 'node.sel', style: { 'border-color': '#ffcc00', 'border-width': 3, 'outline-width': 0, 'underlay-opacity': 0 } },  /* (2026-12-28) one yellow border when picked */
        { selector: 'edge.sel', style: { 'width': 4, 'underlay-opacity': 0.6 } },
        { selector: 'node.source', style: { 'border-color': '#e9ffff', 'border-width': 5, 'border-style': 'double', 'underlay-opacity': 0.45 } }
      ])
    });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (cy) cy.style().update(); });
    // Canvas text is drawn once; redraw when late fonts arrive (some browsers resolve fonts.ready early).
    // Cytoscape caches each label's picture, so nudge every label (an invisible style change) to redraw it.
    // (Only a font-size change clears that cache, so each label gets a tiny one, then it's put back.)
    const redrawText = () => {
      if (!cy) return;
      cy.batch(() => cy.elements().forEach(e => e.style('font-size', parseFloat(e.style('font-size')) + 0.01)));
      setTimeout(() => { if (cy) cy.batch(() => cy.elements().removeStyle('font-size')); }, 60);
    };
    [800, 2500].forEach(t => setTimeout(redrawText, t));
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', redrawText);

    cy.on('tap', 'node', e => {
      const n = e.target;
      if (n.data('isCase') || n.data('isFam') || n.data('ring')) return;
      if (n.data('famPerson')) { if (arrowMode) return; return select({ kind: 'fam', id: n.id(), fid: n.data('fid'), pid: n.data('pid') }); }
      if (arrowMode) return pickForArrow(n.id());
      select({ kind: 'item', id: n.id() });
    });
    // OBS views: clicking a line does nothing (it used to fly to the other copy of a card, which
    // made the stream jump if you clicked a line while holding to zoom) - 2026-12-21
    cy.on('tap', 'edge', e => { if (OBS || arrowMode) return; if (e.target.data('same')) return flyTo(e.target.target().id()); select({ kind: 'link', id: e.target.id() }); });
    cy.on('tap', e => { if (e.target === cy) { if (arrowMode) return; select(null); } });
    cy.on('grab', 'node', () => { dragging = true; });
    cy.on('free', 'node', () => { dragging = false; });
    cy.on('dragfree', 'node', e => {
      const moved = e.target.isParent() ? e.target.children() : e.target;
      const moves = [];
      moved.forEach(n => { const i = item(n.id()); if (i) { const p = n.position(); i.x = Math.round(p.x); i.y = Math.round(p.y); moves.push({ id: i.id, x: i.x, y: i.y }); } });
      if (moves.length) queueMoves(moves);
    });
    cy.nodes('[?isTag]').ungrabify();
    if (OBS) cy.elements().panify();   // (2027-01-01) on stream, dragging anywhere moves the view, also on a scenario box, card or arrow
    cy.nodes('[?famPart]').ungrabify();
    cy.on('position', 'node', e => { if (!e.target.data('isTag')) placeTagsSoon(); });
    placeTags();
    applyTeamFilter();
  }

  // Keep each scenario's team line just inside the top edge of its box.
  function placeTags() {
    if (!cy) return;
    cy.batch(() => cy.nodes('[?isTag]').forEach(t => {
      const c = cy.getElementById(t.data('of'));
      if (!c.length) return;
      const bb = c.boundingBox({ includeLabels: false, includeOverlays: false, includeUnderlays: false, includeOutlines: false });
      t.position({ x: (bb.x1 + bb.x2) / 2, y: bb.y1 + 15 });   // (2027-01-01) closer to the tab
      t.toggleClass('faded', c.hasClass('faded'));
    }));
  }
  let tagFrame = 0;
  function placeTagsSoon() { if (!tagFrame) tagFrame = requestAnimationFrame(() => { tagFrame = 0; placeTags(); }); }

  function updateFoot() {
    if (!$('fCards')) return;
    $('fCards').textContent = state.items.length;
    $('fArrows').textContent = state.links.length;
    $('fCases').textContent = state.cases.length;
    const d = new Date();
    $('fClock').textContent = '2099-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' + d.toTimeString().slice(0, 5);
  }

  function renderTeamToggles() {
    const box = $('teamToggles');
    const teams = (state.teams || []).map(t => t.id).concat(['GM']);
    const key = teams.join() + '|' + (state.teams || []).map(t => t.name + t.color).join();
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.innerHTML = teams.map(t => { if (!(t in shown)) shown[t] = true;
      return `<label class="toggle"><input type="checkbox" data-team="${t}"${shown[t] ? ' checked' : ''}>${dot(t)}${esc(tName(t))}</label>`; }).join('');
    box.querySelectorAll('input').forEach(c => c.onchange = () => { shown[c.dataset.team] = c.checked; if (cy) { applyTeamFilter(); applyFocus(); } });
  }

  function refreshCy() {
    if (!cy) return;
    updateFoot();
    renderTeamToggles();
    if (dragging) return; // never yank a card out from under someone's mouse
    cy.json({ elements: elements() });
    cy.nodes('[?isTag]').ungrabify();
    if (OBS) cy.elements().panify();   // (2027-01-01) on stream, dragging anywhere moves the view, also on a scenario box, card or arrow
    cy.nodes('[?famPart]').ungrabify();
    cy.elements().removeClass('faded sel source');
    if (arrowMode && arrowFrom) cy.getElementById(arrowFrom).addClass('source');
    applyTeamFilter();
    applyFocus();
    placeTags();

  }

  function applyTeamFilter() {
    cy.edges().forEach(e => e.toggleClass('hiddenTeam', !e.data('same') && shown[e.data('team')] === false));
  }
  function applyFocus() {
    if (!cy) return;
    cy.elements().removeClass('faded sel');
    if (!selected || selected.kind === 'gm') return;
    const el = cy.getElementById(selected.id);
    if (!el.length) return;
    el.addClass('sel');
    const keep = selected.kind === 'fam'
      ? el.closedNeighborhood().union(el.parent()).union(cy.nodes('[?ring]'))
      : selected.kind === 'item'
      ? el.closedNeighborhood().filter(x => !x.hasClass('hiddenTeam')).union(el.closedNeighborhood().nodes().parents())
      : el.union(el.connectedNodes()).union(el.connectedNodes().parents());
    cy.elements().not(keep).addClass('faded');
    placeTags();
  }
  function select(sel) { selected = sel; editing = null; applyFocus(); renderDrawer(); }

  function renderDrawer() {
    if (mode !== 'board') return;
    const drawer = $('drawer');
    if (!selected) { drawer.hidden = true; return; }
    drawer.hidden = false;
    if (selected.kind === 'gm') {
      drawer.innerHTML = `<header><button class="x" id="dClose" aria-label="Close">×</button><span class="kicker">Only you can see this</span><h2>GM tools</h2></header>
        <div class="scroll">${gmHtml()}</div>`;
      wireGm(drawer);
    } else if (selected.kind === 'fam') {
      const f = famById(selected.fid), p = f && f.people.find(x => x.id === selected.pid);
      if (!p) { drawer.hidden = true; selected = null; return; }
      drawer.innerHTML = `<header>
          <button class="x" id="dClose" aria-label="Close">×</button>
          <span class="kicker">${esc(f.name)} family · ${esc(p.rank)}</span>
          <h2>${esc(p.name)}</h2>
          ${me.isGM && !famRevealed(p) ? hiddenChip : ''}
        </header>
        <div class="scroll">${macPeopleList()}${famPersonHtml(f, p, 'd')}</div>`;
      wireFamPerson(f, p, 'd', pid => { const n = cy.getElementById('fm:' + f.id + ':' + pid); select({ kind: 'fam', id: n.id(), fid: f.id, pid });
        if (n.length) cy.animate({ center: { eles: n } }, { duration: 350 }); }, () => select(null));
    } else if (selected.kind === 'item') {
      const i = item(selected.id);
      if (!i) { drawer.hidden = true; selected = null; return; }
      drawer.innerHTML = `<header>
          <button class="x" id="dClose" aria-label="Close">×</button>
          <span class="kicker">${esc(i.type)} · pinned by <span style="color:${tText(i.team)}">${esc(i.by || tName(i.team))}</span></span>
          <h2>${esc(i.name)}</h2>
          <span class="kicker">${esc(caseOf(i.caseId).name)}</span>
        </header>
        <div class="scroll">
          ${gmShowHtml(!!i.hidden, 'dCard', 'this card, its arrows and notes')}
          ${flagsHtml(i, 'd')}
          ${detailsHtml(i, 'd')}
          ${alsoHtml(i)}
          <section><span class="caption">Connections</span>${connectionsHtml(i)}
            ${myTeam() ? '<button class="btn small" id="dArrow" style="justify-self:start;margin-top:4px">Draw arrow from here</button>' : ''}</section>
          <section style="gap:8px"><span class="caption">Team notes</span>${notesHtml(i)}</section>
          ${addNoteForm('d')}
          ${noTeamHtml()}
          ${cardToolsHtml(i, 'd')}
        </div>`;
      drawer.querySelectorAll('[data-go]').forEach(b => b.onclick = () => flyTo(b.dataset.go));
      if ($('dArrow')) $('dArrow').onclick = () => { startArrow(); pickForArrow(i.id); };
      wireNoteForm('d', i.id, drawer);
      wireDetails(i, 'd');
      wireFlags(i, 'd');
      wireShow('dCard', () => ({ op: 'gmShowThing', kind: 'card', id: i.id, on: !!i.hidden }));
      wireCardTools(i, 'd', () => select(null));
    } else {
      const l = state.links.find(x => x.id === selected.id);
      if (!l || !item(l.from) || !item(l.to)) { drawer.hidden = true; selected = null; return; }
      drawer.innerHTML = `<header>
          <button class="x" id="dClose" aria-label="Close">×</button>
          <span class="kicker">Arrow · ${teamWord(l.team)} · ${esc(l.by)}</span>
          <h2>${esc(item(l.from).name)} → ${esc(item(l.to).name)}</h2>
        </header>
        <div class="scroll">
          <section><span class="kicker">Label</span><p style="margin:0">${esc(l.label || 'No label')}</p></section>
          <section><span class="kicker">Ends</span>
            <div class="conn"><span class="arrow">from</span><button class="go" data-go="${l.from}">${esc(item(l.from).name)}</button></div>
            <div class="conn"><span class="arrow">to</span><button class="go" data-go="${l.to}">${esc(item(l.to).name)}</button></div></section>
          ${gmShowHtml(!!l.hidden, 'dLink', 'this arrow')}
          ${canChange(l) ? '<button class="btn danger" id="dDel" style="justify-self:start">Remove this arrow</button>'
                 : `<p class="empty" style="margin:0">Only ${esc(tName(l.team))} or the GM can remove this arrow.</p>`}
        </div>`;
      drawer.querySelectorAll('[data-go]').forEach(b => b.onclick = () => flyTo(b.dataset.go));
      if ($('dDel')) $('dDel').onclick = async () => { const ok = await op({ op: 'deleteLink', id: l.id }); if (ok) select(null); };
      wireShow('dLink', () => ({ op: 'gmShowThing', kind: 'link', id: l.id, on: !!l.hidden }));
    }
    $('dClose').onclick = () => select(null);
  }

  function flyTo(id) {
    const n = cy.getElementById(id);
    if (!n.length) return;
    select({ kind: 'item', id });
    cy.animate({ center: { eles: n }, zoom: Math.max(cy.zoom(), 1) }, { duration: 350 });
  }
  // After adding a card: select it and, only if it's off screen, slide the view to it. The zoom stays
  // exactly as the player left it.
  function showNewCard(id) {
    const n = cy && cy.getElementById(id);
    if (!n || !n.length) return;
    select({ kind: 'item', id });
    const bb = n.renderedBoundingBox(), w = cy.width(), h = cy.height();
    const inView = bb.x1 >= 0 && bb.y1 >= 0 && bb.x2 <= w && bb.y2 <= h;
    if (!inView) cy.animate({ center: { eles: n } }, { duration: 350 });
  }
  function goMine() {
    if (!cy) return;
    const area = cy.getElementById(myScenario());
    if (area.length && area.children().length) cy.animate({ fit: { eles: area.children(), padding: 12 } }, { duration: 350 });  /* (2026-12-28) same size as Fit board */
    else cy.animate({ fit: { padding: 40 } }, { duration: 300 });
  }

  // ---- drawing arrows ----
  let arrowMode = false, arrowFrom = null, arrowTo = null;
  function setStatus(text) {
    const status = $('status');
    status.hidden = !text;
    if (text) { status.innerHTML = `<span>${text}</span><button class="btn small" id="sCancel">Cancel</button>`; $('sCancel').onclick = endArrow; }
  }
  function startArrow() {
    if (!myTeam()) { announce('You need a team before you can draw arrows. Ask the GM.'); return; }
    arrowMode = true; arrowFrom = arrowTo = null;
    $('arrowBtn').classList.add('on'); $('arrowForm').hidden = true; $('pinForm').hidden = true;
    setStatus('Click the card the arrow starts from');
  }
  function endArrow() {
    if (!built) return;
    arrowMode = false; arrowFrom = arrowTo = null;
    $('arrowBtn').classList.remove('on'); $('arrowForm').hidden = true; setStatus('');
    if (cy) cy.nodes().removeClass('source');
  }
  function pickForArrow(id) {
    if (!arrowMode) return;
    if (!arrowFrom) { arrowFrom = id; cy.getElementById(id).addClass('source'); setStatus(`From <b>${esc(item(id).name)}</b>. Now click where it points`); return; }
    if (id === arrowFrom) return;
    arrowTo = id;
    setStatus('');
    $('arrowFormTitle').textContent = `${item(arrowFrom).name} → ${item(arrowTo).name}`;
    $('arrowForm').hidden = false;
    $('arrowLabel').value = '';
    $('arrowHideWrap').innerHTML = me.isGM ? gmHideToggle('arrowHide') : '';
    $('arrowLabel').focus();
  }

  function wireBoard() {
    $('legend').innerHTML = Object.entries(TYPES).map(([k, v]) => `<span><i style="background:${v.color}"></i>${k}</span>`).join('');
    const bSearch = $('bSearch');
    // (2026-12-28) OBS doesn't show the browser's own suggestion list, so the board draws its own after 3 letters
    const bSug = $('bSug');
    bSearch.oninput = () => {
      const q = bSearch.value.trim().toLowerCase();
      if (q.length < 3) { bSug.hidden = true; bSug.innerHTML = ''; return; }
      const names = [...new Set(state.items.map(i => i.name))];
      const hits = names.filter(n => n.toLowerCase().startsWith(q)).concat(names.filter(n => !n.toLowerCase().startsWith(q) && n.toLowerCase().includes(q))).slice(0, 8);
      bSug.innerHTML = hits.map(n => `<button type="button" data-bsug="${esc(n)}">${esc(n)}</button>`).join('');
      bSug.hidden = !hits.length;
    };
    bSug.onclick = e => { const b = e.target.closest('[data-bsug]'); if (!b) return; bSearch.value = b.dataset.bsug; bSug.hidden = true;
      const hit = state.items.find(i => i.name === b.dataset.bsug); if (hit) flyTo(hit.id); };
    bSearch.addEventListener('blur', () => setTimeout(() => { bSug.hidden = true; }, 200));
    bSearch.onchange = bSearch.onkeydown = e => {
      if (e.type === 'keydown' && e.key !== 'Enter') return;
      const q = bSearch.value.trim().toLowerCase();
      if (!q) return;
      const hit = state.items.find(i => i.name.toLowerCase() === q) || state.items.find(i => i.name.toLowerCase().includes(q));
      if (hit) flyTo(hit.id); else announce('No card called “' + bSearch.value.trim() + '” on the board.');
    };
    // (2026-12-28) Fit board is a drop-down: pick a team and it zooms as big as it can on that team's scenario
    $('editBtn').onclick = () => { let sc = null; try { sc = myScenario(); } catch (e) {} const who = sc ? locks[sc] : null; op({ op: who && who === me.name ? 'editRelease' : 'editClaim' }); };
    $('fitBtn').onclick = e => {
      e.stopPropagation();
      let m = document.getElementById('fitMenu');
      if (m) { m.remove(); return; }
      m = document.createElement('div'); m.id = 'fitMenu'; m.className = 'fit-menu';
      const teams = (state.teams || []).filter(t => t.caseId && cy && cy.getElementById(t.caseId).length);
      m.innerHTML = teams.map(t => `<button type="button" data-fitcase="${esc(t.caseId)}"><i style="background:${esc(t.color || '#888')}"></i>${esc(t.name)}</button>`).join('') +
        '<button type="button" data-fitcase="">Whole board</button>';
      const r = $('fitBtn').getBoundingClientRect(), rr = root.getBoundingClientRect();
      m.style.left = Math.round(r.left - rr.left) + 'px'; m.style.top = Math.round(r.bottom - rr.top + 4) + 'px';
      root.appendChild(m);
      m.onclick = ev => { const b = ev.target.closest('[data-fitcase]'); if (!b) return; m.remove();
        const a = b.dataset.fitcase ? cy.getElementById(b.dataset.fitcase) : null;
        if (a && a.length) cy.animate({ fit: { eles: a.children().length ? a.children() : a, padding: 12 } }, { duration: 350 });  /* fit the cards themselves, edge to edge */ else cy.animate({ fit: { padding: 40 } }, { duration: 300 }); };
      setTimeout(() => document.addEventListener('click', function off(ev2) { if (!m.contains(ev2.target)) m.remove(); document.removeEventListener('click', off); }), 0);
    };
    // (2026-12-28) Key: the arrow toggles and frame colours fold away to free up the board
    $('keyBtn').onclick = () => { const o = $('keyBtn').parentNode, open = o.classList.toggle('open'); $('keyBtn').innerHTML = 'Key ' + (open ? '&#9652;' : '&#9662;'); };
    // (2026-12-28) Tidy board: lays each scenario's cards out (linked cards close, no overlaps) in a
    // rectangle the same shape as the board window, saves it like a drag, then fits. Undo puts them back.
    let tidyUndo = null;
    const saveMoves = moves => { moves.forEach(m => { const i = item(m.id); if (i) { i.x = m.x; i.y = m.y; } }); if (moves.length) queueMoves(moves); };
    $('tidyBtn').onclick = () => {
      if (!cy) return;
      // (2026-12-28) only your own scenario's box (e.g. The Multiverse Predicament), not the whole board
      // every scenario box gets tidied on its own; cards outside a scenario box are left alone
      let area = cy.collection();
      (state.cases || []).forEach(c => { const a = cy.getElementById(c.id); if (a.length && a.children().length) area = area.union(a); });
      if (!area.length) { try { announce('No scenario boxes on the board to tidy.'); } catch (e2) {} return; }
      const cards = area.children().filter(n => !n.isParent() && !n.data('isTag') && !n.data('famPart') && item(n.id()));
      if (!cards.length) return;
      tidyUndo = cards.map(n => ({ id: n.id(), x: Math.round(n.position('x')), y: Math.round(n.position('y')) }));
      const groups = new Map();
      cards.forEach(n => { const k = n.parent().length ? n.parent().id() : '_'; if (!groups.has(k)) groups.set(k, cy.collection()); groups.set(k, groups.get(k).union(n)); });
      const aspect = Math.max(.6, Math.min(3, cy.width() / Math.max(1, cy.height())));
      // (2026-12-28) fcose (the better springy layout add-on): linked cards pull together, arrows stay short,
      // no overlaps. Each scenario box is laid out on its own and stays where its top-left corner was.
      if (typeof window.cytoscapeFcose !== 'undefined') {
        try {
          let pending = groups.size;
          const finish = () => {
            saveMoves(cards.map(c => ({ id: c.id(), x: Math.round(c.position('x')), y: Math.round(c.position('y')) })));
            $('untidyBtn').hidden = false;
            placeTags(); cy.animate({ fit: { eles: area, padding: 70 } }, { duration: 350 });
          };
          groups.forEach(g => {
            const bb0 = g.boundingBox(); let mw = 60; g.forEach(v => { mw = Math.max(mw, v.width()); });
            const lay = g.union(g.edgesWith(g)).layout({ name: 'fcose', quality: 'proof', randomize: false, animate: false, fit: false,
              nodeDimensionsIncludeLabels: true, packComponents: true, tile: true, numIter: 2500, gravity: 0.35, gravityRange: 3,
              nodeRepulsion: () => 4500, idealEdgeLength: () => Math.round(mw * 0.35 + 20), edgeElasticity: () => 0.45, nodeSeparation: 40 });
            lay.one('layoutstop', () => {
              // stretch the shape to the board window's shape so it uses as much of the rectangle as it can
              { const b = g.boundingBox(), cx = (b.x1 + b.x2) / 2, cyy = (b.y1 + b.y2) / 2, ar = b.w / Math.max(1, b.h);
                const sx = ar < aspect ? aspect / ar : 1, sy = ar > aspect ? ar / aspect : 1;
                g.forEach(v => { const p = v.position(); v.position({ x: cx + (p.x - cx) * sx, y: cyy + (p.y - cyy) * sy }); }); }
              // then shrink (or grow) the whole shape to the tightest size where no two cards (with their names) overlap
              { const arr = g.toArray(), GX = 18, GY = 34; let sc = 0;
                for (let a = 0; a < arr.length; a++) for (let b = a + 1; b < arr.length; b++) {
                  const A = arr[a], Bn = arr[b], pa = A.position(), pb = Bn.position();
                  const ddx = Math.abs(pa.x - pb.x), ddy = Math.abs(pa.y - pb.y);
                  const needX = (A.outerWidth() + Bn.outerWidth()) / 2 + GX, needY = (A.outerHeight() + Bn.outerHeight()) / 2 + GY;
                  const need = Math.min(ddx > .5 ? needX / ddx : Infinity, ddy > .5 ? needY / ddy : Infinity);
                  if (need > sc && need < Infinity) sc = need; }
                if (sc > 0) { const b = g.boundingBox(), cx = (b.x1 + b.x2) / 2, cyy = (b.y1 + b.y2) / 2;
                  g.forEach(v => { const p = v.position(); v.position({ x: cx + (p.x - cx) * sc, y: cyy + (p.y - cyy) * sc }); }); } }
              const bb1 = g.boundingBox(), dx = bb0.x1 - bb1.x1, dy = bb0.y1 - bb1.y1;
              g.forEach(v => { const p = v.position(); v.position({ x: Math.round(p.x + dx), y: Math.round(p.y + dy) }); });
              if (--pending <= 0) finish();
            });
            lay.run();
          });
          return;
        } catch (err) { console.error('fcose tidy failed, using the simple one', err); }
      }
      // (2026-12-28) grid version: reliable, no overlaps, fills a rectangle the shape of the window; cards are
      // ordered by following their links (breadth-first) so connected cards end up next to each other
      try {
        groups.forEach(g => {
          const bb = g.boundingBox(), n = g.length;
          // as tight as it can be while the arrow labels between cards stay readable
          let mw = 60, mh = 60; g.forEach(v => { mw = Math.max(mw, v.width()); mh = Math.max(mh, v.height()); });
          const cw = Math.round(mw + 75), ch = Math.round(mh + 70), cols = Math.max(1, Math.round(Math.sqrt(n * aspect * ch / cw)));
          // 1) spring layout: linked cards pull together, all cards push apart, in a box the shape of the window
          const ns = g.toArray(), idx = new Map(ns.map((v, k) => [v.id(), k])), N = ns.length;
          const rows = Math.ceil(N / cols), W = cols, H = Math.max(1, rows);
          const P = ns.map(v => ({ x: v.position('x'), y: v.position('y') }));
          { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; P.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
            P.forEach(p => { p.x = (p.x - x0) / Math.max(1, x1 - x0) * W; p.y = (p.y - y0) / Math.max(1, y1 - y0) * H; }); }
          const E = []; g.edgesWith(g).forEach(e => { const a = idx.get(e.source().id()), b = idx.get(e.target().id()); if (a != null && b != null && a !== b) E.push([a, b]); });
          const K = Math.sqrt(W * H / N); let T = Math.max(W, H) / 4;
          for (let it = 0; it < 400; it++) {
            const D = P.map(() => ({ x: 0, y: 0 }));
            for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) { let dx = P[a].x - P[b].x, dy = P[a].y - P[b].y, d = Math.hypot(dx, dy) || .01; const f = K * K / d; dx /= d; dy /= d; D[a].x += dx * f; D[a].y += dy * f; D[b].x -= dx * f; D[b].y -= dy * f; }
            E.forEach(([a, b]) => { let dx = P[a].x - P[b].x, dy = P[a].y - P[b].y, d = Math.hypot(dx, dy) || .01; const f = d * d / K; dx /= d; dy /= d; D[a].x -= dx * f; D[a].y -= dy * f; D[b].x += dx * f; D[b].y += dy * f; });
            P.forEach((p, k) => { D[k].x += (W / 2 - p.x) * .05; D[k].y += (H / 2 - p.y) * .05; const d = Math.hypot(D[k].x, D[k].y) || .01, m = Math.min(d, T); p.x = Math.min(W, Math.max(0, p.x + D[k].x / d * m)); p.y = Math.min(H, Math.max(0, p.y + D[k].y / d * m)); });
            T *= 0.985;
          }
          // 2) no grid (rows made the arrows run along each other and through cards): keep the spring shape,
          //    scale it so each card has about one card-space of room, then nudge apart anything still too close
          const Q = P.map(p => ({ x: p.x * cw, y: p.y * ch }));
          for (let pass = 0; pass < 60; pass++) { let moved = false;
            for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
              const dx = Q[b].x - Q[a].x, dy = Q[b].y - Q[a].y, ox = cw * .9 - Math.abs(dx), oy = ch * .9 - Math.abs(dy);
              if (ox > 0 && oy > 0) { moved = true; if (ox < oy) { const m = ox / 2 * (dx < 0 ? -1 : 1); Q[a].x -= m; Q[b].x += m; } else { const m = oy / 2 * (dy < 0 ? -1 : 1); Q[a].y -= m; Q[b].y += m; } }
            }
            if (!moved) break; }
          let qx = Infinity, qy = Infinity; Q.forEach(q => { qx = Math.min(qx, q.x); qy = Math.min(qy, q.y); });
          ns.forEach((v, k) => v.position({ x: Math.round(bb.x1 + mw / 2 + 20 + Q[k].x - qx), y: Math.round(bb.y1 + mh / 2 + 40 + Q[k].y - qy) }));
        });
        saveMoves(cards.map(c => ({ id: c.id(), x: Math.round(c.position('x')), y: Math.round(c.position('y')) })));
        $('untidyBtn').hidden = false;
        placeTags(); cy.animate({ fit: { eles: area, padding: 70 } }, { duration: 350 });
      } catch (err) { console.error('Tidy board failed', err); try { announce('Tidy board hit a snag: ' + err.message); } catch (e2) {} }
    };
    $('untidyBtn').onclick = () => {
      if (!cy || !tidyUndo) return;
      tidyUndo.forEach(m => { const n = cy.getElementById(m.id); if (n.length) n.position({ x: m.x, y: m.y }); });
      saveMoves(tidyUndo); tidyUndo = null; $('untidyBtn').hidden = true;
      placeTags(); cy.animate({ fit: { padding: 40 } }, { duration: 300 });
    };
    $('mineBtn').onclick = goMine;
    $('bGm').onclick = () => select(selected && selected.kind === 'gm' ? null : { kind: 'gm' });
    $('arrowBtn').onclick = () => arrowMode ? endArrow() : startArrow();
    $('arrowCancel').onclick = endArrow;
    $('arrowForm').onsubmit = async e => {
      e.preventDefault();
      const from = arrowFrom, to = arrowTo, label = $('arrowLabel').value.trim();
      $('arrowLabel').blur();
      endArrow();
      const res = await op(Object.assign({ op: 'addLink', from, to, label }, me.isGM ? { hidden: readHide('arrowHide') } : {}));
      if (res) { const l = res.board.links[res.board.links.length - 1]; if (l) select({ kind: 'link', id: l.id }); }
    };

    // ---- adding a card ----
    const pinForm = $('pinForm'), pinType = $('pinType'), pinCase = $('pinCase');
    const pinCombo = makeCombo($('pinCombo'), () => pinCase.value);
    let pinSrc = 'record';
    function setPinSrc(src) {
      pinSrc = src;
      $('srcLaw').setAttribute('aria-pressed', String(src === 'record'));
      $('srcNew').setAttribute('aria-pressed', String(src === 'player'));
      $('lawFields').hidden = src !== 'record';
      $('newFields').hidden = src !== 'player';
      $('pinName').required = src === 'player';
    }
    $('srcLaw').onclick = () => { setPinSrc('record'); pinCombo.focus(); };
    $('srcNew').onclick = () => { setPinSrc('player'); $('pinName').focus(); };
    $('pinBtn').onclick = () => {
      if (!myTeam()) { announce('You need a team before you can add cards. Ask the GM.'); return; }
      endArrow();
      pinForm.hidden = !pinForm.hidden;
      if (!pinForm.hidden) {
        pinForm.reset();
        pinType.innerHTML = CARD_TYPES.map(t => `<option${t === 'Evidence' ? ' selected' : ''}>${t}</option>`).join('');
        pinCase.innerHTML = scenarioOptions(lastCase());
        pinCombo.reset(); setPinSrc('record');
        $('pinHideWrap').innerHTML = me.isGM ? gmHideToggle('pinHide') : '';
        pinCombo.focus();
      }
    };
    pinCase.onchange = () => pinCombo.refresh();
    $('pinCancel').onclick = () => { pinForm.hidden = true; };
    pinForm.onsubmit = async e => {
      e.preventDefault();
      const caseId = pinCase.value, note = $('pinNote').value.trim();
      let card;
      if (pinSrc === 'record') {
        const v = pinCombo.value();
        if (v === -1) return pinCombo.flag();
        card = cardFromCombo(v, caseId, note);
      } else {
        const img = await readPicture($('pinImg'));
        card = { src: 'player', name: $('pinName').value.trim(), type: pinType.value, details: $('pinDetails').value.trim(), caseId, note };
        if (img) card.img = img;
      }
      if (me.isGM) card.hidden = readHide('pinHide');
      if (document.activeElement) document.activeElement.blur();
      const id = await createCard(card);
      if (id) { rememberCase(caseId); pinForm.hidden = true; showNewCard(id); }
    };

    if (!keysWired) document.addEventListener('keydown', e => {
      if (!isOpen || mode !== 'board' || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
      if (e.key === 'a' || e.key === 'A') arrowMode ? endArrow() : startArrow();
      if (e.key === 'Escape') { endArrow(); $('pinForm').hidden = true; select(null); }
    });
    keysWired = true;
  }

  // ---------- the scan sweep: once at random, roughly every minute ----------
  function scheduleSweep() {
    setTimeout(() => {
      const el = document.querySelector('#cb .holo-sweep');
      if (el && isOpen && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
      }
      scheduleSweep();
    }, 40000 + Math.random() * 40000);
  }
  scheduleSweep();

  // ---------- OBS: zoom to what the GM or Streamer.bot picked ----------
  let obsSeq = null, obsCaptionTimer = null;
  function obsFocus(f) {
    if (!cy) return;
    let target = null;
    if (f.kind === 'case') target = cy.getElementById(f.id);
    if (f.kind === 'team') { const t = (state.teams || []).find(x => x.id === f.id); if (t) target = cy.getElementById(t.caseId); }
    if (f.kind === 'card') {
      const n = cy.getElementById(f.id);
      if (n.length) {
        selected = { kind: 'item', id: f.id }; applyFocus();
        cy.animate({ center: { eles: n }, zoom: 1.35 }, { duration: 900, easing: 'ease-in-out-cubic' });
      }
    } else {
      selected = null; applyFocus();
      const mine = target && target.length && target.children().length;   // (2027-01-01) fills the window with that team's cards, same as Fit board
      const eles = mine ? target.children() : cy.elements();
      cy.animate({ fit: { eles, padding: mine ? 12 : 40 } }, { duration: 900, easing: 'ease-in-out-cubic' });
    }
    const cap = $('obsCaption');
    cap.textContent = f.kind === 'all' ? 'Live case files · whole board' : f.label;
    cap.hidden = false;
    cap.classList.remove('flash'); void cap.offsetWidth; cap.classList.add('flash');
  }

  // ---------- OBS: jump-to picker (added 2026-12-21) ----------
  // Only on the movable OBS view (&move=1), i.e. the one you steer from its Source Dock. It sits
  // top-left and stays invisible until the mouse is over it, so viewers don't see it unless you're
  // using it. Picking a case or card zooms there exactly like the GM's "Show on stream".
  // OBS jump-to picker. A plain <select> can't open its list inside an OBS browser source / Source
  // Dock (the popup never shows), so this is a home-made list: click "Jump to" to open it, click a
  // name to fly there. (2026-12-21)
  let obsPickSig = '';
  function fillObsPicker() {
    let wrap = document.getElementById('obsPick');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'obsPick';
      wrap.innerHTML = '<button type="button" class="opBtn">Jump to &#9662;</button><div class="opList" hidden></div>';
      document.getElementById('cb').appendChild(wrap);
      const btn = wrap.querySelector('.opBtn'), list = wrap.querySelector('.opList');
      const close = () => { list.hidden = true; wrap.classList.remove('open'); };
      ['mousedown', 'pointerdown', 'wheel', 'contextmenu'].forEach(ev => wrap.addEventListener(ev, e => e.stopPropagation()));
      btn.addEventListener('click', e => { e.preventDefault(); list.hidden = !list.hidden; wrap.classList.toggle('open', !list.hidden); });
      list.addEventListener('click', e => {
        const b = e.target.closest('[data-v]'); if (!b) return;
        const v = b.getAttribute('data-v'); close();
        if (v === 'all') return obsFocus({ kind: 'all', label: 'Whole board' });
        const [kind, id] = [v.slice(0, v.indexOf(':')), v.slice(v.indexOf(':') + 1)];
        if (kind === 'case') { const c = (state.cases || []).find(x => x.id === id); obsFocus({ kind, id, label: c ? c.name : '' }); }
        else { const i = (state.items || []).find(x => x.id === id); obsFocus({ kind: 'card', id, label: i ? i.name : '' }); }
      });
      wrap.addEventListener('mouseleave', () => { wrap._t = setTimeout(close, 600); });
      wrap.addEventListener('mouseenter', () => clearTimeout(wrap._t));
    }
    const cases = (state.cases || []).slice().sort((x, y) => x.name.localeCompare(y.name));
    const items = (state.items || []).slice().sort((x, y) => x.name.localeCompare(y.name));
    const sig = JSON.stringify([cases.map(c => [c.id, c.name]), items.map(i => [i.id, i.name, i.type, i.caseId])]);
    if (sig === obsPickSig) return;
    obsPickSig = sig;
    const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const caseName = id => { const c = cases.find(x => x.id === id); return c ? c.name : ''; };
    let html = '<div class="opItem" data-v="all">Whole board</div>';
    if (cases.length) html += '<div class="opHead">Case files</div>' + cases.map(c => `<div class="opItem" data-v="case:${esc(c.id)}">${esc(c.name)}</div>`).join('');
    Object.keys(TYPES).forEach(t => {
      const list = items.filter(i => typeOf(i.type) === t);
      if (list.length) html += `<div class="opHead">${esc(t === 'Person' ? 'People' : t === 'Location' ? 'Places' : t)}</div>` +
        list.map(i => `<div class="opItem" data-v="card:${esc(i.id)}">${esc(i.name)}${caseName(i.caseId) ? ' <span>- ' + esc(caseName(i.caseId)) + '</span>' : ''}</div>`).join('');
    });
    wrap.querySelector('.opList').innerHTML = html;
  }

  // ---------- OBS: press-and-hold zoom (added 2026-12-21, made sturdier the same day) ----------
  // Movable OBS view only. Hold the left mouse button still on the board and it zooms in smoothly
  // towards the cursor while you hold it; hold the right button to zoom out. Drag straight away to
  // pan as usual. Inside an OBS Source Dock the button-up doesn't always arrive, so it also stops
  // as soon as any mouse report says no button is down, and never runs longer than 4 seconds.
  let holdZoomHooked = false;
  function holdZoomHook() {
    if (holdZoomHooked || !cy) return;
    holdZoomHooked = true;
    const el = cy.container();
    const RATE = 2.5, DELAY = 220, SLOP = 6, MAXMS = 4000;   // x2.5 per second
    let dir = 0, startX = 0, startY = 0, curX = 0, curY = 0, startT = 0, lastT = 0, zooming = false, raf = 0, armed = false;
    const local = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const stop = () => { armed = false; zooming = false; dir = 0; if (raf) cancelAnimationFrame(raf); raf = 0; };
    const tick = () => {
      if (!armed) return;
      const t = performance.now();
      if (t - startT > MAXMS) return stop();
      if (!zooming && t - startT >= DELAY) { zooming = true; lastT = t; cy.stop(); }
      if (zooming) {
        const dt = Math.min(0.05, Math.max(0, (t - lastT) / 1000)); lastT = t;
        const level = Math.max(cy.minZoom(), Math.min(cy.maxZoom(), cy.zoom() * Math.pow(RATE, dir * dt)));
        cy.zoom({ level, renderedPosition: { x: curX, y: curY } });
      }
      raf = requestAnimationFrame(tick);
    };
    el.addEventListener('mousedown', e => {
      if (e.button !== 0 && e.button !== 2) return;
      if (e.target.closest && e.target.closest('#obsPick')) return;
      if (raf) cancelAnimationFrame(raf);
      dir = e.button === 0 ? 1 : -1;
      [startX, startY] = local(e); curX = startX; curY = startY;
      armed = true; zooming = false; startT = performance.now();
      raf = requestAnimationFrame(tick);
    }, true);
    const move = e => {
      if (!armed) return;
      if (e.buttons === 0) return stop();
      [curX, curY] = local(e);
      if (!zooming && Math.hypot(curX - startX, curY - startY) > SLOP) stop();   // it's a drag: pan instead
    };
    ['mousemove', 'pointermove'].forEach(t => window.addEventListener(t, move, true));
    ['mouseup', 'pointerup', 'pointercancel', 'wheel'].forEach(t => {
      window.addEventListener(t, stop, true); document.addEventListener(t, stop, true);
    });
    window.addEventListener('blur', stop);
    el.addEventListener('mouseleave', stop);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }

  // ---------- hook-up ----------
  window.CrimeBoard = { setAccess, open: openBoard, close, setBoard };
  document.addEventListener('DOMContentLoaded', () => {
    if (OBS) {
      const el = document.getElementById('cb');
      el.classList.add('obs');
      if (B.key === 'market') el.classList.add('market');
      if (OBS.clear) el.classList.add('clear');
      if (OBS.interactive) el.classList.add('obsmove');   /* (2026-12-29) movable OBS view: shows the Fit board team drop-down */
      openBoard();
      return;
    }
    Object.values(BOARD_CFG).forEach(c => {
      const btn = document.getElementById(c.button);
      if (btn) btn.addEventListener('click', () => openBoard(c.key));
    });
    setAccess(access);
  });
})();
