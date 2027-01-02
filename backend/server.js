// Big Heist Extension Backend
//
// What this does:
// 1. Streamer.bot pushes each perp's current inventory/skills here whenever they change
//    (POST /api/push-data, secured with a shared secret only you and Streamer.bot know)
// 2. The Extension panel (running in each viewer's browser on Twitch) asks this server
//    for THEIR OWN data (GET /api/my-data), proving who they are via a signed token
//    that Twitch itself provides - nobody can ask for someone else's data.
// 3. YouTube viewers use the standalone panel page instead of the Twitch Extension iframe,
//    so they have no Twitch-signed token to prove identity with. Instead they go through a
//    one-time "link code" flow: the panel generates a code, they type "!link <code>" in
//    YouTube chat, Streamer.bot (which already knows their real YouTube identity from that
//    chat message) confirms the claim here, and the panel exchanges that for a session token
//    it can use on every future request - no Google Sign-In needed anywhere in this flow.
//
// REQUIRED ENVIRONMENT VARIABLES (set these in Render's dashboard, never in this file):
//   PUSH_SECRET   - a password you make up, shared between this server and your Streamer.bot script
//   EXT_SECRET    - your Extension's own secret, found in the Twitch Developer Console under
//                   your Extension > Settings > "Secret" (this is base64-encoded already, use it as-is)
//
// Data is stored in memory and backed up to a local JSON file. On Render's free tier this file
// may not survive a restart - that's fine, Streamer.bot will just push fresh data again next time
// something changes, so the store repopulates itself naturally within moments of the stream starting.

const express = require('express');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const fs = require('fs');
const crypto = require('crypto');
// Shared protections (constant-time secret checks, rate limits) - see guard.js. Added 2026-10-30.
const { secretOk, rateLimit, counter } = require('./guard');

const app = express();
// Render sits behind one proxy; this makes req.ip the viewer's real IP for the rate limits below.
app.set('trust proxy', 1);
app.use(cors());
// JSON bodies are capped at Express's 100kb default everywhere except the Crime Board and Block
// Market routes, which parse their own bodies with their own per-route limits (see crimeboard.js).
const parseJson = express.json();
app.use((req, res, next) => (req.path.startsWith('/api/crimeboard') || req.path.startsWith('/api/blockmarket')) ? next() : parseJson(req, res, next));

// Rate limits for the routes any viewer can call (added 2026-10-30). Viewers can read and edit
// the panel's code in their own browser, so the server is what has to stop floods.
const perIp = req => req.ip;
const viewerReadLimit = rateLimit({ name: 'viewer-read', max: 120, windowMs: 60000, key: perIp });
const linkStartLimit = rateLimit({ name: 'yt-link-start', max: 10, windowMs: 60000, key: perIp });
const queueIpLimit = rateLimit({ name: 'queue-ip', max: 40, windowMs: 10000, key: perIp });
const queueUserOver = counter({ max: 15, windowMs: 10000 });
const MAX_PENDING_ACTIONS = 1000;
const MAX_ACTION_PAYLOAD_CHARS = 4000;

const PORT = process.env.PORT || 3000;
const PUSH_SECRET = process.env.PUSH_SECRET;
const EXT_SECRET = process.env.EXT_SECRET;
const DATA_FILE = './perp-data-store.json';

if (!PUSH_SECRET || !EXT_SECRET) {
    console.error('FATAL: PUSH_SECRET and EXT_SECRET must both be set as environment variables.');
    process.exit(1);
}

// ============================
// LOAD/SAVE the simple JSON-backed store
// ============================
let store = {};
try {
    if (fs.existsSync(DATA_FILE)) {
        store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    }
} catch (err) {
    console.warn('Could not load existing data file, starting fresh:', err.message);
}

function saveStore() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store), 'utf8');
    } catch (err) {
        console.warn('Could not save data file:', err.message);
    }
}

// ============================
// HEALTH CHECK - useful for confirming the service is alive, and for uptime pings
// to keep Render's free tier from sleeping. The panel itself now hits this on a timer
// whenever it considers the show "live" (see computeEffectiveLive() below) - see the
// STREAM LIVE STATUS section just below for how "live" is decided.
// ============================
app.get('/api/status', (req, res) => {
    res.json({ status: 'ok', perpsStored: Object.keys(store).length });
});

// ============================
// STREAM LIVE STATUS - lets the panel show a "next show" advert screen (with a countdown)
// instead of the normal character sheet whenever the show's off-air, and switch back to normal
// automatically the moment it's live. Two independent inputs combine into one effective value:
//   - rawLive: set automatically by Streamer.bot - true the instant Stream Online fires, false
//     the instant Stream Offline fires, and re-asserted true every ~1-2 min by Big Heist - Track
//     Present Viewers while actually live (that action already only fires during a live stream,
//     so piggybacking on it here means this self-heals within a couple minutes even if this
//     backend restarts mid-show and loses its in-memory state).
//   - overrideMode: 'auto' (default) trusts rawLive; 'on'/'off' force it either way regardless
//     of rawLive, set via a moderator-only "!panellive on/off/auto" chat command in Streamer.bot
//     (permission enforced by Streamer.bot's own trigger settings, not by this backend).
// Both are pushed here the same way /api/push-data already works - a shared secret, not a viewer
// identity, since only Streamer.bot (running on the streamer's own PC) ever calls this.
// ============================
let streamStatus = { rawLive: false, overrideMode: 'auto' }; // overrideMode: 'auto' | 'on' | 'off'
// The panel starts on the advert and only switches to live while Streamer.bot keeps saying so. If no
// live message has arrived within this window (Streamer.bot closed or crashed), 'auto' falls back
// to the advert. Streamer.bot re-asserts live every ~1-2 min, so 10 min leaves plenty of slack.
const LIVE_TTL_MS = 10 * 60 * 1000;
let rawLiveAt = 0;

function computeEffectiveLive() {
    if (streamStatus.overrideMode === 'on') return true;
    if (streamStatus.overrideMode === 'off') return false;
    return !!streamStatus.rawLive && (Date.now() - rawLiveAt) < LIVE_TTL_MS;
}

// ============================
// SHOW TIMES FROM DISCORD (2027-01-02, per Matt): the website and the panel's countdown read the next games from the
// Discord events, so a game moved in Discord moves everywhere. An event counts if its name has Gold, Green or Red in it.
// Needs DISCORD_BOT_TOKEN set on Render (the bot only has to be a member of the server). It looks in every server the
// bot is in, or only DISCORD_GUILD_ID if that's set. Nothing runs on a timer: Discord is asked when somebody opens the
// page and the last answer is over 5 minutes old. With no token, no answer or no matching events it says ok:false and
// the page uses the times written into it.
// ============================
const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || '';
const DISCORD_GUILD_ID = process.env.DISCORD_GUILD_ID || '';
const SHOWS_FROM = Date.UTC(2027, 0, 3, 11);      // Christmas break: nothing before Monday 4 January, New Zealand time
const SHOWS_MAX_AGE = 5 * 60 * 1000, SHOW_LENGTH = 60 * 60 * 1000, DAY_MS = 24 * 60 * 60 * 1000;
let showsAnswer = { ok: false }, showsAt = 0, showsAsking = null;

async function askDiscord(path) {
    const r = await fetch('https://discord.com/api/v10' + path, { headers: { Authorization: 'Bot ' + DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('Discord said ' + r.status + ' to ' + path.replace(/\d{6,}/g, 'N'));
    return r.json();
}

// The next few start times of one event, with skipped and moved dates taken into account.
function eventTimes(e, now) {
    if (e.status === 3 || e.status === 4) return [];                       // finished or cancelled
    const first = Date.parse(e.scheduled_start_time), rule = e.recurrence_rule;
    if (!Number.isFinite(first)) return [];
    const step = rule && (rule.frequency === 2 ? 7 * DAY_MS : rule.frequency === 3 ? DAY_MS : 0) * (rule.interval || 1);
    const last = rule && rule.end ? Date.parse(rule.end) : Infinity, changed = new Map();
    (e.guild_scheduled_event_exceptions || []).forEach(x => {
        try { changed.set(Math.floor(Number((BigInt(x.event_exception_id) >> 22n) + 1420070400000n) / 60000), x); } catch (err) { /* not one we can read */ }
    });
    const out = [], start = Math.max(now - SHOW_LENGTH, SHOWS_FROM);
    let t = first;
    if (step && t < start) t += Math.ceil((start - t) / step) * step;
    for (let i = 0; i < 8 && out.length < 4; i++, t += step) {
        const x = changed.get(Math.floor(t / 60000));
        const at = x && x.scheduled_start_time ? Date.parse(x.scheduled_start_time) : t;
        if (t <= last && !(x && x.is_canceled) && at >= start) out.push(at);
        if (!step) break;
    }
    return out;
}

async function readShows() {
    const now = Date.now(), guilds = DISCORD_GUILD_ID ? [DISCORD_GUILD_ID] : (await askDiscord('/users/@me/guilds')).slice(0, 10).map(g => g.id);
    const shows = { red: [], gold: [], green: [] };
    let found = 0;
    for (const g of guilds) {
        for (const e of await askDiscord('/guilds/' + g + '/scheduled-events')) {
            const team = (/\b(red|gold|green)\b/i.exec(e.name || '') || [])[1];
            if (!team) continue;
            found++;
            shows[team.toLowerCase()].push(...eventTimes(e, now));
        }
    }
    Object.keys(shows).forEach(k => { shows[k] = [...new Set(shows[k])].sort((a, b) => a - b).slice(0, 4).map(t => new Date(t).toISOString()); });
    console.log('Show times: ' + found + ' team event(s) in ' + guilds.length + ' Discord server(s).');
    return found ? { ok: true, shows } : { ok: false };
}

app.get('/api/shows', viewerReadLimit, async (req, res) => {
    if (DISCORD_BOT_TOKEN && Date.now() - showsAt > SHOWS_MAX_AGE) {
        if (!showsAsking) {
            showsAsking = readShows()
                .then(a => { showsAnswer = a; })
                .catch(err => { console.warn('Show times: ' + err.message); })  // keep the last good answer
                .finally(() => { showsAt = Date.now(); showsAsking = null; });
        }
        await showsAsking;
    }
    res.set('Cache-Control', 'public, max-age=60');
    res.json(showsAnswer);
});

app.post('/api/push-stream-status', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }
    const { rawLive, overrideMode } = req.body;
    if (typeof rawLive === 'boolean') { streamStatus.rawLive = rawLive; if (rawLive) rawLiveAt = Date.now(); }
    if (overrideMode === 'auto' || overrideMode === 'on' || overrideMode === 'off') streamStatus.overrideMode = overrideMode;
    res.json({ ok: true, effectiveLive: computeEffectiveLive(), streamStatus });
});

// Not currently polled by the panel (my-data already carries `live` on every response - see
// below), but kept as a standalone endpoint since it's a cheap, obvious thing to check by hand
// (e.g. curl) while setting the Stream Online/Offline/override actions up in Streamer.bot.
app.get('/api/stream-status', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ live: computeEffectiveLive(), overrideMode: streamStatus.overrideMode });
});

