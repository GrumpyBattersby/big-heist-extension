// DOB-IN video overlay (added 2026-12-25) - goes in panel.zip alongside overlay.html.
// While a perp walks across Crime Corner, a viewer presses CALL THE TIP LINE in the panel; if they
// have this overlay, a Judge asks where they are, and the viewer clicks on the perp on the video.
// The backend (POST /api/dob-in) checks the click against where that perp really was at that
// moment of the walk, then treats a hit exactly like a tip-line call. One guess per viewer per walk.
// The viewer's stream runs a few seconds behind the real thing, so everything here works on
// "walk time as this viewer sees it" = server time - walk start - this viewer's stream delay.
(function () {
    "use strict";
    const BACKEND_URL = "https://big-heist-backend.onrender.com";
    const POLL_MS = 1500;

    let authToken = null;
    let latencyMs = 4000;          // replaced by Twitch's own figure as soon as onContext reports it
    let clockOffset = 0;           // server clock minus our clock
    let state = { active: false, walkId: "", startedAt: 0, until: 0 };
    let guessedWalkId = "";        // the walk this viewer has already had their go on
    let aiming = false;
    let busy = false;
    let msgTimer = null;

    const $ = function (id) { return document.getElementById(id); };
    const btn = $("dob-btn"), bar = $("dob-bar"), aim = $("aim-layer"), judge = $("judge"),
          judgeText = $("judge-text"), marker = $("marker");

    if (typeof Twitch !== "undefined" && Twitch.ext) {
        Twitch.ext.onAuthorized(function (auth) { authToken = auth.token; });
        Twitch.ext.onContext(function (ctx) {
            if (ctx && typeof ctx.hlsLatencyBroadcaster === "number" && ctx.hlsLatencyBroadcaster > 0) {
                latencyMs = Math.min(15000, ctx.hlsLatencyBroadcaster * 1000);
            }
        });
    }

    function serverNow() { return Date.now() + clockOffset; }
    // how far into the walk this viewer's picture is
    function viewerWalkTime() { return serverNow() - state.startedAt - latencyMs; }
    function walkLength() { return Math.max(1, state.until - state.startedAt); }
    function perpOnMyScreen() {
        if (!state.active || !state.startedAt) return false;
        const vt = viewerWalkTime();
        return vt >= 0 && vt <= walkLength();
    }

    function poll() {
        const sent = Date.now();
        fetch(BACKEND_URL + "/api/dob-in", { cache: "no-store" })
            .then(function (r) { return r.json(); })
            .then(function (s) {
                const back = Date.now();
                if (typeof s.now === "number") clockOffset = s.now - (sent + back) / 2;
                state = s;
            })
            .catch(function () { /* try again next poll */ });
    }
    setInterval(poll, POLL_MS);
    poll();

    function say(text, sub, holdMs) {
        judgeText.innerHTML = text + (sub ? "<small>" + sub + "</small>" : "");
        judge.style.display = "flex";
        if (msgTimer) clearTimeout(msgTimer);
        msgTimer = holdMs ? setTimeout(function () { judge.style.display = "none"; marker.style.display = "none"; }, holdMs) : null;
    }

    function stopAiming() { aiming = false; aim.style.display = "none"; }

    // The panel's CALL THE TIP LINE button starts a dob-in (added 2026-12-25 at the streamer's
    // request - one button, not two). The panel and this overlay talk over a BroadcastChannel:
    // this overlay says "overlay-here" every second so the panel knows to hand over; the panel
    // sends "arm" when pressed; we send back "result" or "cancel" for the panel to show.
    let chan = null;
    try { chan = new BroadcastChannel("bigheist-dobin"); } catch (err) { chan = null; }
    function tell(msg) { try { if (chan) chan.postMessage(msg); } catch (err) { } }
    setInterval(function () { tell({ type: "overlay-here" }); }, 1000);
    tell({ type: "overlay-here" });

    function arm(walkId) {
        if (!authToken) { say("Hang on, citizen...", "Still connecting to the tip line.", 2500); return; }
        if (!state.active || walkId !== state.walkId || guessedWalkId === walkId) return;
        aiming = true;
        aim.style.display = "block";
        say("Thank you, citizen! Where are they?", "Click on them before they get away.", 0);
    }
    if (chan) chan.onmessage = function (ev) { const m = ev.data || {}; if (m.type === "arm") arm(m.walkId); };

    // a few times a second: give up aiming once the perp has walked off THIS viewer's screen
    setInterval(function () {
        btn.style.display = "none";
        if (aiming && state.startedAt && viewerWalkTime() > walkLength()) {
            stopAiming();
            say("Too slow, citizen - they've gone!", null, 3000);
            tell({ type: "cancel", walkId: state.walkId, message: "Too slow - they've gone!" });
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
            tell({ type: "result", walkId: guessedWalkId, hit: !!b.hit && !b.error, message: b.message || "" });
            if (b.hit) {
                marker.className = "hit";
                say(b.error ? b.message : "Got them! Good work, citizen.", b.error ? null : "The Judges are on their way - watch the ticker.", 5000);
            } else {
                marker.className = "miss";
                say(b.message || "Couldn't get through - try again.", null, 4000);
                if (out.status !== 200 && out.status !== 409) guessedWalkId = "";   // a glitch, not a real miss - let them retry
            }
        }).catch(function () {
            busy = false;
            guessedWalkId = "";
            say("Couldn't get through to the tip line.", "Try again.", 3000);
        });
    });
})();
