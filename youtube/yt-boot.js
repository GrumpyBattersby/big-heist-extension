// (2026-12-29) Sector 21 - CHARACTER SHEET for YouTube viewers.
// Twitch extensions don't run on YouTube, so YouTube viewers open this page in a browser instead.
// First visit: it shows a code; the viewer types "!link <code>" in YouTube chat and Streamer.bot
// ("Big Heist - YouTube Panel Link") ties this page to their YouTube account. After that the page
// remembers them. The sheet itself is the same mystuff.js as on Twitch, in panel mode.
(function () {
    "use strict";
    const BACKEND_URL = "https://big-heist-backend.onrender.com";
    const KEY = "bigHeistYtSession";
    window.MS_PANEL = true;
    let polling = null;
    function box(html) { const b = document.getElementById("ytLink"); if (!b) return; b.innerHTML = html; b.hidden = !html; document.body.classList.toggle("ytLinking", !!html); }
    function start() {
        window.MS_YT_SESSION = "";
        try { localStorage.removeItem(KEY); } catch (e) { }
        if (polling) { clearInterval(polling); polling = null; }
        box('<div class="ytTitle">LINK YOUR YOUTUBE ACCOUNT</div><div class="ytSub">Getting your code...</div>');
        fetch(BACKEND_URL + "/api/youtube-link/start", { method: "POST" })
            .then(function (r) { return r.json(); })
            .then(function (d) {
                if (!d || !d.code || !d.sessionToken) throw new Error("no code");
                box('<div class="ytTitle">LINK YOUR YOUTUBE ACCOUNT</div><div class="ytSub">Type this in the YouTube live chat:</div><div class="ytCode">!link ' + String(d.code).replace(/[<>&"]/g, "") + '</div><div class="ytSub">Waiting for you to type it<span class="ytDots"></span></div><div class="ytSmall">Only works while the show is live, so Streamer.bot can see the chat.</div>');
                polling = setInterval(function () {
                    fetch(BACKEND_URL + "/api/youtube-link/status?sessionToken=" + encodeURIComponent(d.sessionToken))
                        .then(function (r) { return r.json(); })
                        .then(function (s) { if (s && s.claimed) { clearInterval(polling); polling = null; use(d.sessionToken); } })
                        .catch(function () { });
                }, 3000);
            })
            .catch(function () { box('<div class="ytTitle">CAN\'T REACH THE GAME</div><div class="ytSub">The server might be waking up. Give it a minute, then <a href="#" onclick="location.reload();return false">reload this page</a>.</div>'); });
    }
    function use(tok) {
        window.MS_YT_SESSION = tok;
        try { localStorage.setItem(KEY, tok); } catch (e) { }
        box("");
    }
    window.bhYtRelink = start;   // mystuff.js calls this if the server says the link has expired
    let stored = "";
    try { stored = localStorage.getItem(KEY) || ""; } catch (e) { }
    if (stored) use(stored);
    document.addEventListener("DOMContentLoaded", function () { if (!window.MS_YT_SESSION) start(); else box(""); });
})();