// ============================
// BIG HEIST VOTE - the pre-show "pick 4 heists, vote for 2 minutes" round. This is GLOBAL state
// (one vote round for the whole show, not per-viewer), so it's pushed/read the same way
// streamStatus is above - a dedicated object, not folded into the per-user store, and included on
// every /api/my-data response regardless of found/not-found so even a brand new viewer sees the
// vote in progress. Streamer.bot owns the source of truth (ActiveHeistVote global var) and pushes
// its full current snapshot here every time it changes (round start, each vote, and the final
// tally) - simplest to reason about than incremental patches, and the payload is tiny (4
// candidates + a handful of votes).
// ============================
let heistVote = {
    active: false,
    candidates: [],       // [{ heistKey, heistName, description, minCrew, maxCrew, items, amountOnOffer }]
    votingEndsAt: null,   // Unix seconds
    votes: {},             // userId -> heistKey
    resolvedWinnerKey: null,
    resolvedAt: null
};

app.post('/api/push-heist-vote', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }
    const { active, candidates, votingEndsAt, votes, resolvedWinnerKey, resolvedAt } = req.body;
    heistVote = {
        active: !!active,
        candidates: Array.isArray(candidates) ? candidates : [],
        votingEndsAt: votingEndsAt || null,
        votes: votes && typeof votes === 'object' ? votes : {},
        resolvedWinnerKey: resolvedWinnerKey || null,
        resolvedAt: resolvedAt || null
    };
    res.json({ ok: true, heistVote });
});

// ============================
// BLOCK WAR - two chat-formed teams (Wagner Block vs Ezquerra Block) vote Attack/Defend, then
// Streamer.bot resolves the fight in rounds. Same GLOBAL-state pattern as heistVote above (one
// war for the whole show, not per-viewer) - Streamer.bot owns the source of truth
// (BlockWarState global var) and pushes its full current snapshot here on every change (team
// assignment, each vote, each combat round, and the final result).
// ============================
let blockWar = {
    active: false,
    phase: 'idle',          // 'voting' | 'combat' | 'ended'
    teams: {},               // { Wagner: [userId, ...], Ezquerra: [userId, ...] }
    names: {},                // userId -> display name
    votes: {},                // userId -> 'attack' | 'defense'
    attackScore: {},           // { Wagner: number, Ezquerra: number }
    defenseScore: {},           // { Wagner: number, Ezquerra: number }
    votingEndsAt: null,          // Unix seconds
    round: 0,
    winner: null                // 'Wagner' | 'Ezquerra' | 'brokenup' | null
};

app.post('/api/push-block-war', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }
    const { active, phase, teams, names, votes, attackScore, defenseScore, votingEndsAt, round, winner } = req.body;
    blockWar = {
        active: !!active,
        phase: phase || 'idle',
        teams: (teams && typeof teams === 'object') ? teams : {},
        names: (names && typeof names === 'object') ? names : {},
        votes: (votes && typeof votes === 'object') ? votes : {},
        attackScore: (attackScore && typeof attackScore === 'object') ? attackScore : {},
        defenseScore: (defenseScore && typeof defenseScore === 'object') ? defenseScore : {},
        votingEndsAt: votingEndsAt || null,
        round: typeof round === 'number' ? round : 0,
        winner: winner || null
    };
    res.json({ ok: true, blockWar });
});

// ============================
// SNITCH LINE - the whole-audience "dob a crew member in" mechanism for the Wally Squad
// social-deduction game. Same GLOBAL-state pattern as heistVote/blockWar above (one shared tally,
// not per-viewer). Unlike the retired Investigate Vote (single 120s window, majority wins), this
// is open for the WHOLE heist once Wally Squad is assigned - each viewer gets ONE accusation ever
// for that heist, and the moment any one target's accusation count hits 5, Streamer.bot resolves
// it immediately (see Big Heist - Wally Squad - Snitch Line - Cast) - there's no separate polling
// Tick and no fixed close time here. resolvedTargets only ever records WHO the crowd's calls
// landed on and whether that call was correct - who Wally Squad actually is never sits in this
// payload while they're still uncaught.
// ============================
let snitchLine = {
    active: false,
    candidates: [],   // [{ userId, userName }, ...] - live heist crew, refreshed on every vote
    votes: {},           // voterUserId -> accusedUserId (one per voter, locked in for the heist)
    resolvedTargets: {}    // accusedUserId -> "caught" | "innocent", once they hit 5 accusations
};

app.post('/api/push-snitch-line', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }
    const { active, candidates, votes, resolvedTargets } = req.body;
    snitchLine = {
        active: !!active,
        candidates: Array.isArray(candidates) ? candidates : [],
        votes: (votes && typeof votes === 'object') ? votes : {},
        resolvedTargets: (resolvedTargets && typeof resolvedTargets === 'object') ? resolvedTargets : {}
    };
    res.json({ ok: true, snitchLine });
});

// ============================
// TIP LINE (added 2026-12-19) - while a perp walks across Crime Corner, every viewer's panel shows
// CALL THE TIP LINE. Streamer.bot (PERP Random Walk) pushes the walk here with how long the perp
// will be on screen; the panel polls GET /api/tip-line every couple of seconds (it's tiny and
// public). The FIRST viewer to call claims it here, atomically, so everyone else is told at once
// that they were beaten to it; the claim is then queued for Streamer.bot like any panel action.
// ============================
// TIP LINE TARGETS (2026-12-26): several perps can be on screen at once - the walker plus up to two
// peekers - so each appearance is its own target, keyed by its walkId, with its own claim / decoy
// callers. Streamer.bot pushes each one (PERP Random Walk, PERP Random Peek); the panel shows CALL
// THE TIP LINE while ANY target is open and is handed the newest one's walkId. A target is kept for
// a while after it closes so late dob-in clicks (the viewer's stream is behind) can still be checked.
const tipTargets = new Map();   // walkId -> { walkId, perp, kind, geom, startedAt, until, active, claimedBy, multi, callers }
const TIP_KEEP_MS = 60000;
function tipPrune() {
    const now = Date.now();
    for (const [id, t] of tipTargets) if (now > t.until + TIP_KEEP_MS) tipTargets.delete(id);
}
function tipTargetOpen(t) {
    return !!t && t.active && (t.multi || !t.claimedBy) && Date.now() < t.until;
}
function tipNewestOpen() {
    let best = null;
    for (const t of tipTargets.values()) if (tipTargetOpen(t) && (!best || t.startedAt > best.startedAt)) best = t;
    return best;
}

app.post('/api/push-tip-line', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }
    const { active, walkId, perp, durationMs, multi, kind, geom } = req.body || {};
    const wid = String(walkId || '').slice(0, 40);
    tipPrune();
    if (active && wid) {
        const ms = Math.max(0, Math.min(120000, Number(durationMs) || 0));
        const old = tipTargets.get(wid);
        let g = null;
        if (geom && typeof geom === 'object') {
            g = {};
            for (const k of ['edge', 'cx', 'cy', 'scale', 'top', 'inMs', 'holdMs', 'outMs']) if (geom[k] !== undefined) g[k] = k === 'edge' ? String(geom[k]).slice(0, 10) : Number(geom[k]);
        }
        // multi: a decoy - everyone may call it in (once each); Streamer.bot cubes them all once it's gone
        tipTargets.set(wid, { walkId: wid, perp: String(perp || '').slice(0, 60), kind: kind === 'peek' ? 'peek' : 'walk', geom: g,
            startedAt: old ? old.startedAt : Date.now(), until: Date.now() + ms, active: true,
            claimedBy: old ? old.claimedBy : null, multi: !!multi, callers: old && old.callers ? old.callers : new Set() });
    } else if (wid) {
        const t = tipTargets.get(wid);
        if (t) t.active = false;
    } else {
        for (const t of tipTargets.values()) t.active = false;
    }
    res.json({ ok: true });
});

function tipLineOpen() { return !!tipNewestOpen(); }

app.get('/api/tip-line', viewerReadLimit, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const t = tipNewestOpen();
    let rem = 0;
    for (const x of tipTargets.values()) if (tipTargetOpen(x)) rem = Math.max(rem, x.until - Date.now());
    res.json({ active: !!t, walkId: t ? t.walkId : '', remainingMs: rem });
});

// ============================
// DOB-IN (added 2026-12-25) - the click-on-stream version of the tip line, for viewers who have the
// Big Heist video overlay. The viewer presses CALL THE TIP LINE, a Judge asks "where are they?", and
// the viewer clicks on a perp on the video. The click is checked HERE against where every perp on
// screen really was at that moment: walkers from perp-tracks.json (each walk clip's body box 10 times
// a second plus where OBS moves it), peekers from the edge / spot / timing Streamer.bot sent and the
// clip's body box (perp-tracks.json "peekers"). A hit is treated exactly like a tip-line call for
// THAT perp. A miss uses up the viewer's one guess. The overlay sends the time it was showing (vt)
// relative to the walkId it was given, so the click time on the server's clock is that target's
// startedAt + vt, and every other target is checked at the same moment.
// ============================
let perpTracks = {};
try { perpTracks = require('./perp-tracks.json'); } catch (e) { console.warn('Dob-in: perp-tracks.json not found - dob-in disabled'); }
const DOBIN_MAX_DELAY_MS = 15000;
// (Tuned 2026-12-26: 600 ms either side was too forgiving, 250 either side missed real hits.)
const DOBIN_EARLY_MS = 1100;   // live tests 2026-12-26: clicks ON the perp matched -500, -650, -650 ms;
const DOBIN_LATE_MS = -400;    // a click a body-width IN FRONT matched -250 - so the window is -1100 to -400
const DOBIN_PAD_PX = 15;           // and allow this many pixels round their body
const DOBIN_SEARCH_MS = 3000;      // for the broadcaster's calibration read-out only
const PEEK_PAD_PX = 25;            // peekers sit still, so a little more slack round them
const DOBIN_ARM_MS = 25000;        // how long a CALL THE TIP LINE press stays armed

// geom (optional): { scale, top } for the smaller walkers further back (2026-12-26: up to three walk at once)
function perpBoxAt(perpName, tMs, geom) {
    const st0 = perpTracks.stage, tr = perpTracks[perpName];
    const st = (geom && (geom.scale || geom.top)) ? Object.assign({}, st0, geom.scale ? { scale: geom.scale } : {}, geom.top ? { top: geom.top } : {}) : st0;
    if (!st || !tr || !tr.boxes || !tr.boxes.length || tMs < 0) return null;
    const ms = tr.walkMs, backMs = ms * (st.flipX - st.leftEndX) / (st.rightEndX - st.resetX);
    const fi = Math.floor(tMs / (1000 / tr.fps)) % tr.boxes.length;
    const b = tr.boxes[fi];
    if (!b) return null;
    const sw = tr.w * st.scale, sh = tr.h * st.scale;
    const top = st.top + b[1] * sh, bottom = st.top + b[3] * sh;
    if (tMs <= ms) {
        const x = st.resetX + (st.rightEndX - st.resetX) * (tMs / ms);
        return { l: x + b[0] * sw, r: x + b[2] * sw, t: top, b: bottom };
    }
    const u = tMs - ms - st.turnGapMs;
    if (u < 0 || u > backMs) return null;
    const x = st.flipX - (st.flipX - st.leftEndX) * (u / backMs);   // walking back, mirrored
    return { l: x - b[2] * sw, r: x - b[0] * sw, t: top, b: bottom };
}

