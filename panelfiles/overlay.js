// BIG HEIST DOB-IN video overlay (added 2026-12-25). This is its own small Twitch extension, in the
// channel's Overlay slot, because Twitch only lets one extension sit in one slot and Big Heist is
// the panel. Zip it as dobin.zip with overlay.html.
//
// How it works: while a perp walks across Crime Corner the viewer presses CALL THE TIP LINE in the
// Big Heist panel. The backend sees this overlay is running for them (it polls with their login) and
// "arms" it, so a Judge pops up here: "Thank you, citizen! Where are they?" The viewer clicks the
// perp on the video. The backend (POST /api/dob-in) checks the click against where that perp really
// was at that moment of the walk; a hit counts as a tip-line call, a miss gets them cubed for wasting
// Judges' time. One guess per viewer per walk.
// The viewer's stream runs a few seconds behind the real thing, so everything here works on
// "walk time as this viewer sees it" = server time - walk start - this viewer's stream delay.
(function () {
    "use strict";
    const BACKEND_URL = "https://big-heist-backend.onrender.com";
    const POLL_MS = 1000;

    let authToken = null;
    let latencyMs = 4000;          // replaced by Twitch's own figure as soon as onContext reports it
    let clockOffset = 0;           // server clock minus our clock
    let state = { active: false, walkId: "", startedAt: 0, until: 0, armed: false };
    let guessedWalkId = "";        // the walk this viewer has already had their go on
    let aiming = false;
    let busy = false;
    let msgTimer = null;

    const $ = function (id) { return document.getElementById(id); };
    const aim = $("aim-layer"), judge = $("judge"), judgeText = $("judge-text"), marker = $("marker");
    const btn = $("dob-btn");
    if (btn) btn.style.display = "none";

    if (typeof Twitch !== "undefined" && Twitch.ext) {
        Twitch.ext.onAuthorized(function (auth) { authToken = auth.token; });
        Twitch.ext.onContext(function (ctx) {
            if (ctx && typeof ctx.hlsLatencyBroadcaster === "number" && ctx.hlsLatencyBroadcaster > 0) {
                latencyMs = Math.min(15000, ctx.hlsLatencyBroadcaster * 1000);
            }
        });
    }

    function serverNow() { return Date.now() + clockOffset; }
    function viewerWalkTime() { return serverNow() - state.startedAt - latencyMs; }
    function walkLength() { return Math.max(1, state.until - state.startedAt); }

    function say(text, sub, holdMs) {
        judgeText.innerHTML = text + (sub ? "<small>" + sub + "</small>" : "");
        judge.style.display = "flex";
        if (msgTimer) clearTimeout(msgTimer);
        msgTimer = holdMs ? setTimeout(function () { judge.style.display = "none"; marker.style.display = "none"; }, holdMs) : null;
    }
    function startAiming() {
        aiming = true;
        aim.style.display = "block";
        say("Thank you, citizen! Where are they?", "Click on them on screen quickly before they get away.", 0);
    }
    function stopAiming() { aiming = false; aim.style.display = "none"; }

    // A small status line, shown ONLY to the broadcaster, saying whether the server knows who is
    // watching (so a set-up problem shows up on the stream page instead of silently failing).
    const statusEl = document.createElement("div");
    statusEl.style.cssText = "position:absolute;left:8px;top:8px;font:12px Oswald,Arial,sans-serif;padding:2px 6px;border-radius:4px;background:rgba(0,0,0,.6);color:#fff;pointer-events:none;display:none";
    document.body.appendChild(statusEl);
    const STATUS_TEXT = { ok: "Dob-in overlay: ready", no_login: "Dob-in overlay: waiting for Twitch login",
        invalid_token: "Dob-in overlay: server doesn't recognise this extension - check EXT_SECRET_DOBIN on Render",
        identity_not_shared: "Dob-in overlay: share your Twitch ID with this extension (puzzle icon)" };
    function showStatus(me) {
        let role = "";
        try { role = Twitch.ext.viewer.role; } catch (err) { role = ""; }
        if (role !== "broadcaster") { statusEl.style.display = "none"; return; }
        statusEl.textContent = (STATUS_TEXT[me] || ("Dob-in overlay: " + (me || "can't reach the server")))
            + (lastOffset !== "" ? "  |  last click timing: " + lastOffset + (typeof lastOffset === "number" ? " ms" : "") : "")
            + "  |  delay " + Math.round(latencyMs) + " ms";
        statusEl.style.display = "block";
        statusEl.style.background = me === "ok" ? "rgba(0,120,40,.7)" : "rgba(160,0,20,.8)";
    }

    let lastOffset = "";
    let askedForId = false;
    function poll() {
        const sent = Date.now();
        const headers = authToken ? { "Authorization": "Bearer " + authToken } : {};
        fetch(BACKEND_URL + "/api/dob-in", { cache: "no-store", headers: headers })
            .then(function (r) { return r.json(); })
            .then(function (s) {
                const back = Date.now();
                if (typeof s.now === "number") clockOffset = s.now - (sent + back) / 2;
                state = s;
                showStatus(s.me);
                if (s.armed && !aiming && !busy && guessedWalkId !== s.walkId) startAiming();
            })
            .catch(function () { showStatus("can't reach the server (check the URL allowlist)"); });
    }
    setInterval(poll, POLL_MS);
    poll();

    // the backend needs the viewer's real Twitch ID to know who pressed the tip line
    setInterval(function () {
        if (!askedForId && authToken && typeof Twitch !== "undefined" && Twitch.ext && Twitch.ext.viewer && !Twitch.ext.viewer.id && Twitch.ext.viewer.isLinked === false) {
            askedForId = true;
            try { Twitch.ext.actions.requestIdShare(); } catch (err) { /* not available */ }
        }
    }, 5000);

    // give up aiming once the perp has walked off THIS viewer's screen
    setInterval(function () {
        if (aiming && state.startedAt && viewerWalkTime() > walkLength()) {
            stopAiming();
            guessedWalkId = state.walkId;
            say("Too slow, citizen - they've gone!", null, 3000);
        }
    }, 150);

    // The video fills the overlay, letterboxed to 16:9 if the player is a different shape.
    function videoRect() {
        const w = window.innerWidth, h = window.innerHeight, ar = 16 / 9;
        if (w / h > ar) { const vw = h * ar; return { x: (w - vw) / 2, y: 0, w: vw, h: h }; }
        const vh = w / ar; return { x: 0, y: (h - vh) / 2, w: w, h: vh };
    }

    aim.addEventListener("click", function (e) {
        if (!aiming || busy) return;
        const r = videoRect();
        const x = (e.clientX - r.x) / r.w, y = (e.clientY - r.y) / r.h;
        if (x < 0 || x > 1 || y < 0 || y > 1) return;
        const vt = Math.round(viewerWalkTime());
        stopAiming();
        busy = true;
        guessedWalkId = state.walkId;
        marker.className = "";
        marker.style.left = e.clientX + "px"; marker.style.top = e.clientY + "px"; marker.style.display = "block";
        say("Checking...", null, 0);
        fetch(BACKEND_URL + "/api/dob-in", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": "Bearer " + authToken },
            body: JSON.stringify({ walkId: state.walkId, x: x, y: y, vt: vt })
        }).then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (body) { return { status: res.status, body: body }; });
        }).then(function (out) {
            busy = false;
            const b = out.body || {};
            if (b.error === "identity_not_shared") {
                guessedWalkId = "";
                say("We need to know who you are, citizen.", "Share your Twitch ID with the extension, then try again.", 5000);
                try { Twitch.ext.actions.requestIdShare(); } catch (err) { /* not available */ }
                return;
            }
            lastOffset = (typeof b.offsetMs === "number") ? b.offsetMs : (b.offsetMs === null ? "never on them" : "");
            if (b.hit) {
                marker.className = "hit";
                say(b.error ? b.message : "Got them! Good work, citizen.", b.error ? null : "The Judges are on their way - watch the ticker.", 5000);
            } else {
                marker.className = "miss";
                say(b.message || "Couldn't get through - try again.", null, 4000);
            }
        }).catch(function () {
            busy = false;
            say("Couldn't get through to the tip line.", null, 3000);
        });
    });
})();