// Returns the time offset (ms, nearest to 0) at which the click lands on the perp, searching
// +/- DOBIN_SEARCH_MS, or null if it never does. A hit is an offset inside -EARLY..+LATE.
function dobInOffset(perpName, vt, px, py, geom) {
    let best = null;
    for (let d = -DOBIN_SEARCH_MS; d <= DOBIN_SEARCH_MS; d += 25) {
        const bx = perpBoxAt(perpName, vt + d, geom);
        if (bx && px >= bx.l - DOBIN_PAD_PX && px <= bx.r + DOBIN_PAD_PX && py >= bx.t - DOBIN_PAD_PX && py <= bx.b + DOBIN_PAD_PX) {
            if (best === null || Math.abs(d) < Math.abs(best)) best = d;
        }
    }
    return best;
}
function dobInHit(perpName, vt, px, py, geom) {
    const off = dobInOffset(perpName, vt, px, py, geom);
    return { hit: off !== null && off >= -DOBIN_EARLY_MS && off <= DOBIN_LATE_MS, offsetMs: off };
}

// A peeker's body on the canvas. The clip's wall line (its bottom edge) sits on the screen edge it
// comes from; OBS turns it round its centre (cx, cy): bottom 0, left 90, top 180, right 270 degrees.
function peekBox(t) {
    const g = t.geom, pk = perpTracks.peekers && perpTracks.peekers[t.perp];
    if (!g || !pk) return null;
    const s = g.scale || 1, W = pk.w * s, H = pk.h * s, b = pk.box;
    const rot = { bottom: 0, left: 90, top: 180, right: 270 }[g.edge];
    if (rot === undefined) return null;
    const rad = rot * Math.PI / 180, c = Math.round(Math.cos(rad)), sn = Math.round(Math.sin(rad));
    const xs = [], ys = [];
    for (const fx of [b[0], b[2]]) for (const fy of [b[1], b[3]]) {
        const du = fx * W - W / 2, dv = fy * H - H / 2;
        xs.push(g.cx + du * c - dv * sn); ys.push(g.cy + du * sn + dv * c);
    }
    return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
}
function peekHit(t, tMs, px, py) {
    const g = t.geom, bx = peekBox(t);
    if (!g || !bx) return { hit: false, offsetMs: null };
    const inMs = g.inMs || 500, holdMs = g.holdMs || 4000, outMs = g.outMs || 450;
    // fully out from inMs to inMs + holdMs; count the second half of the slide in and the first half
    // of the slide out too, and the same -1100..-400 ms delay allowance the walkers get
    const from = inMs * 0.5 - DOBIN_LATE_MS, to = inMs + holdMs + outMs * 0.5 + DOBIN_EARLY_MS;
    const inside = px >= bx.l - PEEK_PAD_PX && px <= bx.r + PEEK_PAD_PX && py >= bx.t - PEEK_PAD_PX && py <= bx.b + PEEK_PAD_PX;
    return { hit: inside && tMs >= from && tMs <= to, offsetMs: inside ? Math.round(tMs - (inMs + holdMs / 2)) : null };
}

function dobInTargetOpen(t) {
    return !!t && t.startedAt && Date.now() < t.until + DOBIN_MAX_DELAY_MS && (t.multi || !t.claimedBy);
}
function dobInWindowOpen() {
    tipPrune();
    for (const t of tipTargets.values()) if (dobInTargetOpen(t)) return true;
    return false;
}

// one guess per CALL THE TIP LINE press, across all perps on screen
const dobInArmed = new Map();     // userId -> armed at
const dobInGuessed = new Map();   // userId -> walkIds open when they guessed (can't guess again until a new perp appears)
function dobInIsArmed(uid) { return Date.now() - (dobInArmed.get(uid) || 0) < DOBIN_ARM_MS; }
function dobInHasGuessed(uid) {
    const g = dobInGuessed.get(uid);
    if (!g) return false;
    for (const t of tipTargets.values()) if (dobInTargetOpen(t) && !g.has(t.walkId)) return false;   // a new perp since
    return true;
}

// Polled by the overlay every second or so. Never says WHICH perps are on screen. When the overlay
// sends its viewer's login, the server also notes that this viewer has the overlay running (so the
// panel's CALL THE TIP LINE knows to hand over to it) and tells the overlay if this viewer is armed.
const dobInOverlaySeen = new Map();   // userId -> last poll time
function dobInOverlayAlive(userId) { return Date.now() - (dobInOverlaySeen.get(userId) || 0) < 6000; }
function dobInRef() {
    // the newest target still inside the dob-in window - the overlay times its clicks against it
    let best = null;
    for (const t of tipTargets.values()) if (dobInTargetOpen(t) && (!best || t.startedAt > best.startedAt)) best = t;
    return best;
}
app.get('/api/dob-in', viewerReadLimit, (req, res) => {
    res.set('Cache-Control', 'no-store');
    const ref = featureFlags.tipLine && dobInWindowOpen() ? dobInRef() : null;
    let armed = false, me = 'no_login';
    if (req.headers['authorization']) {
        const identity = resolveIdentity(req);
        me = identity.error || 'ok';
        if (!identity.error) {
            dobInOverlaySeen.set(identity.userId, Date.now());
            if (dobInOverlaySeen.size > 5000) dobInOverlaySeen.clear();
            armed = !!ref && dobInIsArmed(identity.userId) && !dobInHasGuessed(identity.userId);
        }
    }
    let until = 0;
    if (ref) for (const t of tipTargets.values()) if (dobInTargetOpen(t)) until = Math.max(until, t.until);
    res.json({
        now: Date.now(),
        active: !!ref,
        walkId: ref ? ref.walkId : '',
        startedAt: ref ? ref.startedAt : 0,
        until: until,
        armed: armed,
        me: me   // 'ok', 'no_login', 'invalid_token' (secret mismatch) or 'identity_not_shared' - shown to the broadcaster by the overlay
    });
});

// Called by the PANEL's CALL THE TIP LINE button. If this viewer has the Dob-In overlay running,
// the call is held and the overlay asks them to click the perp ({ handedOver: true }). If not
// (phones, no overlay) the panel goes on and makes the normal one-press tipLineCall.
app.post('/api/dob-in/arm', queueIpLimit, (req, res) => {
    const identity = resolveIdentity(req);
    if (identity.error) {
        const status = identity.error === 'identity_not_shared' || identity.error === 'invalid_session' ? 403 : 401;
        return res.status(status).json({ error: identity.error, message: identity.message });
    }
    if (!featureFlags.tipLine || !tipLineOpen()) {
        return res.status(409).json({ error: 'tip_closed', message: 'Too late - that perp has gone.' });
    }
    if (!dobInOverlayAlive(identity.userId)) return res.json({ handedOver: false });
    if (dobInHasGuessed(identity.userId)) {
        return res.status(409).json({ error: 'tip_dup', message: "You've had your go on this one." });
    }
    dobInArmed.set(identity.userId, Date.now());
    if (dobInArmed.size > 5000) dobInArmed.clear();
    res.json({ handedOver: true, message: 'Thank you, citizen! Now click on them on the stream before they get away.' });
});

app.post('/api/dob-in', queueIpLimit, (req, res) => {
    const identity = resolveIdentity(req);
    if (identity.error) {
        const status = identity.error === 'identity_not_shared' || identity.error === 'invalid_session' ? 403 : 401;
        return res.status(status).json({ error: identity.error, message: identity.message });
    }
    if (!featureFlags.tipLine) return res.status(403).json({ error: 'not_allowed' });
    const { walkId, x, y, vt } = req.body || {};
    const nx = Number(x), ny = Number(y), nvt = Number(vt);
    if (!isFinite(nx) || !isFinite(ny) || !isFinite(nvt) || nx < 0 || nx > 1 || ny < 0 || ny > 1) {
        return res.status(400).json({ error: 'bad_click' });
    }
    tipPrune();
    const ref = tipTargets.get(String(walkId || ''));
    if (!ref || !dobInWindowOpen()) {
        return res.status(409).json({ error: 'tip_closed', message: 'Too late - that perp has gone.' });
    }
    // the time the viewer saw can't be ahead of the real one, nor more than the max delay behind
    const realT = Date.now() - ref.startedAt;
    if (nvt > realT + 1500 || nvt < realT - DOBIN_MAX_DELAY_MS - 1500) {
        return res.status(400).json({ error: 'bad_time' });
    }
    if (dobInHasGuessed(identity.userId)) {
        return res.status(409).json({ error: 'tip_dup', message: "You've had your go on this one." });
    }
    if (!dobInIsArmed(identity.userId)) {
        return res.status(409).json({ error: 'not_armed', message: 'Press Call the tip line in the panel first.' });
    }
    if (queueUserOver(identity.userId)) {
        return res.status(429).json({ error: 'rate_limited', message: 'Slow down a little and try again in a moment.' });
    }
    const openNow = new Set();
    for (const t of tipTargets.values()) if (dobInTargetOpen(t)) openNow.add(t.walkId);
    dobInGuessed.set(identity.userId, openNow);
    if (dobInGuessed.size > 5000) dobInGuessed.clear();
    dobInArmed.delete(identity.userId);

    const clickAt = ref.startedAt + nvt;   // on the server's clock
    const px = nx * (perpTracks.stage ? perpTracks.stage.canvasW : 1920), py = ny * (perpTracks.stage ? perpTracks.stage.canvasH : 1080);
    let found = null, nearest = null;
    for (const t of tipTargets.values()) {
        if (!t.startedAt || Date.now() > t.until + DOBIN_MAX_DELAY_MS) continue;   // claimed ones too, so a late click on them says 'beaten to it'
        const tt = clickAt - t.startedAt;
        if (tt < -2000) continue;
        const check = t.kind === 'peek' ? peekHit(t, tt, px, py) : dobInHit(t.perp, tt, px, py, t.geom);
        if (check.offsetMs !== null && (nearest === null || Math.abs(check.offsetMs) < Math.abs(nearest))) nearest = check.offsetMs;
        if (check.hit) {
            // prefer a perp that's still up for grabs over one somebody's already dobbed in
            const free = t.multi ? !(t.callers && t.callers.has(identity.userId)) : !t.claimedBy;
            if (!found || (free && !found.free)) found = { t, check, free };
        }
    }
    console.log('Dob-in: ' + (found ? 'HIT ' + found.t.perp + ' (' + found.t.kind + ')' : 'miss') + ' targets=' + openNow.size + ' offset=' + (found ? found.check.offsetMs : nearest));
    if (!found) {
        // Nobody there - Streamer.bot (Tip Line - Dob In Miss) cubes them for wasting Judges' time.
        if (pendingActions.length < MAX_PENDING_ACTIONS) {
            pendingActions.push({ id: nextActionId++, userId: identity.userId, type: 'dobInMiss',
                payload: { walkId: ref.walkId }, queuedAt: new Date().toISOString() });
        }
        return res.json({ hit: false, offsetMs: nearest, message: "There's nobody where you pointed, citizen! You're cubed for wasting Judges' time." });
    }

    // A hit counts as a tip-line call for THAT perp - same rules as POST /api/queue-action tipLineCall.
    const t = found.t;
    if (t.multi) {
        if (!t.callers) t.callers = new Set();
        if (t.callers.has(identity.userId)) return res.status(409).json({ error: 'tip_dup', hit: true, message: "You've already called this one in." });
        t.callers.add(identity.userId);
    } else {
        if (t.claimedBy) return res.status(409).json({ error: 'tip_taken', hit: true, message: 'Good eye - but someone beat you to it!' });
        t.claimedBy = identity.userId;
    }
    if (pendingActions.length >= MAX_PENDING_ACTIONS) {
        return res.status(503).json({ error: 'queue_full', message: 'The game is busy - try again shortly.' });
    }
    pendingActions.push({ id: nextActionId++, userId: identity.userId, type: 'tipLineCall',
        payload: { walkId: t.walkId, via: 'dobIn' }, queuedAt: new Date().toISOString() });
    res.json({ hit: true, offsetMs: found.check.offsetMs, message: 'Got them! The Judges are on their way.' });
});

// ============================
// CREW BOARD (added 2026-12-26, Big Heist rework step 1) - one shared picture of the current Big
// Heist for the video overlay and the panel: every task, who's on it, its item, how tough it
// looks for this crew (the game's words, never a number), and what's still missing.
// Streamer.bot builds the raw board (Big Heist - Push Crew Board) from ActiveBigHeist /
// ActiveBigHeistState and pushes it here; viewers read it with GET /api/crew-board and click to
// take or leave a task (queued to Streamer.bot as the existing joinCrew / joinTask /
// unassignTask / useItem panel actions, so Task Assignment and Use Item still decide everything).
// Names and mugshots come from each player's own pushed data (store), and viewer ids never leave
// the server - each viewer just sees isMe on their own entries.
// ============================
let crewBoard = null;                    // the last push, as sent (userIds kept server-side only)
const crewBoardPending = new Map();      // taskKey -> Map(userId -> claimedAt): clicks not confirmed by a push yet
const CREW_PENDING_MS = 20000;
const CREW_PHASES = ['crewing', 'rpg', 'final', 'locked', 'running'];
const CREW_CLAIM_PHASES = ['crewing', 'rpg', 'final'];
const ODDS_WORDS = ['Easy', 'Routine', '50:50', 'Hard', 'Difficult', 'Herculean', 'Near Impossible'];
const ROLE_NEED = { Safecracking: 'a safecracker', Hacker: 'a hacker', Driver: 'a driver', Forger: 'a forger', Acrobatics: 'an acrobat',
    Muscle: 'some muscle', Medic: 'a medic', Mastermind: 'a mastermind', Disguise: 'a master of disguise', Bluff: 'a smooth talker',
    Surveillance: 'a lookout', Demolitions: 'a demolitions expert', SmallWeapons: 'a shooter', Pickpocket: 'a pickpocket', Negotiator: 'a negotiator' };
const ROBBERY_FOR_CATEGORY = { Tool: 'tools', Tech: 'tech', Weapon: 'weapons', Vehicle: 'vehicle', Explosive: 'explosives', Consumable: 'consumables', Gear: 'gear' };

function crewStr(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
function crewHumanize(s) { return String(s || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()); }

// The Heist Layout Builder's layout (2026-12-26): where each task tile, its map spot and its item
// sit, as fractions of the 1440x1080 map, plus the map file and an overall size. The panel draws
// the task map from it.
function cleanLayout(l) {
    if (!l || typeof l !== 'object') return null;
    const pt = (a) => Array.isArray(a) && a.length === 2 && a.every(n => Number.isFinite(Number(n))) ? [Math.max(-0.5, Math.min(1.5, Number(a[0]))), Math.max(-0.5, Math.min(1.5, Number(a[1])))] : null;
    const tasks = {};
    if (l.tasks && typeof l.tasks === 'object') {
        for (const k of Object.keys(l.tasks).slice(0, 12)) {
            const t = l.tasks[k] || {};
            const card = pt(t.card), spot = pt(t.spot);
            if (!card || !spot) continue;
            tasks[crewStr(k, 60)] = { label: crewStr(t.label, 60), card, spot, item: pt(t.item) };
        }
    }
    const v = l.vehicle && typeof l.vehicle === 'object' && pt(l.vehicle.card) ? { type: crewStr(l.vehicle.type, 40), card: pt(l.vehicle.card) } : null;
    const scale = Number(l.scale);
    return { map: crewStr(l.map, 120), scale: Number.isFinite(scale) && scale > 0.3 && scale < 2 ? scale : 1, tasks, vehicle: v };
}

function cleanCrewBoard(b) {
    if (!b || typeof b !== 'object' || !b.active) return null;
    const ids = (arr) => Array.isArray(arr) ? arr.map(x => crewStr(String(x), 40)).filter(Boolean).slice(0, 12) : [];
    const who = (o) => (o && typeof o === 'object' && o.userId) ? { userId: crewStr(String(o.userId), 40), item: crewStr(o.item, 60) } : null;
    const tasks = Array.isArray(b.tasks) ? b.tasks.slice(0, 12).map((t, i) => ({
        taskKey: crewStr(t.taskKey, 60),
        order: Number(t.order) || i + 1,
        label: crewStr(t.label, 60),
        description: crewStr(t.description, 300),
        role: crewStr(t.role, 30) || 'ANY',
        makeOrBreak: !!t.makeOrBreak,
        crewNeeded: Number.isFinite(Number(t.crewNeeded)) ? Number(t.crewNeeded) : 1,   // -1 = any number
        members: ids(t.members),
        skillMatch: ids(t.skillMatch),           // members who have the task's skill
        requiredItem: t.requiredItem ? crewStr(t.requiredItem, 60) : null,
        requiredBy: who(t.requiredBy),           // who committed the required item
        bonusBy: who(t.bonusBy),                 // an optional bonus item, if any
        odds: ODDS_WORDS.includes(t.odds) ? t.odds : null,
        need: Number.isFinite(Number(t.need)) ? Math.round(Number(t.need)) : null,   // (2026-12-28) roll needed after skill/items, for a smooth bar
        result: ['success', 'fail', 'rolling'].includes(t.result) ? t.result : null
    })).filter(t => t.taskKey) : [];
    return {
        active: true,
        phase: CREW_PHASES.includes(b.phase) ? b.phase : 'crewing',
        heistKey: crewStr(b.heistKey, 60),
        heistName: crewStr(b.heistName, 80),
        location: crewStr(b.location, 120),
        description: crewStr(b.description, 600),
        reward: Number(b.reward) || 0,
        tier: Number(b.tier) || 0,
        crewName: crewStr(b.crewName, 80),
        finalEndsAt: Number(b.finalEndsAt) || 0,          // ms epoch - the shrinking bar empties then
        finalStartedAt: Number(b.finalStartedAt) || 0,
        requiredVehicle: b.requiredVehicle ? crewStr(b.requiredVehicle, 60) : null,
        getawayBy: who(b.getawayBy),
        crew: ids(b.crew),                                 // everyone in the heist crew
        wallySquad: !!b.wallySquad,                        // feature switch - off for launch
        layout: cleanLayout(b.layout),
        tasks,
        updatedAt: Date.now()
    };
}

app.post('/api/push-crew-board', (req, res) => {
    if (!secretOk(req.headers['x-push-secret'], PUSH_SECRET)) return res.status(401).json({ error: 'Invalid push secret' });
    crewBoard = cleanCrewBoard(req.body);
    // a push is the truth: drop pending clicks it now shows, and any that are too old
    const now = Date.now();
    for (const [taskKey, m] of crewBoardPending) {
        const t = crewBoard && crewBoard.tasks.find(x => x.taskKey === taskKey);
        for (const [uid, at] of m) if (now - at > CREW_PENDING_MS || (t && t.members.includes(uid))) m.delete(uid);
        if (!m.size) crewBoardPending.delete(taskKey);
    }
    if (!crewBoard) crewBoardPending.clear();
    res.json({ ok: true });
});

// (2026-12-29) playing a crew character (Quin/Flink, or their stand-ins): show the character's name and picture
const CREW_CHARS = ['Quin', 'Flink'];
function crewChar(p) {
    const n = (p.perpIsPlaying && !p.perpPlayingAnonymous && p.assignedPerpName) ? p.assignedPerpName
        : p.standInId ? String(p.assignedPerpName || p.name || '').replace(/ 2$/, '') : '';
    return CREW_CHARS.includes(n) ? n : null;
}
// (2026-12-29) a stand-in (e.g. 763915377B) is pushed under the real viewer's id while they're acting it
const crewStandInSeen = {};
function crewStore(uid) {
    if (store[uid]) return store[uid];
    for (const k in store) if (store[k] && store[k].standInId === uid) return store[k];
    return crewStandInSeen[uid] || null;
}
function crewMugFileExists(id) {
    try {
        const fs = require('fs'), path = require('path');
        return [path.join(__dirname, '..', 'mugshots', id + '.png'), path.join(__dirname, 'mugshots', id + '.png')].some(f => fs.existsSync(f));
    } catch (e) { return false; }
}
function crewPerson(uid, meId) {
    const p = crewStore(uid) || {};
    const hasShot = !!(p.mugshotHash || (p.mugshotVersion && p.mugshotVersion !== '0'));
    const cc = crewChar(p);
    if (cc) {
        // stand-ins use their own mugshot (e.g. mugshots/203704023B.png); the real player keeps theirs; else the character's panel picture
        const MUGS = 'https://grumpybattersby.github.io/big-heist-extension/mugshots/';
        const pic = (p.standInId && crewMugFileExists(p.standInId)) ? MUGS + encodeURIComponent(p.standInId) + '.png'
            : hasShot ? MUGS + encodeURIComponent(uid) + '.png?v=' + encodeURIComponent(p.mugshotVersion || '0')
            : 'https://grumpybattersby.github.io/big-heist-extension/crew-characters/' + encodeURIComponent(cc + ' Panel Image') + '.png';
        return { name: cc, mugshot: pic, isMe: !!meId && uid === meId };
    }
    return {
        name: p.name || 'A perp',
        mugshot: hasShot ? 'https://grumpybattersby.github.io/big-heist-extension/mugshots/' + encodeURIComponent(uid) + '.png?v=' + encodeURIComponent(p.mugshotVersion || '0') : null,
        isMe: !!meId && uid === meId
    };
}
function crewHasMugshot(uid) {
    const p = crewStore(uid);
    if (p && crewChar(p)) return true;
    return !!(p && (p.mugshotHash || (p.mugshotVersion && p.mugshotVersion !== '0')));
}
function crewOwns(uid, baseItem) {
    const inv = (store[uid] && store[uid].inventory) || {};
    return Object.keys(inv).some(k => inv[k] > 0 && (k === baseItem || k.split('_')[0] === baseItem || k.startsWith(baseItem + '_')));
}
// "No Safe Cracking Kit yet - rob the Robotics Toolshop" (or the kind of job, when this block has none)
function crewItemHint(item) {
    const cat = itemCatalog && itemCatalog[item] && itemCatalog[item].category;
    const robCat = ROBBERY_FOR_CATEGORY[cat];
    const place = robCat && currentBlockData.locations && currentBlockData.locations[robCat];
    const name = crewHumanize(item);
    if (place) return 'No ' + name + ' yet - rob the ' + place + ', or try Jean\'s.';
    if (robCat) return 'No ' + name + ' yet - try a ' + robCat + ' job when the team moves on, or Jean\'s.';
    return 'No ' + name + ' yet - try Jean\'s.';
}

function crewBoardView(meId) {
    if (!crewBoard) return { active: false };
    const b = crewBoard, now = Date.now();
    const tasks = b.tasks.slice().sort((x, y) => x.order - y.order).map(t => {
        const pend = crewBoardPending.get(t.taskKey);
        const pendingIds = pend ? [...pend.keys()].filter(u => !t.members.includes(u)) : [];
        const filled = t.members.length + pendingIds.length;
        const missing = [];
        if (t.crewNeeded !== -1 && filled < t.crewNeeded) missing.push('Needs ' + (ROLE_NEED[t.role] || 'someone'));
        if (t.requiredItem && !t.requiredBy) missing.push(crewItemHint(t.requiredItem));
        return {
            taskKey: t.taskKey,
            label: t.label || crewHumanize(t.taskKey),
            description: t.description,
            role: t.role,
            makeOrBreak: t.makeOrBreak,
            crewNeeded: t.crewNeeded,
            crewFilled: filled,
            full: t.crewNeeded !== -1 && filled >= t.crewNeeded,
            members: t.members.map(u => Object.assign(crewPerson(u, meId), { skillMatch: t.skillMatch.includes(u) }))
                .concat(pendingIds.map(u => Object.assign(crewPerson(u, meId), { pending: true }))),
            item: t.requiredItem ? { name: t.requiredItem, label: crewHumanize(t.requiredItem), filled: !!t.requiredBy,
                byName: t.requiredBy ? crewPerson(t.requiredBy.userId, meId).name : null, byMe: !!(t.requiredBy && t.requiredBy.userId === meId),
                iOwn: !!meId && !t.requiredBy && crewOwns(meId, t.requiredItem) } : null,
            odds: t.odds,
            need: t.need,
            result: t.result,
            missing
        };
    });
    const ready = tasks.filter(t => !t.missing.length).length;
    const view = {
        active: true, now, phase: b.phase,
        heistKey: b.heistKey, heistName: b.heistName, location: b.location, description: b.description,
        reward: b.reward, tier: b.tier, crewName: b.crewName,
        finalStartedAt: b.finalStartedAt, finalEndsAt: b.finalEndsAt,
        getaway: { required: b.requiredVehicle, requiredLabel: b.requiredVehicle ? crewHumanize(b.requiredVehicle) : null,
            filled: !!b.getawayBy, item: b.getawayBy ? crewHumanize(b.getawayBy.item) : null,
            byName: b.getawayBy ? crewPerson(b.getawayBy.userId, meId).name : null, byMe: !!(b.getawayBy && b.getawayBy.userId === meId),
            missing: b.requiredVehicle && !b.getawayBy ? crewItemHint(b.requiredVehicle) : null },
        tasksReady: ready, tasksTotal: tasks.length,
        canClaim: CREW_CLAIM_PHASES.includes(b.phase),
        layout: b.layout || null,
        tasks
    };
    if (meId) {
        view.me = { hasMugshot: crewHasMugshot(meId), inCrew: b.crew.includes(meId),
            myTasks: tasks.filter(t => t.members.some(m => m.isMe)).map(t => t.taskKey) };
    }
    return view;
}

// (2026-12-28) PRESENCE: how many viewers have the extension open right now. Every overlay polls
// /api/crew-board and /api/my-data every few seconds, so a viewer seen in the last 60 s has it open.
// Counted by Twitch's opaque viewer id (works even if they haven't shared their identity); Matt's
// own test page and the broadcaster aren't counted. Streamer.bot reads the number from /api/presence.
const presenceSeen = new Map();   // opaque id -> last seen ms
function notePresence(req) {
    try {
        if (req.headers['x-test-panel']) return;
        const h = req.headers['authorization'];
        if (!h || !h.startsWith('Bearer ')) return;
        const tok = h.substring(7);
        let d = null;
        try { d = jwt.verify(tok, Buffer.from(EXT_SECRET, 'base64'), { algorithms: ['HS256'] }); }
        catch (e) { if (process.env.EXT_SECRET_DOBIN) { try { d = jwt.verify(tok, Buffer.from(process.env.EXT_SECRET_DOBIN, 'base64'), { algorithms: ['HS256'] }); } catch (e2) { d = null; } } }
        if (!d || d.role === 'broadcaster') return;
        const id = String(d.opaque_user_id || d.user_id || '');
        if (!id) return;
        presenceSeen.set(id, Date.now());
        if (presenceSeen.size > 5000) for (const [k, t] of presenceSeen) if (Date.now() - t > 120000) presenceSeen.delete(k);
    } catch (e) { }
}
function presenceCount(windowMs) {
    const now = Date.now(); let n = 0, named = 0;
    for (const [k, t] of presenceSeen) if (now - t <= windowMs) { n++; if (!k.startsWith('A')) named++; }
    return { open: n, loggedIn: named };
}
app.get('/api/presence', (req, res) => {
    if (!secretOk(req.headers['x-push-secret'], PUSH_SECRET)) return res.status(401).json({ error: 'unauthorized' });
    res.set('Cache-Control', 'no-store');
    res.json(Object.assign({ windowSeconds: 60 }, presenceCount(60000)));
});

app.get('/api/crew-board', viewerReadLimit, (req, res) => {
    notePresence(req);
    res.set('Cache-Control', 'no-store');
    let meId = null;
    if (req.headers['authorization']) {
        const identity = resolveIdentity(req);
        if (!identity.error) meId = identity.userId;
    }
    res.json(crewBoardView(meId));
});

function crewQueue(uid, type, payload, platform) {
    if (pendingActions.length >= MAX_PENDING_ACTIONS) return false;
    pendingActions.push({ id: nextActionId++, userId: uid, type, payload: payload || {}, queuedAt: new Date().toISOString() });
    return true;
}
function crewAuth(req, res) {
    const identity = resolveIdentity(req);
    if (identity.error) {
        const status = identity.error === 'identity_not_shared' || identity.error === 'invalid_session' ? 403 : 401;
        res.status(status).json({ error: identity.error, message: identity.message });
        return null;
    }
    if (!featureFlags.bigHeist) { res.status(403).json({ error: 'not_allowed', message: 'The Big Heist is switched off right now.' }); return null; }
    if (!crewBoard) { res.status(409).json({ error: 'no_heist', message: 'No Big Heist is being planned right now.' }); return null; }
    if (!CREW_CLAIM_PHASES.includes(crewBoard.phase)) { res.status(409).json({ error: 'locked', message: 'Too late - the crew is locked in.' }); return null; }
    if (queueUserOver(identity.userId)) { res.status(429).json({ error: 'rate_limited', message: 'Slow down a little and try again in a moment.' }); return null; }
    return identity;
}

// Take a task: "I'll do that". Needs a mugshot first (Heist - Pick Mugshot). Joins the crew too if
// needed. The first click wins a slot - a click that would overfill the task is refused here, and
// Task Assignment checks again in Streamer.bot.
app.post('/api/crew-board/claim', queueIpLimit, (req, res) => {
    const identity = crewAuth(req, res); if (!identity) return;
    const uid = identity.userId;
    const taskKey = crewStr((req.body || {}).taskKey, 60);
    const t = crewBoard.tasks.find(x => x.taskKey === taskKey);
    if (!t) return res.status(400).json({ error: 'bad_task' });
    if (!crewHasMugshot(uid)) return res.status(409).json({ error: 'needs_mugshot', message: 'Get your mugshot taken first - then you can join the job.' });
    const pend = crewBoardPending.get(taskKey) || new Map();
    if (t.members.includes(uid) || pend.has(uid)) return res.json({ ok: true, already: true });
    const filled = t.members.length + [...pend.keys()].filter(u => !t.members.includes(u)).length;
    if (t.crewNeeded !== -1 && filled >= t.crewNeeded) return res.status(409).json({ error: 'task_full', message: 'Someone beat you to it - that one\'s full.' });
    if (!crewBoard.crew.includes(uid) && !crewQueue(uid, 'joinCrew', {}, identity.platform)) return res.status(503).json({ error: 'queue_full', message: 'The game is busy - try again shortly.' });
    if (!crewQueue(uid, 'joinTask', { taskKey }, identity.platform)) return res.status(503).json({ error: 'queue_full', message: 'The game is busy - try again shortly.' });
    pend.set(uid, Date.now()); crewBoardPending.set(taskKey, pend);
    res.json({ ok: true, message: 'You\'re on it.' });
});

app.post('/api/crew-board/leave', queueIpLimit, (req, res) => {
    const identity = crewAuth(req, res); if (!identity) return;
    const uid = identity.userId;
    const taskKey = crewStr((req.body || {}).taskKey, 60);
    const t = crewBoard.tasks.find(x => x.taskKey === taskKey);
    if (!t) return res.status(400).json({ error: 'bad_task' });
    const pend = crewBoardPending.get(taskKey);
    if (pend) pend.delete(uid);
    if (!t.members.includes(uid)) return res.json({ ok: true });
    if (!crewQueue(uid, 'unassignTask', { taskKey }, identity.platform)) return res.status(503).json({ error: 'queue_full', message: 'The game is busy - try again shortly.' });
    res.json({ ok: true, message: 'You\'ve stepped off that one.' });
});

// Put your own item on a task (or the getaway) - the same "<item> for <task>" Use Item takes from the panel.
app.post('/api/crew-board/give-item', queueIpLimit, (req, res) => {
    const identity = crewAuth(req, res); if (!identity) return;
    const uid = identity.userId;
    const target = crewStr((req.body || {}).taskKey, 60);
    let item = null;
    if (target === 'getaway') item = crewStr((req.body || {}).item, 60) || crewBoard.requiredVehicle;
    else { const t = crewBoard.tasks.find(x => x.taskKey === target); if (!t) return res.status(400).json({ error: 'bad_task' }); item = t.requiredItem; }
    if (!item) return res.status(400).json({ error: 'no_item' });
    if (!crewOwns(uid, item)) return res.status(409).json({ error: 'not_owned', message: 'You haven\'t got a ' + crewHumanize(item) + '.' });
    if (!crewQueue(uid, 'useItem', { itemForDestination: item + ' for ' + target }, identity.platform)) return res.status(503).json({ error: 'queue_full', message: 'The game is busy - try again shortly.' });
    res.json({ ok: true, message: crewHumanize(item) + ' handed over.' });
});

// ============================
// FEATURE FLAGS - lets the streamer hold a panel feature back after it's already been coded and
// deployed, then reveal it on stream whenever they're actually ready, instead of it just
// appearing for every viewer the moment new panel code goes live. Same GLOBAL-state pattern as
// blockWar/heistVote above (one shared set of flags, not per-viewer). Toggled from Streamer.bot
// via "Big Heist - Toggle Feature" (one Stream Deck button per feature, each bound with its own
// preset "feature" argument) - that action reads the CURRENT flags from the GET endpoint below
// before flipping, so it can never drift out of sync with what's actually live here.
//
// Defaults reflect what's already been live for a while (itemGlossary, robbery, pickpocket,
// bigHeist, juansEmporium - all default ON, preserving existing behavior) vs what's brand new
// (achievements - defaults OFF until deliberately turned on). A missing/unknown key defaults to
// OFF everywhere it's checked, both here and on the panel side, so a future feature added without
// updating this default object still starts hidden rather than accidentally-on. Toggle any of
// these off (e.g. at the start of a fresh season) to hold that crime/feature back until you're
// ready to introduce it on stream, same mechanism either way.
// ============================
let featureFlags = {
    itemGlossary: true,
    achievements: false,
    robbery: true,
    pickpocket: true,
    bigHeist: true,
    juansEmporium: true,
    graffiti: true,
    trade: true,
    layLow: true,
    // Wally Squad (the Big Heist informant/social-deduction game) - defaults OFF, per the
    // streamer's request, until there's a big enough crowd watching to make it worth running.
    // Toggle via Big Heist - Toggle Feature same as every other flag here.
    wallySquad: false,
    // The Judge M.A.C. Search box on the Judge Home Screen - defaults ON since it's already live
    // and working. Added 2026-08-18 per the user's ask to gate it with "the usual switch
    // function" - toggle via Big Heist - Toggle Feature same as every other flag here.
    macSearch: true,
    // The players' Crime Board (button under the panel, players and the GM only) - added
    // 2026-10-30, defaults ON. Toggle via Big Heist - Toggle Feature same as every other flag here.
    crimeBoard: true,
    // Tip line (perp walkers on Crime Corner) - added 2026-12-19, defaults ON.
    tipLine: true
};

app.post('/api/push-feature-flags', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }
    const { flags } = req.body;
    if (flags && typeof flags === 'object') {
        featureFlags = Object.assign({}, featureFlags, flags);
    }
    res.json({ success: true, featureFlags });
});

app.get('/api/feature-flags', (req, res) => {
    // Public, no auth needed - same "display-only reference data" trust level as item-catalog.
    // Also read by Big Heist - Toggle Feature itself, to fetch the current live value right
    // before flipping it (rather than trusting a possibly-stale local copy).
    res.set('Cache-Control', 'no-store');
    res.json({ featureFlags });
});

// ============================
// PUSH DATA - called by Streamer.bot whenever a perp's inventory or skills change
// ============================
app.post('/api/push-data', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const { userId, name, points, kudos, inventory, skills, lastCrime, crimeStatus, cubeReleaseAt, achievements, pendingMugshotPick, candidateHashes, candidatePool, profileImageUrl, mugshotVersion, mugshotHash, panelOverride, pickpocketedTargets, isTestAccount, pickpocketNotice, shopBannedUntil, offendedBannedUntil, personalHeat, showHeat, isLayingLow, heatReducingItems, robberyAttemptsRemaining, bigHeist, pendingItemMove, pendingBagmanChoice, bagmanResultNotice, mugshotPickError, heistRunning, assignedJudgeName, judgeIsPlaying, isWatchingJudge, assignedPerpName, perpIsPlaying, isJudgeAccount, judgePlayingAsPerp, isPerpAccount, perpPlayingAnonymous, perpCharacterName, standInId } = req.body;

    if (!userId) {
        return res.status(400).json({ error: 'userId is required' });
    }

    store[userId] = {
        name: name || userId,
        points: points || 0,
        // Reputation earned from Robbery/Big Heist/Graffiti - see Big Heist - Sync To Extension
        // for where this is read from the player's persisted var and pushed here. This field was
        // missing from both the push-data destructure above and the my-data response below when
        // the Kudos feature was first built, which is why it always showed 0 on the panel
        // regardless of what Streamer.bot actually had recorded server-side.
        kudos: kudos || 0,
        inventory: inventory || {},
        skills: skills || {},
        lastCrime: lastCrime || '',
        crimeStatus: crimeStatus || 'CITIZEN',
        // Unix seconds, or null if not currently jailed - lets the frontend render a live
        // ticking countdown client-side instead of relying on a frozen crimeStatus string.
        cubeReleaseAt: cubeReleaseAt || null,
        achievements: achievements || [],
        pendingMugshotPick: !!pendingMugshotPick,
        // Ground-truth SHA-256 hashes of each candidate's actual file bytes, computed by
        // Become Perp at upload time - lets the panel verify a fetched image is genuinely
        // correct rather than trusting a bare 200 OK from GitHub Pages, whose CDN can serve
        // stale-but-successful responses for a while after a real upload/delete.
        candidateHashes: candidateHashes || [],
        // (2026-12-27) the 3 faces as pool pictures, e.g. ["Male/11", ...] - they're already on Pages under pool/, so they show at once
        candidatePool: candidatePool || [],
        profileImageUrl: profileImageUrl || '',
        mugshotVersion: mugshotVersion || '0',
        // Same ground-truth verification, but for the final claimed mugshot - computed by
        // Pick Mugshot at claim time.
        mugshotHash: mugshotHash || '',
        // Temporary panel takeover set by Juan's Emporium (shop browsing, finders-fee/haggle,
        // item info) - the frontend shows this instead of the normal character sheet while it's
        // present; Sync To Extension only ever sends a non-null value if it hasn't expired yet.
        panelOverride: panelOverride || null,
        pickpocketedTargets: pickpocketedTargets || [],
        isTestAccount: !!isTestAccount,
        pickpocketNotice: pickpocketNotice || null,
        bagmanResultNotice: bagmanResultNotice || null,
        mugshotPickError: mugshotPickError || null,
        heistRunning: !!heistRunning,
        shopBannedUntil: shopBannedUntil || 0,
        offendedBannedUntil: offendedBannedUntil || 0,
        personalHeat: personalHeat || 0,
        showHeat: showHeat || 0,
        isLayingLow: !!isLayingLow,
        robberyAttemptsRemaining: typeof robberyAttemptsRemaining === 'number' ? robberyAttemptsRemaining : 999,
        bigHeist: bigHeist || null,
        pendingItemMove: pendingItemMove || null,
        pendingBagmanChoice: pendingBagmanChoice || null,
        // Map of owned inventory key -> heat reduction amount, for items that can be burned for
        // a personal+show-wide heat drop (Disguise/EMP/SmokeBomb) - computed server-side by Sync
        // To Extension so the panel doesn't need the full item catalog just to show this list.
        heatReducingItems: heatReducingItems || {},
        // Dedicated Judge Home Screen fields - assignedJudgeName is null unless the streamer has
        // linked this account to a Judge character (Big Heist - Assign Judge flow); judgeIsPlaying
        // is only ever true when that character's OBS source is currently visible, computed fresh
        // by Sync To Extension on every push.
        assignedJudgeName: assignedJudgeName || null,
        judgeIsPlaying: !!judgeIsPlaying,
        // True for a registered Judges-group member who ISN'T the one currently playing - still
        // gets the Judge-styled panel, just not a specific character's portrait.
        isWatchingJudge: !!isWatchingJudge,
        // Same idea, for the criminal side of the RPG (Quin, Flink).
        assignedPerpName: assignedPerpName || null,
        perpIsPlaying: !!perpIsPlaying,
        // (2026-12-28) Sync To Extension already sends these, they just weren't kept - needed for the
        // "Play as a Perp" / "Back to Judge duty" and crew "Play as an ordinary perp" / "Back to Quin" switches.
        isJudgeAccount: !!isJudgeAccount,
        judgePlayingAsPerp: !!judgePlayingAsPerp,
        isPerpAccount: !!isPerpAccount,
        perpPlayingAnonymous: !!perpPlayingAnonymous,
        perpCharacterName: perpCharacterName || null,
        standInId: standInId || null,
        updatedAt: new Date().toISOString()
    };
    // (2026-12-29) keep the stand-in's last details so the heist board still knows it after the viewer goes back to themselves
    if (standInId) crewStandInSeen[standInId] = Object.assign({}, store[userId]);

    saveStore();

    res.json({ success: true });
});

// ============================
// DELETE DATA - called when a perp's status is reset (e.g. Debug - Remove Perp Status),
// so the panel doesn't keep showing stale data for someone who's no longer a perp
// ============================
// (2026-12-27) restart recovery - see the my-data not-found branch
let removedSinceBoot = {}, resyncAskedAt = {};

app.post('/api/delete-data', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const { userId } = req.body;
    if (!userId) {
        return res.status(400).json({ error: 'userId is required' });
    }

    delete store[userId];
    saveStore();
    removedSinceBoot[userId] = Date.now();

    res.json({ success: true });
});

// ============================
// YOUTUBE PANEL LINK - one-time code flow, no Google Sign-In needed. The standalone panel
// (opened outside Twitch, since Extensions can't run on YouTube) has no automatic identity
// the way the Twitch Extension iframe gets one for free. Instead: the panel asks for a code,
// the viewer types "!link <code>" in YouTube chat, and Streamer.bot - which already knows
// their real YouTube identity because that's how chat messages arrive - confirms the claim
// here. The panel then holds a session token proving it's genuinely that viewer, same end
// result as Twitch's JWT handoff, just carried over chat instead of an iframe.
// ============================
const LINK_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes to actually type the code in chat
let youtubeLinkSessions = {}; // sessionToken -> { code, claimed, userId, name, createdAt }

function pruneExpiredLinkSessions() {
    const now = Date.now();
    for (const token of Object.keys(youtubeLinkSessions)) {
        const session = youtubeLinkSessions[token];
        // Keep claimed sessions around indefinitely (they back the panel's ongoing identity,
        // same as a Twitch JWT would for as long as that tab stays open) - only prune ones that
        // never got claimed within the window, so a stale code can't be claimed later.
        if (!session.claimed && (now - session.createdAt) > LINK_CODE_TTL_MS) {
            delete youtubeLinkSessions[token];
        }
    }
}

// Called by the standalone panel on first load (or whenever it has no stored session yet) -
// no auth needed here, this just hands out a fresh code to display. Worst case if abused is a
// pile of harmless unclaimed codes - nothing sensitive is exposed by generating one.
app.post('/api/youtube-link/start', linkStartLimit, (req, res) => {
    pruneExpiredLinkSessions();

    const sessionToken = crypto.randomBytes(24).toString('hex');
    // 6 digits (bumped from 4, 2026-07-31) - still short enough to type in a chat message under
    // pressure, but a million-code space instead of ten thousand makes a leaked/visible code far
    // harder for anyone else to blind-guess within the TTL window. Re-rolled below if it collides
    // with another still-pending (unclaimed) code, so two viewers loading the panel around the
    // same moment can never end up with the same code live at once - whoever typed !link first
    // would otherwise risk claiming the wrong person's session.
    const pendingCodes = new Set(
        Object.values(youtubeLinkSessions).filter(s => !s.claimed).map(s => s.code)
    );
    let code = String(crypto.randomInt(100000, 1000000));
    let rerolls = 0;
    while (pendingCodes.has(code) && rerolls < 20) {
        code = String(crypto.randomInt(100000, 1000000));
        rerolls++;
    }

    youtubeLinkSessions[sessionToken] = {
        code,
        claimed: false,
        userId: null,
        name: null,
        createdAt: Date.now()
    };

    res.json({ sessionToken, code, expiresInSeconds: LINK_CODE_TTL_MS / 1000 });
});

// Called by Streamer.bot's new "Big Heist - YouTube Panel Link" action, bound to the
// "!link <code>" YouTube chat command - authenticated with the same push secret as every
// other Streamer.bot-only endpoint, since only Streamer.bot can vouch for a real YouTube
// chat identity.
app.post('/api/youtube-link/claim', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const { code, youtubeUserId, youtubeUserName } = req.body;
    if (!code || !youtubeUserId) {
        return res.status(400).json({ error: 'code and youtubeUserId are required' });
    }

    pruneExpiredLinkSessions();

    const match = Object.values(youtubeLinkSessions).find(s => s.code === code && !s.claimed);
    if (!match) {
        return res.status(404).json({ error: 'No pending link request with that code (it may have expired - refresh the panel page for a new one)' });
    }

    match.claimed = true;
    match.userId = youtubeUserId;
    match.name = youtubeUserName || youtubeUserId;

    res.json({ success: true });
});

// Called by the standalone panel, polling every couple of seconds after it shows a code,
// until this comes back claimed - at which point the panel stores the sessionToken and
// starts using it for every subsequent request, same role a Twitch JWT plays.
app.get('/api/youtube-link/status', viewerReadLimit, (req, res) => {
    res.set('Cache-Control', 'no-store');

    const sessionToken = req.query.sessionToken;
    const session = sessionToken ? youtubeLinkSessions[sessionToken] : null;

    if (!session) {
        return res.status(404).json({ error: 'Unknown or expired session - request a new code' });
    }

    if (!session.claimed) {
        return res.json({ claimed: false });
    }

    res.json({ claimed: true, userId: session.userId, name: session.name });
});

// ============================
// IDENTITY RESOLUTION - shared by /api/my-data and /api/queue-action. Twitch viewers prove
// identity via the signed JWT the Extension SDK hands them automatically. YouTube viewers
// (no Extension, no JWT) instead prove it via the link-code session token from the flow
// above. Either one resolves to a real userId that Streamer.bot also uses when pushing data,
// so downstream code never needs to care which path got it there.
// ============================
function resolveIdentity(req) {
    // TEST KEY (added 2026-12-28): lets Matt's OBS test page (heist_board_test.html) use his own
    // real sheet without going live, since a page in OBS has no Twitch login. Only works when both
    // TEST_PANEL_SECRET (at least 24 characters) and TEST_PANEL_USER_ID are set on Render; remove
    // either setting to switch it off. Anyone holding the key acts as that one user, so keep it private.
    const testKey = req.headers['x-test-panel'];
    if (testKey && process.env.TEST_PANEL_SECRET && process.env.TEST_PANEL_USER_ID && process.env.TEST_PANEL_SECRET.length >= 24) {
        const a = Buffer.from(String(testKey)), b = Buffer.from(process.env.TEST_PANEL_SECRET);
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) return { userId: process.env.TEST_PANEL_USER_ID };
        return { error: 'invalid_token', message: 'Invalid test key' };
    }

    const ytSessionToken = req.headers['x-yt-session'];
    if (ytSessionToken) {
        const session = youtubeLinkSessions[ytSessionToken];
        if (!session || !session.claimed) {
            return { error: 'invalid_session', message: 'YouTube panel session not linked yet - type !link <code> in chat.' };
        }
        return { userId: session.userId };
    }

    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { error: 'missing_auth', message: 'Missing authorization token' };
    }

    const token = authHeader.substring(7);
    let decoded;
    try {
        decoded = jwt.verify(token, Buffer.from(EXT_SECRET, 'base64'), { algorithms: ['HS256'] });
    } catch (err) {
        // DOB-IN (added 2026-12-25): the click-on-stream overlay is its own small extension
        // ("Big Heist Dob-In"), because Twitch only lets one extension sit in one slot. Its viewers'
        // logins are signed with that extension's secret, set on Render as EXT_SECRET_DOBIN.
        decoded = null;
        if (process.env.EXT_SECRET_DOBIN) {
            try { decoded = jwt.verify(token, Buffer.from(process.env.EXT_SECRET_DOBIN, 'base64'), { algorithms: ['HS256'] }); }
            catch (err2) { decoded = null; }
        }
        if (!decoded) return { error: 'invalid_token', message: 'Invalid or expired token' };
    }

    // decoded.user_id is only present if the viewer has granted "share your Twitch user ID"
    // permission to the Extension - without it we only get an opaque, per-extension ID that
    // won't match the real Twitch userId Streamer.bot uses, so we have to ask for it explicitly.
    if (!decoded.user_id) {
        return { error: 'identity_not_shared', message: 'Please share your Twitch identity with this Extension to see your inventory.' };
    }

    return { userId: decoded.user_id };
}

// ============================
// MY DATA - called by the Extension frontend (Twitch JWT) or the standalone YouTube panel
// (link-code session token) - see resolveIdentity() above for how either path is verified.
// ============================
app.get('/api/my-data', viewerReadLimit, (req, res) => {
    notePresence(req);
    // This endpoint is per-viewer and personalized - caching it (whether by the browser,
    // Twitch's CDN, or any proxy in between) would serve one viewer's data to another,
    // or stale data after an update. Always disallow caching here.
    res.set('Cache-Control', 'no-store');

    const identity = resolveIdentity(req);
    if (identity.error) {
        const status = identity.error === 'identity_not_shared' || identity.error === 'invalid_session' ? 403 : 401;
        return res.status(status).json({ error: identity.error, message: identity.message });
    }

    const perpData = store[identity.userId];
    // Included on EVERY /api/my-data response (found or not) - the panel checks this before
    // anything else and shows the Sector 21 advert/countdown screen whenever it's false,
    // regardless of found/not-found. See computeEffectiveLive() above.
    const live = computeEffectiveLive();

    if (!perpData) {
        // (2026-12-27) A Render restart or deploy wipes the store, so a viewer who already has
        // a perp comes back "not found" until Streamer.bot pushes them again. Ask Streamer.bot
        // (Process Panel Actions, "resync") to push this viewer now - at most once every 30 s per
        // viewer. Streamer.bot ignores it for anyone who isn't really a perp.
        const removed = !!removedSinceBoot[identity.userId];
        if (!removed && Date.now() - (resyncAskedAt[identity.userId] || 0) > 30000 && pendingActions.length < MAX_PENDING_ACTIONS) {
            resyncAskedAt[identity.userId] = Date.now();
            pendingActions.push({ id: nextActionId++, userId: identity.userId, type: 'resync', payload: {}, queuedAt: new Date().toISOString() });
        }
        return res.json({
            found: false,
            removed: removed,
            live: live,
            heistVote: heistVote,
            blockWar: blockWar,
            featureFlags: featureFlags,
            snitchLine: snitchLine,
            // Added so full-panel global-state takeovers (anything that needs to key off "am I
            // already accounted for") work for a viewer who hasn't run !becomeperp yet -
            // resolveIdentity() above already resolves a real userId regardless of found/not-found,
            // this just wasn't being surfaced in this branch before.
            userId: identity.userId,
            message: "No perp data found yet - have you run !becomeperp on stream?"
        });
    }

    res.json({
        found: true,
        live: live,
        heistVote: heistVote,
        blockWar: blockWar,
        featureFlags: featureFlags,
        snitchLine: snitchLine,
        userId: identity.userId,
        name: perpData.name,
        points: perpData.points || 0,
        kudos: perpData.kudos || 0,
        inventory: perpData.inventory,
        skills: perpData.skills,
        lastCrime: perpData.lastCrime,
        crimeStatus: perpData.crimeStatus,
        cubeReleaseAt: perpData.cubeReleaseAt || null,
        achievements: perpData.achievements,
        pendingMugshotPick: perpData.pendingMugshotPick || false,
        candidateHashes: perpData.candidateHashes || [],
        candidatePool: perpData.candidatePool || [],
        profileImageUrl: perpData.profileImageUrl || '',
        mugshotVersion: perpData.mugshotVersion || '0',
        mugshotHash: perpData.mugshotHash || '',
        panelOverride: perpData.panelOverride || null,
        pickpocketedTargets: perpData.pickpocketedTargets || [],
        isTestAccount: perpData.isTestAccount || false,
        pickpocketNotice: perpData.pickpocketNotice || null,
        bagmanResultNotice: perpData.bagmanResultNotice || null,
        mugshotPickError: perpData.mugshotPickError || null,
        heistRunning: !!perpData.heistRunning,
        shopBannedUntil: perpData.shopBannedUntil || 0,
        offendedBannedUntil: perpData.offendedBannedUntil || 0,
        personalHeat: perpData.personalHeat || 0,
        showHeat: perpData.showHeat || 0,
        isLayingLow: perpData.isLayingLow || false,
        robberyAttemptsRemaining: typeof perpData.robberyAttemptsRemaining === 'number' ? perpData.robberyAttemptsRemaining : 999,
        bigHeist: perpData.bigHeist || null,
        pendingItemMove: perpData.pendingItemMove || null,
        pendingBagmanChoice: perpData.pendingBagmanChoice || null,
        heatReducingItems: perpData.heatReducingItems || {},
        assignedJudgeName: perpData.assignedJudgeName || null,
        judgeIsPlaying: !!perpData.judgeIsPlaying,
        isWatchingJudge: !!perpData.isWatchingJudge,
        assignedPerpName: perpData.assignedPerpName || null,
        perpIsPlaying: !!perpData.perpIsPlaying,
        isJudgeAccount: !!perpData.isJudgeAccount,
        judgePlayingAsPerp: !!perpData.judgePlayingAsPerp,
        isPerpAccount: !!perpData.isPerpAccount,
        perpPlayingAnonymous: !!perpData.perpPlayingAnonymous,
        perpCharacterName: perpData.perpCharacterName || null,
        standInId: perpData.standInId || null,
        presentViewers: presentViewers,
        shopListing: shopListing,
        updatedAt: perpData.updatedAt
    });
});

// ============================
// PANEL ACTION QUEUE - lets the Extension panel trigger real Streamer.bot actions (buying an
// item, clearing the shop view, opening the shop) WITHOUT the player typing a chat command.
// Streamer.bot has no way to be "called into" directly (it runs on the streamer's own PC, not a
// public server), so this works as a queue instead: the panel POSTs an action here, and a new
// Streamer.bot action polls GET /api/pending-actions every few seconds (via a Timer trigger) to
// pick up and actually execute anything queued. This means a few seconds of delay between a
// click and it actually happening, but nothing needs to be exposed to the internet beyond this
// already-trusted backend.
// In-memory only (not persisted to the JSON backup file) - these are meant to be picked up
// within seconds, so surviving a restart isn't a concern the way the main perp store is.
// ============================
let pendingActions = [];
let nextActionId = 1;

// ============================
// PRESENT VIEWERS - pushed periodically by Big Heist - Track Present Viewers (bound to
// Streamer.bot's own Present Viewers trigger), used for things like a Pickpocket target picker
// in the panel - shows everyone actually present in chat right now (including logged-in
// lurkers who haven't typed anything), not just people who've recently spoken.
// ============================
let presentViewers = [];

app.post('/api/push-present-viewers', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const { viewers } = req.body;
    presentViewers = Array.isArray(viewers) ? viewers : [];

    res.json({ success: true });
});

// ============================
// SHOP LISTING - pushed passively by Rotation Script whenever the shop restocks (once a stream,
// typically), so the panel can show it INSTANTLY as a client-side toggle - no round-trip needed
// just to browse, since this only changes when a restock happens. Buying still goes through the
// normal action queue, which re-validates everything fresh at the actual moment of purchase -
// this is only ever a display convenience, never trusted for the real transaction.
// ============================
let shopListing = [];

app.post('/api/push-shop-listing', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const { items } = req.body;
    shopListing = Array.isArray(items) ? items : [];

    res.json({ success: true });
});

// ============================
// ITEM CATALOG - pushed by Big Heist - Push Item Catalog (called at the end of Big Heist - Item
// Catalog Loader), so the panel's Item Glossary button can fetch the whole item database once,
// cache it client-side, and render it as a searchable list with pictures, descriptions, and
// where-to-find info - covers !iteminfo / !itemcatalog / !itemsearch without needing chat typing.
// Same trusted-push pattern as shop listing above - display only, never used for transactions.
// ============================
let itemCatalog = {};

app.post('/api/item-catalog', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const { catalog } = req.body;
    itemCatalog = (catalog && typeof catalog === 'object') ? catalog : {};

    res.json({ success: true });
});

app.get('/api/item-catalog', (req, res) => {
    // Public, no auth needed - this is a static reference catalog, not per-viewer data.
    res.set('Cache-Control', 'no-store');
    res.json({ catalog: itemCatalog });
});

// ============================
// CURRENT BLOCK - pushed by Big Heist - Push Current Block, itself called from the end of
// Big Heist - Item Catalog Loader (startup) and now also from PLACE Setup (whenever a Streamdeck
// button moves the team to a new Block). Tells the panel which robbery categories actually exist
// in the current Block, so it can hide the ones that don't - "PLACE Setup" is the ONLY thing that
// actually decides the current Block (there's no auto/random selection), so this always reflects
// exactly what's on screen in the Investigation/Battlemap OBS scenes.
// ============================
let currentBlockData = { block: null, locations: {}, difficultyMultiplier: 1.0 };

app.post('/api/current-block', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const { block, locations, difficultyMultiplier, crewCall } = req.body;
    currentBlockData = {
        block: typeof block === 'string' ? block : null,
        locations: (locations && typeof locations === 'object') ? locations : {},
        difficultyMultiplier: typeof difficultyMultiplier === 'number' ? difficultyMultiplier : 1.0,
        // (2026-12-27) where the crew badge is on the heist board (middle while Cranky says "join the crew", then its corner),
        // so the overlay can make it clickable
        crewCall: (crewCall && typeof crewCall === 'object') ? {
            state: crewCall.state === 'center' || crewCall.state === 'corner' ? crewCall.state : null,
            heistKey: typeof crewCall.heistKey === 'string' ? crewCall.heistKey : '',
            corner: Array.isArray(crewCall.corner) ? crewCall.corner.slice(0, 3).map(Number) : null,
            // (2026-12-27) task card spots on the board [{k: taskKey, r: [x, y, w, h]}], so the overlay can make the cards clickable
            tasks: Array.isArray(crewCall.tasks) ? crewCall.tasks.slice(0, 12).filter(t => t && typeof t.k === 'string' && Array.isArray(t.r)).map(t => ({ k: t.k.slice(0, 60), r: t.r.slice(0, 4).map(Number), i: Array.isArray(t.i) ? t.i.slice(0, 4).map(Number) : null })) : []
        } : null
    };

    res.json({ success: true });
});

app.get('/api/current-block', (req, res) => {
    // Public, no auth needed - which Block is currently active isn't sensitive per-viewer data.
    res.set('Cache-Control', 'no-store');
    // (2026-12-27) a restart forgets the place - ask Streamer.bot (Process Panel Actions, "resyncBlock")
    // to push it again, at most once every 30 seconds
    if (!currentBlockData.block && Date.now() - blockResyncAskedAt > 30000 && pendingActions.length < MAX_PENDING_ACTIONS) {
        blockResyncAskedAt = Date.now();
        pendingActions.push({ id: nextActionId++, userId: 'system', type: 'resyncBlock', payload: {}, queuedAt: new Date().toISOString() });
    }
    res.json(currentBlockData);
});
let blockResyncAskedAt = 0;

// Called by the PANEL (authenticated the same way as /api/my-data - Twitch JWT or YouTube
// link-code session, so nobody can queue an action pretending to be someone else). Now stamps
// the queued action with the caller's resolved platform, so Process Panel Actions can dispatch
// it against the right game logic instead of assuming Twitch.
app.post('/api/queue-action', queueIpLimit, (req, res) => {
    const identity = resolveIdentity(req);
    if (identity.error) {
        const status = identity.error === 'identity_not_shared' || identity.error === 'invalid_session' ? 403 : 401;
        return res.status(status).json({ error: identity.error, message: identity.message });
    }

    let { type, payload } = req.body;
    if (!type || typeof type !== 'string' || type.length > 60) {
        return res.status(400).json({ error: 'type is required' });
    }
    // crimeBoard* actions can only be queued by the server itself (the GM's "Show on stream"),
    // never by a viewer posting here directly.
    // (2027-01-02) except crimeBoardSend: a player's "Send to stream". It only lights the GM's CENTRE button; Streamer.bot checks who's asking.
    if (/^crimeBoard/i.test(type) && type !== 'crimeBoardSend') {
        return res.status(403).json({ error: 'not_allowed' });
    }
    // Caps added 2026-10-30: one viewer can't flood Streamer.bot's queue, and the queue itself
    // can't grow without limit if Streamer.bot is closed.
    if (queueUserOver(identity.userId)) {
        return res.status(429).json({ error: 'rate_limited', message: 'Slow down a little and try again in a moment.' });
    }
    if (JSON.stringify(payload || {}).length > MAX_ACTION_PAYLOAD_CHARS) {
        return res.status(413).json({ error: 'payload_too_large' });
    }
    if (pendingActions.length >= MAX_PENDING_ACTIONS) {
        return res.status(503).json({ error: 'queue_full', message: 'The game is busy - try again shortly.' });
    }

    // Tip line: first caller wins, decided here so the rest are told straight away.
    if (type === 'tipLineCall') {
        if (!featureFlags.tipLine) return res.status(403).json({ error: 'not_allowed' });
        const wid = payload && payload.walkId ? String(payload.walkId) : '';
        tipPrune();
        // several perps can be up at once: use the one asked for if it's still open, otherwise the newest open one
        let t = tipTargets.get(wid);
        if (!tipTargetOpen(t)) t = tipNewestOpen();
        if (!t) {
            return res.status(409).json({ error: 'tip_closed', message: 'Too late - that perp has gone.' });
        }
        if (t.multi) {
            if (!t.callers) t.callers = new Set();
            if (t.callers.has(identity.userId)) {
                return res.status(409).json({ error: 'tip_dup', message: "You've already called this one in." });
            }
            t.callers.add(identity.userId);
        } else {
            if (t.claimedBy) {
                return res.status(409).json({ error: 'tip_taken', message: 'Someone beat you to it!' });
            }
            t.claimedBy = identity.userId;
        }
        payload = Object.assign({}, payload, { walkId: t.walkId });
    }

    pendingActions.push({
        id: nextActionId++,
        userId: identity.userId,
        type: type,
        payload: payload || {},
        queuedAt: new Date().toISOString()
    });

    res.json({ success: true });
});

// Called by Streamer.bot's Timer-triggered poller - authenticated with the same push secret as
// the other Streamer.bot-only endpoints. Pops (returns AND clears) everything queued so far in
// one atomic step, rather than a separate get-then-acknowledge pair - simpler, and avoids any
// risk of the same action being picked up twice if a separate "ack" call ever failed partway.
app.get('/api/pending-actions', (req, res) => {
    const providedSecret = req.headers['x-push-secret'];
    if (!secretOk(providedSecret, PUSH_SECRET)) {
        return res.status(401).json({ error: 'Invalid push secret' });
    }

    const actions = pendingActions;
    pendingActions = [];

    res.json({ actions: actions });
});

// ============================
// CRIME BOARD (Judges) and MEGA-CITY BLOCK MARKET (Perps) - the players' investigation boards.
// Both live in crimeboard.js; see the comment at the top of that file for the routes, access
// rules and storage.
// ============================
require('./crimeboard')(app, {
    resolveIdentity,
    getPerp: id => store[id],
    // GM's "Show on stream" queues a crimeBoardShow action for Process Panel Actions to pick up.
    queueAction: (userId, type, payload) => {
        if (pendingActions.length >= MAX_PENDING_ACTIONS) return;
        pendingActions.push({ id: nextActionId++, userId, type, payload: payload || {}, queuedAt: new Date().toISOString() });
    },
    PUSH_SECRET,
    EXT_SECRET
});

// Errors (bad JSON, oversized bodies, anything unexpected) answer with a short JSON message instead
// of Express's default page, which can include a stack trace. Added 2026-10-30.
app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status === 413 ? 'too_large' : status < 500 ? 'bad_request' : 'server_error' });
});

app.listen(PORT, () => {
    console.log('Big Heist Extension backend running on port ' + PORT);
});
