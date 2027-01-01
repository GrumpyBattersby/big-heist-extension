// MY STUFF (2026-12-27; the tab reads "<NAME>'S CHARACTER SHEET" from 2026-12-28) - the viewer's own sheet on the stream overlay, replacing the Big Heist panel.
// A small comic caption sits in the top-right corner of the video; click it and the sheet slides down.
// It reads the same /api/my-data the panel reads and sends the same /api/queue-action actions, with the
// overlay's own Twitch login (the backend already accepts this extension's logins - EXT_SECRET_DOBIN).
(function () {
    "use strict";
    const BACKEND_URL = "https://big-heist-backend.onrender.com";
    /* (2026-12-29) PANEL MODE: the same sheet inside the Big Heist panel under the stream (phones, TV). Set by panel.html (panel-boot.js).
       Always open, no tab, no clicks on the video, side panels (Jean, M.A.C., robberies...) open over the sheet instead of beside it. */
    const PANEL = !!window.MS_PANEL;
    const MUGSHOTS = "https://grumpybattersby.github.io/big-heist-extension/mugshots/";
    const ITEMS = "https://grumpybattersby.github.io/big-heist-extension/items/";
    const ROBS = "https://grumpybattersby.github.io/big-heist-extension/robberies/";
    const JUDGES = "https://grumpybattersby.github.io/big-heist-extension/judges/";
    const CREWCHARS = "https://grumpybattersby.github.io/big-heist-extension/crew-characters/";  /* (2026-12-28) Quin, Flink portraits - same files the phone panel uses */
    const CREWS = "https://grumpybattersby.github.io/big-heist-extension/crews/";
    const UI = "https://grumpybattersby.github.io/big-heist-extension/ui/";
    const CREWLOGO={"The Milky Whiskers":"milky-whiskers.png","The Turbo Trousers Syndicate":"turbo-trousers.png","The Chrome-Plated Custard Crew":"custard-crew.png","The Neon Noodle Network":"neon-noodles.png","The Grumpy Glitter Gang":"grumpy-glitter-gang.png","The Atomic Biscuit Brigade":"atomic-biscuit.png","The Velvet Vandal Society":"velvet-vandals.png","The Quantum Quokka Cartel":"quokka-cartel.png","The Soggy Crumpet Collective":"soggy-crumpets.png","The Thunder Muffin Mob":"thunder-muffin-mob.png","The G'lactic Goose Guild":"galactic-goose.png","The Rusty Nacho Regiment":"rusty-nacho.png","The Plasma Pudding Posse":"plasma-pudding-posse.png","The Savage Sock Syndicate":"savage-sock.png","The Cosmic Crayon Cabal":"cosmic-crayon-cabal.png","The Ferocious Flapjack Front":"ferocious-flapjack.png","The Nuclear Nibbler Unit":"nuclear-nibbler.png","The Chrome Chinchilla Crew":"chrome-chinchilla.png","The Rogue Ravioli Ring":"rogue-ravioli.png","The Titanium Teacup Troop":"titanium-teacup.png","The Bionic Bagel Brotherhood":"bionic-bagel.png","The Sinister Scone Squad":"sinister-scone-squad.png","The Turbo Turnip Taskforce":"turbo-turnip.png","The Velvet Varmint Vanguard":"velvet-varmint-vanguard.png","The Hyper Hamster Heist Team":"hyper-hamster.png","The Quantum Quiche Quartet":"quiche-quartet.png","The Iron Iguana Initiative":"iron-iguana-initiative.png","The Savage Sprinkles Syndicate":"savage-sprinkles-syndicate.png","The Plasma Pancake Pack":"plasma-pancake-pack.png","The Chrome-Claw Custodians":"chrome-claw-custodians.png"};

    function crewLogo(n) { const f = CREWLOGO[n]; return f ? '<img class="msCrew" src="' + CREWS + encodeURIComponent(f) + '" onerror="this.style.display=\'none\'">' : ""; }
    // cube TV picture: the perp's blue cube picture if they have one, otherwise their normal mugshot (tinted)
    let CUBEPIC = { key: "", src: "", mug: false };
    const PAGESTART = Date.now();
    function picId() { return (D && D.standInId) || userId; }  /* (2026-12-28) playing a stand-in account: show its pictures */
    function cubePic() {
        if (D && D.isTestAccount && D.assignedPerpName) return { src: CREWCHARS + encodeURIComponent(D.assignedPerpName + " Cube.png"), mug: false };  /* (2026-12-28) testing as Quin / Flink: show their cube picture, not your own */
        const ver = encodeURIComponent(D && D.mugshotVersion || "1") + "&s=" + PAGESTART /* (2026-12-27) fresh per page load, so an old cached face can't show */, key = picId() + ":" + ver, mug = MUGSHOTS + encodeURIComponent(picId()) + ".png?v=" + ver;
        if (CUBEPIC.key !== key) {
            CUBEPIC = { key: key, src: mug, mug: true };
            const im = new Image(), want = MUGSHOTS + encodeURIComponent(picId()) + "-cube.png?v=" + ver;
            im.onload = function () { if (CUBEPIC.key === key) { CUBEPIC.src = want; CUBEPIC.mug = false; draw(); } };
            im.src = want;
        }
        return CUBEPIC;
    }
    function cubeArt(src,secs){ const h=Math.min(99,Math.floor(secs/3600)), m=Math.floor(secs%3600/60), sx=secs%60, p=n=>String(n).padStart(2,'0');
  /* (2026-12-27) matches the OBS "GRP IsoCube Arrest" group: IsoCube2 art, face over the TV, scrolling name plate, white digital timer */
  const nm=String((D&&(D.assignedPerpName||D.name))||"").replace(/[<>&"]/g,""), per=Math.max(3,(nm.length+5)*0.155), dl=-((Date.now()/1000)%per).toFixed(2);
  const dg=v=>p(v).split('').map(c=>'<span>'+c+'</span>').join('');
  return '<div class="msCubeArt"><img class="cube" src="'+UI+'isocube2.png" onerror="this.parentElement.style.display=\'none\'"><div class="tv"><img src="'+src+'" onerror="this.style.visibility=\'hidden\'"></div>'+
    '<div class="nm"><div class="nmIn" style="animation-duration:'+per+'s;animation-delay:'+dl+'s"><span>'+nm+'</span><span>'+nm+'</span></div></div>'+
    '<div class="dg dgH">'+dg(h)+'</div><div class="dg dgM">'+dg(m)+'</div><div class="dg dgS">'+dg(sx)+'</div></div>'; }
    const HEIST_IMAGES = {
        "EasyTestJob": "heist-easytestjob.png",
        "FashionistaVaultHeist": "heist-fashionistavault.png",
        "HighSocietyHeist": "heist-highsociety.png",
        "OrbitalElevatorHeist": "heist-orbitalelevator.png",
        "SkyRailJob": "heist-skyrailjob.png",
        "UnderCitySumpHeist": "heist-undercitysump.png",
        "AutoFactoryHeist": "heist-autofactory.png",
        "CornerStoreHeist": "heist-cornerstore.png",
        "TheMintJob": "heist-themintjob.png",
        "CadetAcademyHeist": "heist-cadetacademy.png",
        "CloningVatsHeist": "heist-cloningvats.png",
        "CryoVaultJobHeist": "heist-cryovaultjob.png",
        "DebtCollectorsHeist": "heist-debtcollectors.png",
        "EvidenceLockupHeist": "heist-evidencelockup.png",
        "InfluencerImplosionHeist": "heist-influencerimplosion.png",
        "KaraokeCasinoHeist": "heist-karaokecasino.png",
        "OrganleggersRowHeist": "heist-organleggersrow.png",
        "PettingZooCaperHeist": "heist-pettingzoocaper.png",
        "RealityShowHeist": "heist-realityshow.png",
        "RoboChefUprisingHeist": "heist-robochefuprising.png",
        "SeanceHeist": "heist-seance.png",
        "SweatshopSectorHeist": "heist-sweatshopsector.png",
        "FirstMegaCityTrustHeist": "heist-firstmegacitytrust.png",
        "TransitHubShutdownHeist": "heist-transithubshutdown.png",
        "ArmouredCarConvoyHeist": "heist-armouredcarconvoy.png",
        "BankVaultHeist": "heist-bankvault.png",
        "DataCoreExtractionHeist": "heist-datacoreextraction.png"
    };
    const HEISTS = "https://grumpybattersby.github.io/big-heist-extension/heists/";
    function hasMug() { return !!D && D.found !== false && !D.pendingMugshotPick; }
    function realJailed() { return !!D && !!D.cubeReleaseAt && D.cubeReleaseAt > Date.now() / 1000; }
    // (2026-12-27) going into the cube is a little show: "UH-OH", the sheet slides away, then the cube crashes down
    let CUBEHOLD = false, PREVJAIL = null;
    function jailed() { return realJailed() && !CUBEHOLD; }
    function cubeSequence() {
        const ms = $("ms"); if (!ms) return;
        const wasOpen = isOpen();
        if (wasOpen) { CUBEHOLD = true; ms.classList.add("uhoh"); draw(); setTimeout(function () { open(false); }, 1300); }  // UH-OH, then the sheet slides up and away
        setTimeout(function () {                                              // swap to the cube while hidden
            ms.classList.remove("uhoh"); CUBEHOLD = false; ms.classList.remove("ready");
            draw(); void ms.offsetHeight; ms.classList.add("crash");
            open(true);                                                       // drops straight down, no slide
            setTimeout(function () { ms.classList.add("ready"); }, 50);
            setTimeout(function () { ms.classList.remove("crash"); }, 1200);
        }, wasOpen ? 2600 : 0);
    }

    let token = null, D = null, userId = null, VIEW = "sheet", lastErr = "";
    let FINDING = 0, FINDNOTE = "", JEANSAID = "", JEANNOTE = "", WAITPICK = 0, WELCOMEUNTIL = 0, PICKED = 0, PICKEDPOOL = (function () { try { const o = JSON.parse(localStorage.getItem("msPickedPool") || "null"); return o && Date.now() - o.t < 600000 ? o.p : ""; } catch (e) { return ""; } })(), fastUntil = 0, useGun = true, pending = null, toastTimer = null, MSDOWN = false;
    const TR = { target: null, offer: {}, cr: 0, want: 0 }, MAC = { q: "" };
    let LOSTSINCE = 0, LOWWANT = null;
    /* (2026-12-27) switch to / from hiding straight away when the button is pressed, instead of waiting for Streamer.bot (up to 15 s) */
    function lowNow() { if (LOWWANT && Date.now() - LOWWANT.t < 15000 && !!D.isLayingLow !== LOWWANT.v) return LOWWANT.v; LOWWANT = null; return !!D.isLayingLow; }
    function reconnecting() { if (!D || D.found !== false || D.removed) return false; let had = false; try { had = !!localStorage.getItem("msHadPerp_" + userId); } catch (e) {} return had && (!LOSTSINCE || Date.now() - LOSTSINCE < 90000); }
    let welcomed = false, dismissedOverride = "", bagmanSent = false, bagOpened = false;
    const TIP = { active: false, walkId: "", endsAt: 0, total: 1, msg: "", called: "" };
    function pollTip() {
        fetch(BACKEND_URL + "/api/tip-line", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (st) {
            if (st && st.active && !(D && D.featureFlags && D.featureFlags.tipLine === false)) {
                if (st.walkId !== TIP.walkId) { TIP.walkId = st.walkId; TIP.total = Math.max(1, st.remainingMs); TIP.msg = ""; if ($("ms")) open(true); }
                TIP.active = true; TIP.endsAt = Date.now() + st.remainingMs;
            } else if (TIP.active && Date.now() > TIP.endsAt + 4000) { TIP.active = false; }
            if (!MSDOWN && isOpen()) draw();
        }).catch(function () { });
    }
    setInterval(pollTip, 2000);
    function tipHTML() { if (!TIP.active && !TIP.msg) return ""; const pct = Math.max(0, Math.min(100, (TIP.endsAt - Date.now()) / TIP.total * 100)), done = TIP.called === TIP.walkId;
        return '<div class="msTip"><div class="msTipT">&#128680; SOMEONE\'S WALKING PAST THE CAMERA</div><div class="msHint" style="margin:2px 0 6px">Spot a perp? Call it in for a reward.</div>' +
            (TIP.msg ? '<div class="msTipR">' + esc(TIP.msg) + '</div>' : '') + (done ? '' : '<button data-tipcall="1">&#9742; CALL THE TIP LINE</button>') + '<div class="msTipBar"><i style="width:' + pct + '%"></i></div></div>'; }
    function tipCall() {
        const walkId = TIP.walkId; TIP.called = walkId; TIP.msg = "Calling..."; draw();
        fetch(BACKEND_URL + "/api/dob-in/arm", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, headers()), body: JSON.stringify({ walkId: walkId }) })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { return { status: r.status, body: b }; }); })
            .then(function (out) {
                if (out.body && out.body.handedOver) { TIP.msg = out.body.message || "Now click on them on the stream!"; draw(); setTimeout(function () { open(false); }, 900); return; }
                if (out.status === 409) { TIP.msg = (out.body && out.body.message) || "Line busy."; draw(); return; }
                send("tipLineCall", { walkId: walkId }).then(function (ok) { TIP.msg = ok ? "Tip received! The Judges are checking it out." : "Line busy."; draw(); });
            }).catch(function () { send("tipLineCall", { walkId: walkId }).then(function (ok) { TIP.msg = ok ? "Tip received!" : "Line busy."; draw(); }); });
    }

    const $ = function (id) { return document.getElementById(id); };
    function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
    function nm(k) { return String(k || "").replace(/ \(Tier \d+\)/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }
    function base(k) { return String(k || "").replace(/\s*\([^)]*\)\s*$/, ""); }
    function ipic(k) { let b = base(k).replace(/\s+/g, ""); if (b === "Lockpicks") b = "Lockpick"; return '<img class="msIco" src="' + ITEMS + encodeURIComponent(b) + '.png" onerror="this.style.visibility=\'hidden\'">'; }
    /* (2026-12-27) a banner when a new achievement unlocks, so the viewer knows they've done it */
    let ACHSEEN = null, ACHSEENID = null, PANELNOTE = "";
    function checkAch() { if (!D || !D.found) return; /* (2026-12-27) after a server restart the list is briefly empty - don't treat everything as new */ const now = (D && D.achievements) || []; if (ACHSEENID !== picId()) { ACHSEEN = null; ACHSEENID = picId(); }  /* (2026-12-28) each account (yours or a stand-in) remembers its own achievements */ let seen = ACHSEEN;
        if (!seen) { try { seen = JSON.parse(localStorage.getItem("msAchSeen_" + picId()) || "null"); } catch (e) { seen = null; } }
        if (!seen) { ACHSEEN = now.slice(); try { localStorage.setItem("msAchSeen_" + picId(), JSON.stringify(ACHSEEN)); } catch (e) {} return; }
        const fresh = now.filter(function (a) { return seen.indexOf(a) < 0; });
        ACHSEEN = now.slice(); try { localStorage.setItem("msAchSeen_" + picId(), JSON.stringify(ACHSEEN)); } catch (e) {}
        fresh.forEach(function (a, i) { setTimeout(function () { achBanner(a); }, i * 5200); }); }
    function achBanner(name) { let b = document.getElementById("msAchBan"); if (!b) { b = document.createElement("div"); b.id = "msAchBan"; document.body.appendChild(b); }
        const row = (typeof ACH !== "undefined" && ACH.find(function (x) { return x[0] === name; })) || null;
        b.innerHTML = '<div class="t">&#9733; ACHIEVEMENT UNLOCKED &#9733;</div><div class="n">' + esc(name) + '</div>' + (row && row[1] ? '<div class="d">' + esc(row[1]) + '</div>' : '');
        b.classList.remove("on"); void b.offsetWidth; b.classList.add("on"); clearTimeout(b.__t); b.__t = setTimeout(function () { b.classList.remove("on"); }, 5000); }
    /* (2026-12-27) the crew badge on the heist board is clickable: in the middle while Cranky says "join the crew", then in its corner */
    function crewJoined() { const cc = BLOCK && BLOCK.crewCall, bh = D && D.bigHeist, k = cc && cc.heistKey; if (!k) return false; return !!(bh && bh.heistKey === k && bh.isInCrew); }
    /* (2026-12-27) after a click the tag shows moving dots until Streamer.bot confirms, then the green tick */
    function crewTag(ci) { const k = BLOCK && BLOCK.crewCall && BLOCK.crewCall.heistKey, j = crewJoined();
        if (j || (CREWJOINED && Date.now() - CREWAT > 20000)) CREWJOINED = "";
        const pend = !j && CREWJOINED && CREWJOINED === k;
        ci.className = j ? "on" : pend ? "pend" : ""; ci.innerHTML = j ? "\u2714 JOINED" : pend ? 'JOINING<span class="msDots"></span>' : "\u2714 JOIN"; }
    function crewZone() { if (PANEL) return; const cc = BLOCK && BLOCK.crewCall, bh = D && D.bigHeist;
        /* (2026-12-27) the viewer's own heist data can lag behind a new briefing, so the badge shows whenever Cranky has called for a crew;
           "joined" only counts if their data is for the same heist */
        const hvA = D && D.heistVote, voting = !!(hvA && hvA.active && (!hvA.votingEndsAt || hvA.votingEndsAt > Date.now() / 1000));
        const on = !!(cc && cc.state && cc.heistKey && !(D && D.heistRunning) && !voting && !(D && D.bigHeist && D.bigHeist.heistKey && D.bigHeist.heistKey !== cc.heistKey));   /* (2026-12-27) no badge zone during a vote (it sat over a vote panel), or once a different heist has been picked */
        let L = document.getElementById("msCrewHit");
        if (!on) { if (L) L.style.display = "none"; const ci0 = document.getElementById("msCrewIcon"); if (ci0) ci0.style.display = "none"; return; }
        if (!L) { L = document.createElement("div"); L.id = "msCrewHit"; L.innerHTML = '<div></div>'; document.body.appendChild(L);
            /* (2026-12-27) like the vote panels: a JOIN tag follows the mouse over the badge, green JOINED once you're in */
            const ci = document.createElement("div"); ci.id = "msCrewIcon"; document.body.appendChild(ci);
            L.firstChild.addEventListener("mousemove", function (e) { crewTag(ci); ci.style.display = "block"; ci.style.left = (e.clientX + 14) + "px"; ci.style.top = (e.clientY + 10) + "px"; });
            L.firstChild.addEventListener("mouseleave", function () { ci.style.display = "none"; });
            L.firstChild.addEventListener("click", function () { if (crewJoined()) { say("You're already in the crew."); return; } if (CREWJOINED) return;
                if (!hasMug()) { VIEW = "welcome"; open(true); return; } send("joinCrew", {}); CREWJOINED = (BLOCK && BLOCK.crewCall && BLOCK.crewCall.heistKey) || ""; CREWAT = Date.now(); crewTag(ci); say("Joining the crew..."); }); }
        const r = videoRect(), sc = r.w / 1920; L.style.display = "block"; L.style.left = r.x + "px"; L.style.top = r.y + "px"; L.style.transform = "scale(" + sc + ")";
        const ciN = document.getElementById("msCrewIcon"); if (ciN && ciN.style.display === "block") crewTag(ciN);
        const z = L.firstChild; let x, y, w, h;
        if (cc.state === "center") { x = 570; y = 310; w = 300; h = 420; } else { const c = cc.corner || [1238, 713, 150]; x = c[0] - 22; y = c[1] - 18; w = c[2] + 15; h = Math.round(c[2] * 1.45) + 13; }   /* (2026-12-27) nudged left and up to sit on the board's badge (checked against Matt's screenshots) */   /* (2026-12-27) taller, to cover a long crew name and the JOIN button under it */
        z.style.left = x + "px"; z.style.top = y + "px"; z.style.width = w + "px"; z.style.height = h + "px"; }
    /* (2026-12-27) clickable task cards on the heist board: once Cranky's briefing is over (badge in the corner) each task card is a click spot.
       Only crew members can take a task; everyone else is told to join the crew first. Positions come from the board layout via the crew call. */
    let TZPEND = "", TZAT = 0, TZWAS = null, TZSIG = "";
    /* (2026-12-27) BOARD ITEMS: hovering a task's item picture lists the versions you own ("ADD CRYO CASE (GOOD)",
       "ADD CRYO CASE (QUALITY)"); click one to bring it. Once it's in (green), hovering says "REMOVE CRYO CASE".
       Uses the same useItem / takeItem actions as the panel; "Item (Tier)" asks Streamer.bot for that exact version. */
    let IZPEND = "", IZWAS = null, IZAT = 0, IZKEY = "", IZHIDE = 0;
    function itemOptions(base) { const inv = (D && D.inventory) || {}, rank = { Quality: 0, Good: 1, Basic: 2 }, out = [];
        Object.keys(inv).forEach(function (k) { if (!(inv[k] > 0)) return; const m = /^(.*?)\s*\(([^)]+)\)$/.exec(k); const b = m ? m[1] : k, tier = m ? m[2] : "Basic"; if (b.replace(/\s/g, "").toLowerCase() === String(base).replace(/\s/g, "").toLowerCase()) out.push({ key: k, tier: tier }); });
        return out.sort(function (a, b) { return (rank[a.tier] == null ? 3 : rank[a.tier]) - (rank[b.tier] == null ? 3 : rank[b.tier]); }); }
    /* (2026-12-27) the getaway vehicle picture works like a task item, through a stand-in "task" */
    function itemTask(k) { if (k !== "getaway") return taskOf(k); const bh = D && D.bigHeist; if (!bh || !bh.requiredVehicle) return null;
        return { taskKey: "getaway", requiredItem: bh.requiredVehicle, requiredItemFilled: !!bh.getawayVehicleName, requiredItemFilledByMe: !!bh.getawayMine, isMine: true, getaway: true }; }
    function itemMenuHtml(k) { const t = itemTask(k); if (!t || !t.requiredItem) return "";
        if (IZPEND === k && (t.requiredItemFilledByMe !== IZWAS) ) IZPEND = "";
        if (IZPEND && Date.now() - IZAT > 20000) IZPEND = "";
        const item = esc(nm(t.requiredItem).toUpperCase());
        if (!crewJoined()) return '<div class="n">JOIN THE CREW FIRST</div>';
        if (IZPEND === k) return '<div class="n">' + (IZWAS ? "REMOVING" : "ADDING") + '<span class="msDots"></span></div>';
        if (t.requiredItemFilledByMe) return '<button data-irem="' + esc(k) + '">REMOVE ' + item + '</button>';
        if (t.requiredItemFilled) return '<div class="n">&#10003; SOMEONE BROUGHT THE ' + item + '</div>';
        if (!t.isMine) return '<div class="n">TAKE THIS TASK FIRST</div>';
        const opts = itemOptions(t.requiredItem);
        if (!opts.length) return '<div class="n">YOU DON\'T HAVE A ' + item + '</div>';
        return opts.map(function (o) { return '<button data-iadd="' + esc(o.key) + '" data-ik="' + esc(k) + '">ADD ' + item + ' (' + esc(o.tier.toUpperCase()) + ')</button>'; }).join(""); }
    function itemMenuEl() { let m = document.getElementById("msItemMenu"); if (m) return m;
        m = document.createElement("div"); m.id = "msItemMenu"; document.body.appendChild(m);
        m.addEventListener("mouseenter", function () { clearTimeout(IZHIDE); });
        m.addEventListener("mouseleave", function () { itemMenuLeave(); });
        m.addEventListener("click", function (e) { const b = e.target.closest && e.target.closest("button"); if (!b) return;
            if (b.dataset.iadd) itemAdd(b.dataset.ik, b.dataset.iadd); else if (b.dataset.irem) itemRemove(b.dataset.irem); });
        return m; }
    function itemMenuShow(z) { clearTimeout(IZHIDE); const m = itemMenuEl(), k = z.dataset.iz, r = z.getBoundingClientRect();
        IZKEY = k; const h = itemMenuHtml(k); if (!h) { m.style.display = "none"; return; }
        if (m.__h !== h) { m.innerHTML = h; m.__h = h; }
        m.style.display = "block"; m.style.left = Math.round(r.right - 6) + "px"; m.style.top = Math.round(r.top + r.height / 2 - m.offsetHeight / 2) + "px"; }
    function itemMenuLeave() { clearTimeout(IZHIDE); IZHIDE = setTimeout(function () { const m = document.getElementById("msItemMenu"); if (m) m.style.display = "none"; IZKEY = ""; }, 300); }
    function itemMenuRefresh() { const m = document.getElementById("msItemMenu"); if (!m || m.style.display !== "block" || !IZKEY) return; const h = itemMenuHtml(IZKEY); if (!h) { m.style.display = "none"; return; } if (m.__h !== h) { m.innerHTML = h; m.__h = h; } }
    function itemAdd(k, full) { const t = itemTask(k); if (!t || IZPEND) return; send("useItem", { itemForDestination: full + " for " + (k === "getaway" ? "getaway" : k) }); IZPEND = k; IZWAS = !!t.requiredItemFilledByMe; IZAT = Date.now(); say("Bringing your " + full + "..."); itemMenuRefresh(); }
    function itemRemove(k) { const t = itemTask(k); if (!t || IZPEND) return; send("takeItem", { taskKey: k, slotType: k === "getaway" ? "getaway" : "required" }); IZPEND = k; IZWAS = true; IZAT = Date.now(); say("Taking your " + nm(t.requiredItem) + " back..."); itemMenuRefresh(); }
    /* clicking the picture itself: remove if it's yours, add if there's only one version to choose */
    function itemZoneClick(k) { const t = itemTask(k); if (!t || !t.requiredItem) return;
        if (!crewJoined()) { say("Join the crew first - click the crew badge."); return; }
        if (t.requiredItemFilledByMe) { itemRemove(k); return; }
        if (t.requiredItemFilled) { say("Someone's already brought the " + nm(t.requiredItem) + "."); return; }
        if (!t.isMine) { say("Take this task first."); return; }
        const o = itemOptions(t.requiredItem); if (!o.length) { say("You don't have a " + nm(t.requiredItem) + "."); return; }
        if (o.length === 1) itemAdd(k, o[0].key); }
    function taskOf(k) { const bh = D && D.bigHeist; return bh && (bh.tasks || []).find(function (t) { return t.taskKey === k; }); }
    function taskTag(ic) { const k = ic.__tk, t = taskOf(k);
        if (TZPEND && (!t || t.isMine !== TZWAS || Date.now() - TZAT > 20000)) TZPEND = "";
        if (!crewJoined()) { ic.className = ""; ic.textContent = "JOIN THE CREW FIRST"; return; }
        if (!t) { ic.className = ""; ic.textContent = "TASK"; return; }
        if (TZPEND === k) { ic.className = "pend"; ic.innerHTML = (TZWAS ? "DROPPING" : "TAKING") + '<span class="msDots"></span>'; return; }
        if (t.isMine) { ic.className = "on"; ic.textContent = "\u2714 YOUR TASK"; return; }
        if (t.taskFull) { ic.className = ""; ic.textContent = "TAKEN"; return; }
        ic.className = ""; ic.textContent = "TAKE TASK"; }
    function taskZones() { if (PANEL) return; const cc = BLOCK && BLOCK.crewCall, bh = D && D.bigHeist;
        const on = !!(cc && cc.state === "corner" && cc.tasks && cc.tasks.length && !(D && D.heistRunning) && bh && bh.heistKey === cc.heistKey);
        let L = document.getElementById("msTaskHit");
        if (!on) { if (L) L.style.display = "none"; const t0 = document.getElementById("msTaskIcon"); if (t0) t0.style.display = "none"; const m0 = document.getElementById("msItemMenu"); if (m0) m0.style.display = "none"; return; }
        if (!L) { L = document.createElement("div"); L.id = "msTaskHit"; document.body.appendChild(L);
            const ic = document.createElement("div"); ic.id = "msTaskIcon"; document.body.appendChild(ic);
            L.addEventListener("mousemove", function (e) { const iz = e.target.closest && e.target.closest("[data-iz]"); if (iz) { ic.style.display = "none"; itemMenuShow(iz); return; } itemMenuLeave();
                const z = e.target.closest && e.target.closest("[data-tz]"); if (!z) { ic.style.display = "none"; return; } ic.__tk = z.dataset.tz; taskTag(ic); ic.style.display = "block"; ic.style.left = (e.clientX + 14) + "px"; ic.style.top = (e.clientY + 10) + "px"; });
            L.addEventListener("mouseleave", function () { ic.style.display = "none"; itemMenuLeave(); });
            L.addEventListener("click", function (e) { const iz = e.target.closest && e.target.closest("[data-iz]"); if (iz) { itemZoneClick(iz.dataset.iz); return; }
                const z = e.target.closest && e.target.closest("[data-tz]"); if (!z) return; const k = z.dataset.tz, t = taskOf(k); ic.__tk = k;
                if (!crewJoined()) { say("Join the crew first - click the crew badge."); return; }
                if (!t || TZPEND) return;
                if (t.taskFull && !t.isMine) { say("Someone's already got that one."); return; }
                send(t.isMine ? "unassignTask" : "joinTask", { taskKey: k }); TZPEND = k; TZWAS = !!t.isMine; TZAT = Date.now(); taskTag(ic); say((t.isMine ? "Dropping " : "Taking ") + nm(k) + "..."); }); }
        const r = videoRect(), sc = r.w / 1920; L.style.display = "block"; L.style.left = r.x + "px"; L.style.top = r.y + "px"; L.style.transform = "scale(" + sc + ")";
        const sig = JSON.stringify(cc.tasks);
        if (sig !== TZSIG) { TZSIG = sig; L.innerHTML = cc.tasks.map(function (z) { /* (2026-12-27) same nudge as the crew badge zone - the board sits a little left/up of its own coordinates on stream */ return '<div data-tz="' + esc(z.k) + '" style="left:' + (z.r[0] - 22) + 'px;top:' + (z.r[1] - 18) + 'px;width:' + z.r[2] + 'px;height:' + z.r[3] + 'px"></div>' +
                /* (2026-12-27) the task's item picture: hover for ADD <ITEM> (TIER) / REMOVE <ITEM> */
                (z.i && z.i.length >= 4 ? '<div data-iz="' + esc(z.k) + '" style="z-index:2;left:' + (z.i[0] - 22) + 'px;top:' + (z.i[1] - 18) + 'px;width:' + z.i[2] + 'px;height:' + z.i[3] + 'px"></div>' : ''); }).join(""); }
        itemMenuRefresh();
        const icN = document.getElementById("msTaskIcon"); if (icN && icN.style.display === "block") taskTag(icN); }
    /* (2026-12-27) clickable vote panels: while a heist vote is running, the five panels on the OBS vote screen
       (Heist Vote scene, slots 1-5: top-left, top-right, bottom-left, bottom-right, middle) become click spots */
    const VOTEZONES = [[190, 14, 412, 510], [1312, 14, 412, 510], [188, 550, 412, 510], [1313, 549, 412, 510], [758, 337, 412, 510]];
    function voteZones() { if (PANEL) return; const hv = D && D.heistVote, on = !!(hv && hv.active && hv.candidates && hv.candidates.length && (!hv.votingEndsAt || hv.votingEndsAt > Date.now() / 1000));
        let L = document.getElementById("msVoteHit");
        if (!on) { if (L) L.style.display = "none"; const ic0 = document.getElementById("msVoteIcon"); if (ic0) ic0.style.display = "none"; return; }
        if (!L) { L = document.createElement("div"); L.id = "msVoteHit"; document.body.appendChild(L);
            /* (2026-12-27) the player can hide the mouse pointer, so a VOTE icon follows the mouse over a panel instead */
            const ic = document.createElement("div"); ic.id = "msVoteIcon"; document.body.appendChild(ic);
            L.addEventListener("mousemove", function (e) { const z = e.target.closest && e.target.closest("[data-vz]"); if (!z) { ic.style.display = "none"; return; } ic.__vz = +z.dataset.vz; voteTag(ic); ic.style.display = "block"; ic.style.left = (e.clientX + 14) + "px"; ic.style.top = (e.clientY + 10) + "px"; });
            L.addEventListener("mouseleave", function () { ic.style.display = "none"; });
            L.addEventListener("click", function (e) { const z = e.target.closest && e.target.closest("[data-vz]"); if (!z) return; const hv2 = D && D.heistVote; const c = hv2 && hv2.candidates && hv2.candidates[+z.dataset.vz]; if (!c) return;
                const had = (hv2.votes && hv2.votes[userId]) || VZPICK; VZOK = ""; send("voteHeist", { heistKey: c.heistKey }).then(function (ok) { /* (2026-12-27) green as soon as the server takes the vote */ if (ok && VZPEND === c.heistKey) { VZOK = c.heistKey; VZPEND = ""; VZAT = Date.now(); } else if (!ok) VZPEND = ""; const i2 = document.getElementById("msVoteIcon"); if (i2) voteTag(i2); voteZones(); }); VZPICK = c.heistKey; VZPEND = c.heistKey; VZAT = Date.now(); ic.__vz = +z.dataset.vz; voteTag(ic); say((had && had !== c.heistKey ? "Vote changed: " : "Vote cast: ") + (c.heistName || nm(c.heistKey))); voteZones(); }); }
        const r = videoRect(), sc = r.w / 1920; L.style.display = "block"; L.style.left = r.x + "px"; L.style.top = r.y + "px"; L.style.transform = "scale(" + sc + ")";
        const icN = document.getElementById("msVoteIcon"); if (icN && icN.style.display === "block") voteTag(icN);
        const mine = (hv.votes && hv.votes[userId]) || VZPICK;
        const html = hv.candidates.slice(0, 5).map(function (c, i) { const z = VOTEZONES[i]; return '<div data-vz="' + i + '" class="' + (mine === c.heistKey ? "on" : "") + '" style="left:' + z[0] + 'px;top:' + z[1] + 'px;width:' + z[2] + 'px;height:' + z[3] + 'px"></div>'; }).join("");
        if (L.__h !== html) { L.innerHTML = html; L.__h = html; } }
    let VZPICK = "", CREWJOINED = "", VZPEND = "", VZAT = 0, CREWAT = 0, VZOK = "";
    function voteTag(ic) { const hv = D && D.heistVote, c = hv && hv.candidates && hv.candidates[ic.__vz]; if (!c) return; const srv0 = hv.votes && hv.votes[userId];
        if (VZOK && (srv0 === VZOK || Date.now() - VZAT > 30000)) VZOK = "";   /* the server's own copy has caught up (or never did) */
        const srv = VZOK || srv0;
        if (VZPEND && (srv === VZPEND || Date.now() - VZAT > 20000)) VZPEND = "";
        const pend = VZPEND === c.heistKey;
        ic.className = pend ? "pend" : srv === c.heistKey ? "on" : ""; ic.innerHTML = pend ? 'VOTING<span class="msDots"></span>' : srv === c.heistKey ? "\u2714 YOUR VOTE" : (srv || VZPEND) ? "\u21BB CHANGE VOTE" : "\u2714 VOTE"; }
    /* (2026-12-29) the Crime Board needs room: in the little panel under the stream, tell them to pop the panel out first */
    function cbTooSmall(btn) { if (!PANEL || window.innerWidth >= 600) return false;
        /* shown right under the button they pressed (the toast sits at the bottom of the sheet, out of sight) */
        let n = document.getElementById("msCbNote"); if (!n) { n = document.createElement("div"); n.id = "msCbNote"; document.body.appendChild(n); n.addEventListener("click", function () { n.style.display = "none"; }); }
        n.textContent = "The Crime Board needs more room. Pop the panel out with the arrow next to its name, then open it there.";
        const r = (btn && btn.getBoundingClientRect) ? btn.getBoundingClientRect() : { bottom: 40 };
        n.style.top = Math.max(4, Math.min(window.innerHeight - 90, r.bottom + 6)) + "px"; n.style.display = "block";
        clearTimeout(n.__t); n.__t = setTimeout(function () { n.style.display = "none"; }, 7000);
        return true; }
    function say(t) { const e = $("msToast"); if (!e) return; const ms = $("ms"); const inJ = !!(ms && ms.classList.contains("jean")); e.classList.toggle("inJean", inJ); e.textContent = t; e.style.display = "block"; clearTimeout(toastTimer); toastTimer = setTimeout(function () { e.style.display = "none"; }, 3500); }

    // ---------- talking to the backend ----------
    // window.MS_TEST_KEY: set only by Matt's local test page (my_stuff_live.html) - see TEST KEY in server.js
    /* (2026-12-28) the Crime Board (crimeboard.js, same file as the panel) asks this for the backend and the login */
    window.BigHeistPanel = { backendUrl: BACKEND_URL, getAuthHeaders: function () { return headers(); } };
    function headers() { if (window.MS_TEST_KEY) return { "X-Test-Panel": window.MS_TEST_KEY }; if (window.MS_YT_SESSION) return { "X-YT-Session": window.MS_YT_SESSION };  /* (2026-12-29) YouTube page: linked with !link <code> */ return token ? { "Authorization": "Bearer " + token } : {}; }
    function send(type, payload) {
        fastUntil = Date.now() + 8000;
        return fetch(BACKEND_URL + "/api/queue-action", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, headers()), body: JSON.stringify({ type: type, payload: payload || {} }) })
            .then(function (r) { return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok) say((b && b.message) || "Couldn't get through - try again in a moment."); return r.ok; }); })
            .catch(function () { say("Couldn't get through - try again in a moment."); return false; })
            .then(function (ok) { setTimeout(poll, 700); return ok; });
    }
    function poll() {
        if (!token && !window.MS_TEST_KEY && !window.MS_YT_SESSION) return;
        fetch(BACKEND_URL + "/api/my-data", { cache: "no-store", headers: headers() })
            .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, b: b }; }); })
            .then(function (res) {
                if (!res.ok) { lastErr = res.b && res.b.error || "error"; if (lastErr === "invalid_session" && window.bhYtRelink) { window.bhYtRelink(); return; }  /* (2026-12-29) YouTube link expired (or the server restarted): ask for a fresh !link code */ D = null; draw(); return; }
                lastErr = ""; D = res.b; userId = D.userId || userId; if (PANEL) document.body.classList.toggle("bhOffline", D.live === false);  /* (2026-12-29) panel: show is off air - panel.html shows the next-show advert instead of the sheet */ checkHaggle(); fetchBlock(); checkAch(); voteZones(); crewZone(); taskZones();
                /* (2026-12-27) a server restart forgets everyone for a moment: if this viewer had a perp, show "Reconnecting" (up to 90 s) instead of the new citizen welcome */
                try { if (D.found) { localStorage.setItem("msHadPerp_" + userId, "1"); LOSTSINCE = 0; } else if (D.removed) localStorage.removeItem("msHadPerp_" + userId); } catch (e) {}
                if (reconnecting()) { if (!LOSTSINCE) LOSTSINCE = Date.now(); if (!MSDOWN) draw(); return; }
                { const rj = realJailed(); if (PREVJAIL === false && rj && !judgeOn()) cubeSequence(); PREVJAIL = rj; }
                // first visit / still needs a mugshot: drop the sheet down by itself, once
                if (!welcomed && (D.found === false || D.pendingMugshotPick)) { welcomed = true; VIEW = "welcome"; open(true); }
                // a live alert (someone's in your pocket, a crime for a Judge, a trade offer...) opens it too
                const ov = D.panelOverride && D.panelOverride.mode;
                if (ov && URGENT[ov] && dismissedOverride !== ovKey()) { VIEW = "override"; open(true); }
                /* (2026-12-29) the bagman's sheet drops open by itself so the choice is right in front of them */
                if (D.pendingBagmanChoice && !bagmanSent && !bagOpened) { bagOpened = true; open(true); } else if (!D.pendingBagmanChoice) { bagOpened = false; bagmanSent = false; }
                if (!MSDOWN) draw();  // built even while tucked away, so it slides down already made
            })
            .catch(function () { lastErr = "offline"; });
    }
    const URGENT = { oiWarning: 1, arrestAlert: 1, distractAlert: 1, tradeIncoming: 1, wallySquadReveal: 1, findersFee: 1, offendedDenied: 1, sellOffer: 1 };
    function ovKey() { const o = D && D.panelOverride; return o ? (o.mode + ":" + (o.expiresAt || "") + ":" + (o.perpId || (o.trade && o.trade.tradeId) || "")) : ""; }
    (function loop() { poll(); setTimeout(loop, (Date.now() < fastUntil || crewBriefing() || IZPEND || TZPEND ||   /* (2026-12-27) keep checking quickly until a task/item change shows up */ WAITPICK || PICKED || VIEW === "pickgo" || VIEW === "robgo" || VIEW === "grafgo" || VIEW === "tradego") ? 1200 : (isOpen() ? 2000 : 8000)); })();  // (2026-12-27) open sheet checks every 2s (was 3s)

    // ---------- layout: sits in the top-right of the actual video, scaled to its size ----------
    function videoRect() { const w = window.innerWidth, h = window.innerHeight, ar = 16 / 9; if (w / h > ar) { const vw = h * ar; return { x: (w - vw) / 2, y: 0, w: vw, h: h }; } const vh = w / ar; return { x: 0, y: (h - vh) / 2, w: w, h: vh }; }
    /* (2026-12-27) each viewer can move the tab: press and hold MY STUFF, then drag it along the top, or down to the bottom so the sheet opens upwards. Starts top right; remembered per viewer. */
    let TABPOS = (function () { try { const p = JSON.parse(localStorage.getItem("msTabPos") || "null"); if (p && typeof p.x === "number") return { x: p.x, bottom: !!p.bottom }; } catch (e) {} return { x: 0, bottom: false }; })();
    /* (2026-12-29) panel: zoom the 370 px sheet to whatever width the panel really has (a scroll bar takes some of the 318 px) */
    function fitPanel() { const ms = $("ms"); if (!ms) return; const host = ms.parentElement || document.body, w = (host.clientWidth || document.documentElement.clientWidth) - 2; if (w > 50) ms.style.zoom = Math.min(1.5, w / 370).toFixed(4); }
    function place() { if (PANEL) { fitPanel(); return; } const r = videoRect(), s = r.w / 1920, ms = $("ms"); if (!ms) return; ms.style.transform = "scale(" + s + ")";
        TABPOS.x = Math.max(0, Math.min(1920 - 420, TABPOS.x)); ms.classList.toggle("msBottom", TABPOS.bottom); ms.classList.toggle("msPanelRight", 1920 - 24 - TABPOS.x - 370 < 380);  /* (2026-12-28) sheet over on the left: panels slide out to the right so they stay on screen */
        ms.style.right = (window.innerWidth - r.x - r.w + (24 + TABPOS.x) * s) + "px";
        if (TABPOS.bottom) { ms.style.top = "auto"; ms.style.bottom = (window.innerHeight - r.y - r.h) + "px"; } else { ms.style.bottom = "auto"; ms.style.top = r.y + "px"; }
        const sh = $("msSheet"); sh.style.maxHeight = ((r.h / s) - 40) + "px";
        if (TABPOS.bottom) { sh.style.marginTop = "0px"; sh.style.marginBottom = isOpen() ? "16px" : (-sh.offsetHeight - 1) + "px"; } else { sh.style.marginBottom = "0px"; sh.style.marginTop = isOpen() ? "16px" : (-sh.offsetHeight - 1) + "px"; } }
    let TABHOLD = 0, TABDRAG = null, TABJUST = false;
    document.addEventListener("pointerdown", function (e) { const cap = e.target.closest && e.target.closest("#msCap"); if (!cap) return;
        const sx = e.clientX, sy = e.clientY; clearTimeout(TABHOLD);
        TABHOLD = setTimeout(function () { const r = videoRect(), s = r.w / 1920; TABDRAG = { sx: sx, x0: TABPOS.x, s: s }; $("ms").classList.add("msDragging"); }, 450);
        TABDRAG = null; cap._sx = sx; cap._sy = sy; }, true);
    document.addEventListener("pointermove", function (e) { const cap = $("msCap");
        if (!TABDRAG) { if (TABHOLD && cap && cap._sx != null && Math.abs(e.clientX - cap._sx) + Math.abs(e.clientY - cap._sy) > 10) { clearTimeout(TABHOLD); TABHOLD = 0; } return; }
        const r = videoRect(); TABPOS.x = TABDRAG.x0 - (e.clientX - TABDRAG.sx) / TABDRAG.s; TABPOS.bottom = e.clientY > r.y + r.h / 2; place(); }, true);
    document.addEventListener("pointerup", function () { clearTimeout(TABHOLD); TABHOLD = 0; const cap = $("msCap"); if (cap) cap._sx = null;
        if (TABDRAG) { TABDRAG = null; TABJUST = true; $("ms").classList.remove("msDragging"); try { localStorage.setItem("msTabPos", JSON.stringify(TABPOS)); } catch (e) {} place(); setTimeout(function () { TABJUST = false; }, 300); } }, true);
    window.addEventListener("resize", function () { place(); try { voteZones(); crewZone(); taskZones(); } catch (e) {} });
    function isOpen() { const ms = $("ms"); return !!ms && ms.classList.contains("open"); }
    function open(on) { const ms = $("ms"); if (PANEL) on = true; if (on) draw(); ms.classList.toggle("open", on); place(); }

    // ---------- helpers on the real data ----------
    function statusInfo() { const now = Math.floor(Date.now() / 1000), jailed = !!D.cubeReleaseAt && D.cubeReleaseAt > now; let st = String(D.crimeStatus || "CITIZEN").toUpperCase(); if (!jailed && st.indexOf("ISOCUBE") === 0) st = "EX-CON"; const cls = st === "CITIZEN" ? "cit" : st === "EX-CON" ? "ex" : st.indexOf("ISOCUBE") === 0 ? "cube" : "want"; let left = ""; if (jailed) { const r = D.cubeReleaseAt - now; left = " " + Math.floor(r / 60) + ":" + String(r % 60).padStart(2, "0"); } return { st: st, cls: cls, left: left }; }
    function inv() { const o = D.inventory || {}; return Object.keys(o).filter(function (k) { return o[k] > 0; }); }
    function tierOf(k) { const m = String(k).match(/Tier (\d+)/); return m ? +m[1] : 1; }
    function ownsGun() { return inv().some(function (k) { return /^Gun/.test(k); }); }
    function heat() { return Math.max(0, Math.min(100, Math.round(D.personalHeat || 0))); }
    function crewOn() { return !!(D && D.assignedPerpName && !judgeOn()); }  /* (2026-12-28) an RPG crew character (Quin, Flink), on screen or watching */
    function judgeOn() { if (D.judgePlayingAsPerp) return false; return !!(D.assignedJudgeName && D.judgeIsPlaying) || !!D.isWatchingJudge; }
    function tier(n) { return n <= 20 ? "Easy" : n <= 30 ? "Routine" : n <= 45 ? "50:50" : n <= 55 ? "Hard" : n <= 70 ? "Difficult" : n <= 87 ? "Herculean" : "Near Impossible"; }
    const TIERCOL = { "Easy": "#3ce66e", "Routine": "#9be63c", "50:50": "#ffd23c", "Hard": "#ff9a3c", "Difficult": "#ff6a3c", "Herculean": "#ff3c32", "Near Impossible": "#b0102a" };
    const ROB = [["cash", "The Bank", "bank"], ["tools", "Hardware Store", "hardware"], ["tech", "Tech Store", "tech"], ["weapons", "Black Market Armory", "armory"], ["explosives", "Construction Site", "construction"], ["vehicle", "Chop Shop", "chopshop"], ["gear", "Costume Shop", "costume"], ["consumables", "Chemist", "chemist"]];
    // (2026-12-27) which robbery spots exist in the current Block (same /api/current-block the old panel used)
    let BLOCK = null, blockAt = 0;
    /* (2026-12-27) safe to call before BLOCK exists (the poll loop starts earlier in the file) */
    function crewBriefing() { try { return !!(BLOCK && BLOCK.crewCall && BLOCK.crewCall.state === "center"); } catch (e) { return false; } }
    function fetchBlock() { /* (2026-12-27) check often until you're in this heist's crew, so the badge is clickable as soon as Cranky calls for a crew */ const recruit = !!(D && !D.heistRunning && !crewJoined()); /* (2026-12-27) and while Cranky is still briefing (badge in the middle), so the corner badge and task spots arrive as soon as he finishes */ const briefing = !!(BLOCK && BLOCK.crewCall && BLOCK.crewCall.state === "center"); if (Date.now() - blockAt < (recruit || briefing ? 2500 : 30000)) return; blockAt = Date.now(); fetch(BACKEND_URL + "/api/current-block", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (b) { BLOCK = b; crewZone(); taskZones(); }).catch(function () { }); }
    function robList() { if (!BLOCK || !BLOCK.locations || !Object.keys(BLOCK.locations).length) return [];  // (2026-12-27) no place set = no jobs (Streamer.bot would refuse them anyway)
        return ROB.filter(function (r) { return !!BLOCK.locations[r[0]]; }).map(function (r) { return [r[0], BLOCK.locations[r[0]], r[2]]; }); }
    // (2026-12-27) everything Jean can find (itemcatalog.json) - suggested as you type in ASK JEAN TO FIND
    const FINDNAMES = ["Lockpick", "Crowbar", "Toolkit", "HackingRig", "Disguise", "InsideMan", "GetawayDriver", "SmokeBomb", "EMP", "Grapple", "Gun", "GetawayCar", "BlueprintScanner", "FakeIDKit", "SpyDrone", "HackingTool", "SignalJammer", "C4", "Thermite", "SafeCrackingKit", "NitroInjector", "ArmouredCar", "EmergencyVehicle", "Parachute", "GetawayVan", "Motorcycles", "Helicopter", "HoverCar", "HoverArmouredVan", "Speedboat", "Train", "CryoCase"];
    // (2026-12-27) Jean has a few ways of saying he's never heard of something (Streamer.bot sends 'Jean squints. I have never heard of X.')
    const NEVERHEARD = ["Jean shakes his head slowly. \"In all my time, I've never heard of %s.\"", "Jean squints. \"%s? Never heard of it, pal. Try something that exists.\"", "Jean scratches his chin. \"%s... is that a new kind of gun? No? Then I don't want it.\"", "Jean looks at you like you've got two heads. \"%s? Nobody's selling that in the Big Meg.\"", "Jean leans in. \"Listen. I can get you a Hover Car by Tuesday. But %s? You've lost me.\"", "Jean sighs. \"Last bloke who asked me for %s got six months in the cubes for being weird.\"", "Jean flicks through his little black book. \"%s... %s... nope. Not even under 'miscellaneous'.\"", "Jean stares. \"%s. Is that what the kids are calling it now? Get out of my shop.\"", "Jean calls out back. \"Oi! Anyone got %s?\" Silence. Someone drops a wrench. \"That's a no.\""];
    function neverHeard(msg) { const m = /^Jean squints\. I have never heard of (.*)\.$/.exec(String(msg || "")); if (!m) return msg; return NEVERHEARD[Math.floor(Math.random() * NEVERHEARD.length)].split("%s").join(m[1]); }
    let ROBJOB = null, PICKJOB = null, GRAFJOB = null, TRADEJOB = null;
    const ROBDIFF = { cash: 80, tools: 40, tech: 45, weapons: 65, explosives: 55, vehicle: 60, gear: 25, consumables: 50 };
    // (2026-12-27) chat bots aren't people - you can't trade with or pickpocket them
    const BOTS = { streamelements: 1, grumpybbot: 1, nightbot: 1, moobot: 1, streamlabs: 1, fossabot: 1, sery_bot: 1, wizebot: 1, botrixoficial: 1, soundalerts: 1, commanderroot: 1 };
    function others(forPick) { let l = (D.presentViewers || []).filter(function (v) { return !BOTS[String(v.name || "").toLowerCase()] && v.joined !== false; });  /* (2026-12-27) only people who have joined (have a My Stuff sheet) */ if (D.isTestAccount && !l.some(function (v) { return v.userId === userId; })) l = l.concat([{ userId: userId, name: D.name }]); return l.filter(function (v) { if (v.userId === userId && !D.isTestAccount) return false; if (forPick && (D.pickpocketedTargets || []).indexOf(v.userId) !== -1) return false; if (forPick && v.isLayingLow) return false; return true; }); }

    // ---------- the pieces ----------
    function heatHTML() { const h = heat(), sz = Math.round(26 + h * 0.6), hue = Math.round(55 - h * 0.55), glow = Math.round(4 + h * 0.25);
        return '<div class="msHeat"><svg viewBox="0 0 64 80" style="width:' + sz + 'px;height:' + Math.round(sz * 1.25) + 'px;filter:drop-shadow(0 0 ' + glow + 'px hsl(' + hue + ',100%,50%))' + (h >= 70 ? ';animation:msFlick .25s infinite alternate' : '') + '">' +
            '<path d="M32 2C36 18 54 26 54 48 54 66 44 78 32 78 20 78 10 66 10 48 10 36 18 30 22 20 24 30 28 34 30 34 28 22 30 12 32 2Z" fill="hsl(' + hue + ',100%,50%)"/>' +
            '<path d="M32 36C34 46 44 50 44 60 44 70 38 76 32 76 26 76 20 70 20 60 20 54 24 50 26 46 28 52 30 54 31 54 30 48 31 42 32 36Z" fill="hsl(' + (hue + 15) + ',100%,75%)"/></svg><div class="msHeatN">HEAT <b>' + h + '</b></div></div>'; }
    function head() {
        if (!D || D.found === false || (D.pendingMugshotPick && !judgeOn() && !crewOn() && !(PICKED && Date.now() - PICKED < 90000)) || (WAITPICK && Date.now() - WAITPICK < 90000)) return '<div class="msHead msNewCit" style="background-image:linear-gradient(180deg,rgba(13,17,24,0) 0%,rgba(13,17,24,0) 55%,rgba(13,17,24,.9) 100%),url(https://grumpybattersby.github.io/big-heist-extension/places/' + encodeURIComponent("MJ Block Roof.png") + ')"><div><div class="msName">New citizen</div></div></div>';
        const S = statusInfo(), J = judgeOn(), C = crewOn();
        const mug = J && D.assignedJudgeName ? JUDGES + encodeURIComponent(String(D.assignedJudgeName).replace(/^Judge\s+/i, "") + " Panel Image.png") : C ? CREWCHARS + encodeURIComponent(D.assignedPerpName + " Panel Image.png") : (PICKEDPOOL ? "https://grumpybattersby.github.io/big-heist-extension/pool/" + PICKEDPOOL + ".png" : MUGSHOTS + encodeURIComponent(picId()) + ".png?v=" + encodeURIComponent(D.mugshotVersion || "1") + "&r=" + (window.MSMUGRETRY || 0));
        return '<div class="msHead' + (J ? ' judge' : C ? ' judge crew' : '') + '"><div class="msMug"><img src="' + mug + '" onerror="this.style.visibility=\'hidden\';msMugRetry()"></div><div><div class="msName">' + esc(J && D.assignedJudgeName ? D.assignedJudgeName : C ? D.assignedPerpName : D.name) + '</div>' +
            '<div class="msSub">' + (J ? '<span class="msSt duty">' + (D.judgeIsPlaying ? 'ON SCREEN' : 'WATCHING') + '</span>' : C ? '<span class="msSt duty">' + (D.perpIsPlaying ? 'ON SCREEN' : 'WATCHING') + '</span>' : '<span class="msSt ' + S.cls + '">' + S.st + S.left + '</span>') + '</div>' +
            (J ? '' : '<div class="msStat"><span>Creds <b>' + Number(robHold() ? (pickHold() ? PICKJOB.pts0 : ROBJOB.pts0) : (D.points || 0)).toLocaleString() + '</b></span><span>Kudos <b>' + (robHold() ? (pickHold() ? PICKJOB.kudos0 : ROBJOB.kudos0) : (D.kudos || 0)) + '</b></span></div>') + '</div>' + (J ? '' : heatHTML()) + '</div>';
    }
    // no plain "Back" buttons - each way out says what you're walking away from
    const BACKLBL = { rob: "FORGET THE JOB", pick: "KEEP YOUR HANDS CLEAN", graf: "PUT THE CAN AWAY", low: "STAY ON THE STREETS", juan: "LEAVE JEAN'S", sell: "KEEP MY STUFF", find: "DON'T ASK JEAN", trade: "CALL OFF THE TRADE", vote: "LEAVE THE VOTE", snitch: "KEEP QUIET", blockwar: "STAY OUT OF IT", ach: "PUT THE TROPHIES AWAY", guide: "CLOSE THE GUIDE", mac: "LOG OFF M.A.C.", arrestAlert: "LET THEM GO", distractAlert: "STAY OUT OF IT" };
    function back(to) { const k = VIEW === "override" ? (D && D.panelOverride && D.panelOverride.mode) : VIEW; const lbl = to === "mac" ? "NEW SEARCH" : (BACKLBL[k] || "CLOSE"); return '<button class="msBack" data-go="' + (to || "sheet") + '">' + lbl + '</button>'; }
    /* (2026-12-28) "Give it 12 seconds" counts down on screen, then says you're clear */
    const NOTESEEN = {};
    function tickNote(msg) { const m = /Give it (\d+) seconds\.?/.exec(msg || ""); if (!m) return msg; if (!NOTESEEN[msg]) NOTESEEN[msg] = Date.now(); const left = parseInt(m[1], 10) - Math.floor((Date.now() - NOTESEEN[msg]) / 1000);
        return left > 0 ? msg.replace(m[0], "Give it " + left + " second" + (left === 1 ? "" : "s") + ".") : "The heat's died down. You're clear to go again."; }
    function notice() { const n = D && D.pickpocketNotice; if (VIEW === "pickgo" || VIEW === "robgo" || VIEW === "grafgo" || VIEW === "tradego" || (n && JSON.stringify(n) === PANELNOTE)) return ""; /* (2026-12-27) the crime's own panel tells the story - no copy of the text on the sheet, even after you leave the panel */ if (n && n.message && JSON.stringify(n) !== JEANNOTE && (!n.expiresAt || n.expiresAt > Date.now() / 1000)) return '<div class="msNote">' + esc(tickNote(n.message)) + '</div>'; return ""; }

    /* (2026-12-28) a bungled robbery: once the Judges' 30 seconds are up and nobody's cubed you, say you got away with it */
    let LASTROB = null;
    function noteRob(r, at) { const k = (r.jobLabel || "") + ":" + (r.expiresAt || "") + ":" + (r.outcome || ""); if (!LASTROB || LASTROB.k !== k) LASTROB = { k: k, at: at || Date.now(), ok: r.outcome === "success", label: r.jobLabel || "" }; }
    function robLuckyNote(inPanel) { if (D && D.panelOverride && D.panelOverride.mode === "robberyResult") noteRob(D.panelOverride); const L = LASTROB, age = L ? Date.now() - L.at : 0;
        if (L && realJailed()) { L.caught = true; try { localStorage.setItem("msRobCaught", L.k); } catch (e) {} }  /* (2026-12-28) cubed after it - never say "got away" */
        if (L && !L.caught) { try { if (localStorage.getItem("msRobCaught") === L.k) L.caught = true; } catch (e) {} if (D.cubeReleaseAt && D.cubeReleaseAt * 1000 > L.at - 60000) L.caught = true; }
        if (!L || L.ok || L.caught || jailed() || age < 33000 || age > 180000) return "";
        if (inPanel) L.shownInPanel = true; else if (L.shownInPanel) return "";  /* (2026-12-28) seen on the robbery panel - don't repeat it on the sheet */ return '<div class="msNote" style="color:#3ce66e">You got away with that last bungled robbery' + (L.label ? ' at ' + esc(L.label) : '') + '. Lucky.</div>'; }
    function sheet() {
        if (judgeOn()) return judgeSheet();
        const bh = D.bigHeist, laying = lowNow();
        // (2026-12-27) laying low = you're in hiding: nothing else on the sheet, just the way back out
        if (laying) return notice() + '<div class="msSec msHiding"' + (placePic() ? ' style="background-image:linear-gradient(rgba(13,17,24,.72),rgba(13,17,24,.72)),url(' + placePic() + ');background-size:cover;background-position:center"' : '') + '><h4>IN HIDING</h4><div class="msHint">You\'re keeping your head down. While you\'re in hiding:</div><div class="msLowList">&#9656; Your heat drops <b>twice as fast</b>.<br>&#9656; No crimes, no heists, and Jean won\'t deal with you.<br>&#9656; Come out whenever you like.</div><div class="msLowHeat">YOUR HEAT: <b>' + heat() + '</b>' + (heat() <= 0 ? ' &middot; all clear, safe to come out' : ' <span class="msCool">cooling off<span class="msDots"></span></span>') + '</div><div class="msActs" style="grid-template-columns:1fr;margin-top:8px"><button data-low="1">COME OUT OF HIDING</button></div></div>';
        let o = notice() + robLuckyNote();
        /* (2026-12-28) the GM on his own account (not playing a Judge or crew character): both boards, with GM Tools inside */
        if (!crewOn() && String(userId) === "807645988" && window.CrimeBoard && D.featureFlags && D.featureFlags.crimeBoard) o += '<div class="msSec msJudge"><h4>GAME MASTER</h4><div class="msActs" style="grid-template-columns:1fr 1fr"><button data-cboard="1">CRIME BOARD</button><button data-pboard="1">PERP BOARD</button></div></div>';
        if (crewOn()) o += '<div class="msSec msJudge"><h4>YOUR CHARACTER</h4><div class="msTask"><b style="color:#ffcc00">' + esc(D.assignedPerpName) + '</b> &middot; ' + (D.perpIsPlaying ? '<b style="color:#3ce66e">on screen now</b>' : 'not playing right now, you\'re watching. When a crime kicks off and the Judges are slow, you\'ll get the chance to run the crook off.') + '</div>' +
            '<div class="msActs" style="margin-top:8px"><button data-go="mac">M.A.C.</button>' + (window.CrimeBoard && D.featureFlags && D.featureFlags.crimeBoard ? '<button data-pboard="1">CRIME BOARD</button>' : '') + (!D.perpIsPlaying ? '<button data-panon="1">PLAY PERP</button>' : '') + '</div></div>';  /* (2026-12-28) crew characters, same idea as YOUR JUDGE */
        if (D.isPerpAccount && D.perpPlayingAnonymous) o += '<div class="msSec"><div class="msActs" style="grid-template-columns:1fr"><button data-panon="1">PLAY AS ' + esc(String(D.perpCharacterName || "MY CHARACTER").toUpperCase()) + '</button></div></div>';  /* (2026-12-28) and the way back */
        if (D.heistVote && D.heistVote.active && D.heistVote.candidates && D.heistVote.candidates.length && (!D.heistVote.votingEndsAt || D.heistVote.votingEndsAt > Date.now() / 1000)) o += '<div class="msSec"><div class="msActs" style="grid-template-columns:1fr"><button data-go="vote" class="hot">VOTE FOR TONIGHT\'S HEIST</button></div></div>';
        if (D.snitchLine && D.snitchLine.active) o += '<div class="msSec"><div class="msActs" style="grid-template-columns:1fr"><button data-go="snitch" class="hot">SNITCH LINE IS OPEN</button></div></div>';
        if (D.blockWar && D.blockWar.active) o += '<div class="msSec"><div class="msActs" style="grid-template-columns:1fr"><button data-go="blockwar" class="hot">BLOCK WAR!</button></div></div>';
        const sk = D.skills || {};
        { const pp = placePic(); o += '<div class="msPlaceBg"' + (pp ? ' style="background-image:linear-gradient(rgba(13,17,24,.72),rgba(13,17,24,.72)),url(' + pp + ')"' : '') + '>'; o += '<div class="msSec"><h4>SKILLS</h4><div class="msSkills">' + Object.keys(sk).sort().map(function (k) { const v = sk[k]; return '<div class="msSk"><span class="n">' + esc(nm(k)) + '</span><span class="bar"><i style="width:' + Math.min(100, v * 100 / 30) + '%"></i></span><span class="v">' + v + '</span></div>'; }).join("") + '</div></div>';
        o += '<div class="msSec"><h4>ITEMS</h4><div class="msItems">' + (inv().length ? inv().map(function (k) { const q = D.inventory[k], t = tierOf(k); return '<span class="msIt">' + ipic(k) + esc(nm(k)) + (q > 1 ? ' <em>x' + q + '</em>' : '') + (t > 1 ? ' <i class="tier">T' + t + '</i>' : '') + '</span>'; }).join("") : '<span class="msHint">Nothing on you.</span>') + '</div></div>';
        o += '<div class="msSec"><h4>LAST CRIME</h4><div class="msTask">' + (D.lastCrime ? esc(D.lastCrime) : 'No record on file.') + '</div></div>'; o += '<div class="msSec" style="padding-bottom:11px"><h4>CRIMES</h4></div></div>'; }  /* (2026-12-27) the current place, dark, behind skills, items, last crime and the CRIMES heading */
        o += '<div class="msSec" style="padding-top:3px"><div class="msActs">' + [["rob", "ROBBERY"], ["pick", "PICKPOCKET"], ["graf", "GRAFFITI"], ["low", laying ? "HIDING" : "LAY LOW"], ["trade", "TRADE"], ["juan", "JEAN'S"]].map(function (a) { const off = laying && (a[0] === "rob" || a[0] === "pick" || a[0] === "graf"); return '<button data-go="' + a[0] + '"' + (off ? ' disabled' : '') + '>' + a[1] + '</button>'; }).join("") + '</div></div>';
        o += '<div class="msSec" style="padding-top:0"><div class="msActs" style="grid-template-columns:1fr 1fr"><button data-go="ach">ACHIEVEMENTS</button><button data-go="guide">ITEM GUIDE</button></div></div>';
  /* (2026-12-28) RPG perp players get M.A.C. too (who's who); plain viewers don't */
  /* (2026-12-28) the Perps' own board, RPG perp players only */
        o += heistCard(bh);  /* (2026-12-27) Big Heist sits at the bottom, under the crimes */
        if (D.isJudgeAccount && D.judgePlayingAsPerp) o += '<div class="msSec"><div class="msActs" style="grid-template-columns:1fr"><button data-jperp="1">PLAY AS JUDGE</button></div></div>';  /* (2026-12-28) a judge playing their perp can switch back */
        return o;
    }
    function heistCard(bh) {
        if (!bh) return '<div class="msSec"><h4>BIG HEIST</h4><div class="msTask">' + (D && D.heistRunning ? 'The job\'s going down right now. Watch the stream.' : 'No heist on right now.') + '</div></div>';  /* (2026-12-29) during the finale bigHeist is gone but heistRunning is on */
        const f = bh.isInCrew && CREWLOGO[bh.crewName], bg = f ? CREWS + encodeURIComponent(f) : (HEIST_IMAGES[bh.heistKey] ? HEISTS + HEIST_IMAGES[bh.heistKey] : "");
        const need = (bh.tasks || []).filter(function (t) { return t.requiredItem; }).map(function (t) { const ok = !!t.requiredItemFilled; return '<span class="' + (ok ? 'ok' : '') + '">' + (ok ? '&#10003; ' : '') + esc(nm(t.requiredItem)) + '</span>'; }).join("");
        return '<div class="msHeistCard" style="background-image:url(\'' + bg + '\')"><h4>BIG HEIST</h4><div class="msHN">' + esc(bh.heistName || "Big Heist") + '</div>' +
            '<div class="msTask">' + (bh.isInCrew ? 'In <b>' + esc(bh.crewName || "the crew") + '</b>' + (bh.myTaskKey ? ' &middot; task: <b>' + esc(nm(bh.myTaskKey)) + '</b>' : ' &middot; no task yet') : 'Not in the crew yet') + '</div>' +
            (need ? '<div class="msHI">' + need + '</div>' : '') + '<div class="msActs" style="grid-template-columns:1fr"><button data-go="heist">OPEN BIG HEIST</button></div></div>';
    }
    function skillsHTML() { const sk = D.skills || {}; return '<div class="msSec"><h4>SKILLS</h4><div class="msSkills">' + Object.keys(sk).sort().map(function (k) { const v = sk[k]; return '<div class="msSk"><span class="n">' + esc(nm(k)) + '</span><span class="bar"><i style="width:' + Math.min(100, v * 100 / 30) + '%"></i></span><span class="v">' + v + '</span></div>'; }).join("") + '</div></div>'; }
    /* (2026-12-28) the judge's own skills: Investigation (counts as 10 until it's set, capped 50) and Capture (starts at 0, capped 30) */
    function judgeSkillsHTML() { const sk = D.skills || {}, inv = typeof sk.Investigation === "number" ? sk.Investigation : 10, cap = typeof sk.Capture === "number" ? sk.Capture : 0;
        return '<div class="msSec msJudge"><h4>JUDGE SKILLS</h4><div class="msSkills">' + [["Investigation", inv, 50], ["Capture", cap, 30]].map(function (r) { return '<div class="msSk"><span class="n">' + r[0] + '</span><span class="bar"><i style="width:' + Math.min(100, r[1] * 100 / r[2]) + '%"></i></span><span class="v">' + r[1] + '</span></div>'; }).join("") + '</div></div>'; }
    /* (2026-12-28) a judge's whole sheet sits over the place they're in, top to bottom, with the judge on top of it */
    function judgeBg() { const sh = $("msSheet"); if (!sh) return; const on = !!(D && D.found !== false && judgeOn()), pp = on ? placePic() : "";
        $("ms").classList.toggle("msJudgeBg", on); const bg = pp ? 'linear-gradient(rgba(13,17,24,.72),rgba(13,17,24,.72)),url(' + pp + ')' : ""; if (sh.style.backgroundImage !== bg) sh.style.backgroundImage = bg; }
    /* (2026-12-28) Crime Board: only the Judges playing in the RPG (linked to a judge character), when the crimeBoard flag is on */
    function crimeOk() { return !!(window.CrimeBoard && D && D.assignedJudgeName && D.featureFlags && D.featureFlags.crimeBoard); }
    /* (2026-12-28) M.A.C. guesses what you're typing: the people, places and items M.A.C. knows (the same list the Crime Board uses - players only) */
    /* (2026-12-28) a M.A.C. record's picture (person, place or item, named exactly after the record) goes at the top of the side panel, like the panel shows it */
    function macPic() { const ov = D && D.panelOverride; if (!ov || ov.mode !== "macRecordDetail" || !ov.name) return ""; if (macWaiting(ov)) return "";  /* still loading the next record: Sector House, not the last person */
        const base = { person: "people", place: "places", item: "mac-items" }[ov.type]; return base ? "https://grumpybattersby.github.io/big-heist-extension/" + base + "/" + encodeURIComponent(ov.name).replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/'/g, "%27") + ".png?v=3x" : ""; }  /* ?v=3x: skip copies of the old small pictures cached before 2026-12-28 */
    function macGot(ov) { return MACWANT && (MACWANT.name ? ov.mode === "macRecordDetail" && ov.name === MACWANT.name : ov.mode === MACWANT.mode); }
    function macWaiting(ov) { return !!(MACWANT && Date.now() - MACWANT.at < 8000 && !macGot(ov)); }
    let MACH = 0;
    /* (2026-12-28) the Crime Board grows out from behind the sheet, from the button you clicked, then comes to the front */
    function cbFly(e) { const cb = document.getElementById("cb"); if (!cb) return; cb.classList.remove("cbFly", "cbBack", "cbFromLeft"); cb.hidden = false; void cb.offsetWidth;  /* (2026-12-28) measure with no animation left over from the last open/close */ const r = cb.getBoundingClientRect(), sh = ($("msSheet") || $("ms")).getBoundingClientRect();
        /* (2026-12-28) start small behind the character sheet, grow out diagonally past it, then slide back into place in front */
        const dx = (sh.left + sh.width / 2) - (r.left + r.width / 2), dy = (sh.top + sh.height / 2) - (r.top + r.height / 2), L = Math.max(1, Math.hypot(dx, dy));
        cb.style.transformOrigin = "50% 50%"; cb.style.setProperty("--cbx", Math.round(dx) + "px"); cb.style.setProperty("--cby", Math.round(dy) + "px"); const clearX = (sh.left + sh.width / 2 > r.left + r.width / 2) ? (sh.left - r.right - 30) : (sh.right - r.left + 30);  /* far enough out that it fully clears the sheet before coming to the front */ cb.style.setProperty("--cbox", Math.round(clearX) + "px"); cb.style.setProperty("--cboy", "0px");
        cb.classList.remove("cbFromLeft"); cb.classList.remove("cbFly"); void cb.offsetWidth; cb.classList.add("cbFly"); }
    let MACNAMES = null, MACRECS = [], MACASK = 0, MACWANT = null, MACTOP = "";
    function macKind(n) { const r = MACRECS.find(function (x) { return x.name === n; }); return r ? (r.kind === "robot" ? "person" : r.kind) : ""; }
    /* (2026-12-28) under a record: everything else in M.A.C. that mentions it */
    /* (2026-12-28) Matt's "don't link" list: mac-nolink.json in the big-heist-extension repo, e.g. { "Billy-Bob Boblett": ["Robin"] } - works both ways */
    let NOLINK = {}, NOLINKAT = 0;
    function noLinkLoad() { if (Date.now() - NOLINKAT < 300000) return; NOLINKAT = Date.now();
        fetch("https://grumpybattersby.github.io/big-heist-extension/mac-nolink.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) { const o = {}; Object.keys(j || {}).forEach(function (k) { if (k.charAt(0) === "_") return; (Array.isArray(j[k]) ? j[k] : [j[k]]).forEach(function (v) { const a = String(k).toLowerCase(), b = String(v).toLowerCase(); o[a + "|" + b] = 1; o[b + "|" + a] = 1; }); }); NOLINK = o; }).catch(function () {}); }
    function macXref(ov) { const n = String(ov.name || ""); if (!n || !MACRECS.length) return ""; noLinkLoad();
        /* both ways, from the story text too: names this record mentions, and records that mention it ("The Batman" also matches "Batman"); whole words only */
        const key = function (x) { return String(x).toLowerCase().replace(/^the\s+/, "").trim(); }, me = key(n);
        const has = function (txt, k) { return new RegExp("(^|[^a-z0-9])" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9])").test(txt); };
        const mine = (String(ov.subHeading || "") + " " + String(ov.details || "") + " " + String(ov.additionalInfo || "")).toLowerCase();
        const hits = MACRECS.filter(function (r) { if (r.name === n) return false; if (NOLINK[n.toLowerCase() + "|" + String(r.name).toLowerCase()]) return false;
            const k = key(r.name); if (k.length < 3) return false; const theirs = (String(r.details || "") + " " + String(r.sub || "")).toLowerCase();
            return has(mine, k) || (me.length >= 3 && has(theirs, me)); }).slice(0, 12);
        return hits.length ? '<div class="msHint" style="margin-top:8px;color:#9fb3c8">ALSO IN M.A.C.</div><div class="msList">' + hits.map(function (r) { return '<button data-macrec="' + esc(r.name) + '" data-mact="' + esc(r.kind === "robot" ? "person" : r.kind) + '">' + esc(r.name) + '</button>'; }).join("") + '</div>' : ""; }
    function macList() {
        if (!MACNAMES && Date.now() - MACASK > 60000) { MACASK = Date.now();
            fetch(BACKEND_URL + "/api/crimeboard?rev=x&cat=", { cache: "no-store", headers: headers() }).then(function (r) { return r.ok ? r.json() : null; }).then(function (b) {
                const rs = (b && b.catalog) || []; if (!rs.length) return;
                MACRECS = rs.filter(function (r) { return /^(person|robot|place|item)$/.test(r.kind) && r.name; }); MACNAMES = MACRECS.map(function (r) { return String(r.name); }).sort();
                const dl = $("msMacList"); if (dl) dl.innerHTML = MACNAMES.map(function (n) { return '<option value="' + esc(n) + '">'; }).join("");
            }).catch(function () {}); }
        return '<datalist id="msMacList">' + (MACNAMES || []).map(function (n) { return '<option value="' + esc(n) + '">'; }).join("") + '</datalist>';
    }
    function judgeSheet() {
        const pp = placePic();  /* (2026-12-28) skills, then the tools, over the current place - same look as the perp sheet */
        return notice() + '<div class="msSec msJudge"><h4>YOUR JUDGE</h4><div class="msTask"><b style="color:#ffcc00">' + esc(D.assignedJudgeName || "Judge") + '</b> &middot; ' + (D.judgeIsPlaying ? '<b style="color:#3ce66e">on screen now</b>' : 'not playing right now, you\'re watching') + '</div></div>' +
            judgeSkillsHTML() +
            '<div class="msSec msJudge"><h4>JUDGE TOOLS</h4><div class="msActs"><button data-go="mac">M.A.C.</button>' + (D.judgeIsPlaying ? '<button data-radio="1">RADIO</button>' : '') + '<button data-jperp="1">PLAY PERP</button>' + (crimeOk() ? '<button data-cboard="1">CRIME BOARD</button>' : '') + '</div></div>';
    }


    // (2026-12-27) candidate pictures can 404 for a minute while GitHub Pages catches up, and the browser then caches that 404 -
    // so when one fails, bump a counter in the URL every 4s so the next redraw asks for a fresh copy
    window.msMugRetry = function () { const now = Date.now(); if (window.MSMUGLAST && now - window.MSMUGLAST < 4000) return; window.MSMUGLAST = now; window.MSMUGRETRY = (window.MSMUGRETRY || 0) + 1; };
    function view() {
        if (!D) return '<div class="msSec"><div class="msHint">' + (lastErr === "identity_not_shared" ? 'Click the puzzle piece under the video and share your Twitch ID to see your character sheet.' : lastErr === "offline" ? 'Can\'t reach the game right now.' : 'Loading...' + (lastErr ? ' (' + esc(lastErr) + ')' : '')) + '</div>' + (lastErr === "identity_not_shared" ? '<div class="msActs" style="grid-template-columns:1fr"><button data-share="1">SHARE MY ID</button></div>' : '') + '</div>';
        if (pending) return '<div class="msSec' + (pending.bg ? ' msRobBg' : '') + '"' + (pending.bg ? ' style="background-image:linear-gradient(rgba(13,17,24,.45),rgba(13,17,24,.85)),url(' + pending.bg + ')"' : '') + '><h4>' + esc(pending.title) + '</h4><div class="msBig">' + esc(pending.text) + '</div></div>';
        // (2026-12-27) after picking Male/Female, keep saying "Getting you sorted" until the 3 faces are actually ready (up to 90s), instead of dropping back to the gender buttons
        if (WAITPICK && !D.pendingMugshotPick && Date.now() - WAITPICK < 90000) return '<div class="msSec"><h4>WELCOME</h4><div class="msBig">Getting you sorted...</div><div class="msHint">Lining up some faces for ya.</div></div>';
        if (WAITPICK && D.pendingMugshotPick) WAITPICK = 0;
        // (2026-12-27) after picking a face, hold the welcome in the sheet for a few seconds so it isn't missed
        if (WELCOMEUNTIL && Date.now() < WELCOMEUNTIL) return '<div class="msSec"><h4>WELCOME TO SECTOR 21</h4><div class="msBig">Welcome to Sector 21, citizen.<br>Don\'t break the law.</div></div>';
        // (2026-12-27) after picking a face, the booking takes a few seconds - say so instead of leaving the faces up
        if (PICKED && !D.pendingMugshotPick) PICKED = 0;
        if (jailed() && !judgeOn()) { const r = Math.max(0, Math.floor(D.cubeReleaseAt - Date.now() / 1000));
            const cp = cubePic(); let art = cubeArt(cp.src, r); if (cp.mug) art = art.replace('<div class="tv"><img ', '<div class="tv"><img class="mugfb" ');
            const rn = D.pickpocketNotice, resetNote = rn && rn.message && /^ACCOUNT RESET/.test(rn.message) && (!rn.expiresAt || rn.expiresAt > Date.now() / 1000) ? '<div class="msNote" style="margin:6px 8px">' + esc(rn.message) + '</div>' : '';  /* (2026-12-28) Reset Player: say why they're in the cubes */
            return resetNote + '<div class="msCube">' + art + '</div>'; }
        if (reconnecting()) { if (VIEW === "welcome") VIEW = "sheet"; return '<div class="msSec"><h4>RECONNECTING</h4><div class="msBig">Reconnecting...</div><div class="msHint">Pulling your file back up, citizen. Hang tight.</div></div>'; }
        if (VIEW === "override") { const h = overrideView(); if (h) return h; VIEW = "sheet"; }
        if (VIEW === "welcome") { const w = welcomeView(); if (w) return w; VIEW = "sheet"; }
        // still choosing a mugshot? keep showing the pick, whatever else happened (2026-12-27)
        if (D.pendingMugshotPick && VIEW !== "override" && !(PICKED && Date.now() - PICKED < 90000)) { const w = welcomeView(); if (w) return w; }
        if (D.found === false) return welcomeView();
        if (D.pendingBagmanChoice && !bagmanSent) return '<div class="msSec"><h4>YOU\'RE THE BAGMAN</h4><div class="msBig" style="animation:none;padding:12px 4px;font-size:17px">You\'re holding the whole haul.<br>Meet the crew at the rendezvous...<br>or double cross them?</div><div class="msActs" style="grid-template-columns:1fr 1fr"><button data-honour="1">MEET AT THE RENDEZVOUS</button><button data-cross="1">DOUBLE CROSS</button></div></div>';
        switch (VIEW) {
            case "rob": { const g = ownsGun() && useGun ? 15 : 0;
                return '<div class="msSec"><h4>ROBBERY</h4><div class="msHint">' + (BLOCK && BLOCK.block ? 'Block: <b style="color:#ffcc00">' + esc(BLOCK.block) + '</b>. ' : '') + 'Pick a place to hit. Harder jobs pay more.</div>' + (ownsGun() ? '<label class="msGun"><input type="checkbox" data-gun ' + (useGun ? 'checked' : '') + '> Bring the gun (easier, but more heat)</label>' : '') +
                    '<div class="msList">' + (robList().length ? '' : '<div class="msHint">No place selected.</div>') + robList().map(function (r) { const t = tier(Math.max(1, ROBDIFF[r[0]] - g)); return '<button class="msRobRow" data-rob="' + r[0] + '" style="background-image:linear-gradient(90deg,rgba(10,14,20,.42) 30%,rgba(10,14,20,0)),url(' + ROBS + 'robbery-' + r[2] + '.png)"><span>' + r[1] + '</span><i style="background:' + TIERCOL[t] + '">' + t + '</i></button>'; }).join("") + '</div>' + back() + '</div>'; }
            case "grafgo": { const G = GRAFJOB || { size: "small", t: Date.now() }; const n = D && D.pickpocketNotice; let isNew = n && n.message && JSON.stringify(n) !== G.noteBefore; if (isNew && n && !n.pending) { PANELNOTE = JSON.stringify(n); G.note = n.message; } else if (G.note) isNew = true; const waited = Date.now() - G.t;  /* (2026-12-28) keep the note once seen; its countdown ticks */
                const btns = '<div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-go="graf">TAG AGAIN</button><button data-go="sheet">PUT THE CAN AWAY</button></div>';
                return '<div class="msSec"><h4>GRAFFITI</h4><div class="msBig" style="animation:none;padding:6px 4px;font-size:16px">Shaking the can for a <b style="color:#ffcc00">' + esc(G.size) + '</b> tag...</div>' + (isNew ? '<div class="msBig" style="animation:none;padding:6px 4px;font-size:16px">' + esc(tickNote(G.note || n.message)) + '</div>' + btns : (waited > 30000 ? '<div class="msHint">No word yet. Check back in a bit.</div>' + btns : '<div class="msHint">Keep an eye out for Judges...</div>')) + '</div>'; }
            case "pickgo": { const P = PICKJOB || { name: "them", t: Date.now() }; const n = D && D.pickpocketNotice; const isNew = n && n.message && JSON.stringify(n) !== P.noteBefore; if (isNew && n && !n.pending) PANELNOTE = JSON.stringify(n);
                const bgS = P.bg ? ' style="background-image:linear-gradient(rgba(13,17,24,.45),rgba(13,17,24,.85)),url(' + P.bg + ')"' : '';
                const btns = '<div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-go="pick">PICK ANOTHER POCKET</button><button data-go="sheet">WALK AWAY</button></div>';
                const waited = Date.now() - P.t;
                return '<div class="msSec' + (SIDE ? '' : ' msRobBg') + '"' + (SIDE ? '' : bgS) + '><h4>PICKPOCKET</h4><div class="msBig" style="animation:none;padding:6px 4px;font-size:16px">Sidling up to <b style="color:#ffcc00">' + esc(P.name) + '</b>...</div>' +
                    /* (2026-12-27) say what's happening while you wait: hand goes in, then (on a fumble) "Will they notice?" while they get their chance to shout Oi */
                    (isNew && !n.pending ? '<div class="msBig" style="animation:none;padding:6px 4px;font-size:16px">' + esc(tickNote(n.message)) + '</div>' + btns :
                     isNew && n.pending ? '<div class="msHint" style="font-size:14px;color:#e8eef6">You slip a hand into ' + esc(P.name) + '\'s pocket...</div><div class="msBig" style="animation:none;padding:6px 4px;font-size:16px;color:#ffb347">' + esc(n.message) + '<span class="msDots"></span></div>' :
                     (waited > 30000 ? '<div class="msHint">No word yet. Check back in a bit.</div>' + btns : '<div class="msHint" style="font-size:14px;color:#e8eef6">Hands in pockets, eyes down<span class="msDots"></span></div>' + (waited > 2500 ? '<div class="msHint" style="font-size:14px;color:#e8eef6">You slip a hand into ' + esc(P.name) + '\'s pocket<span class="msDots"></span></div>' : ''))) + '</div>'; }
            case "pick": { const l = others(true); return '<div class="msSec"><h4>PICKPOCKET</h4><div class="msHint">Who are you lifting from? Only people watching right now.</div><div class="msList">' + (l.length ? l.map(function (v) { return '<button data-pick="' + esc(v.userId) + '" data-pn="' + esc(v.name) + '"><span>' + esc(v.name) + '</span></button>'; }).join("") : '<div class="msHint">Nobody to lift from right now.</div>') + '</div>' + back() + '</div>'; }
            case "tradego": { const T = TRADEJOB || { name: "them", t: Date.now() }; const n = D && D.pickpocketNotice; const isNew = n && n.message && JSON.stringify(n) !== T.noteBefore; if (isNew && n && !n.pending) PANELNOTE = JSON.stringify(n);
                const btns = '<div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-go="trade">TRADE AGAIN</button><button data-go="sheet">DONE</button></div>';
                if (isNew) JEANNOTE = JSON.stringify(n);
                return '<div class="msSec"><h4>TRADE</h4><div class="msBig" style="animation:none;padding:6px 4px;font-size:16px">Offer sent to <b style="color:#ffcc00">' + esc(T.name) + '</b>.</div>' +
                    (isNew ? '<div class="msBig" style="animation:none;padding:6px 4px;font-size:16px">' + esc(n.message) + '</div>' + btns : '<div class="msHint">Waiting to hear back' + (Date.now() - T.t > 30000 ? ' - they might be thinking it over.' : '...') + '</div>' + btns) + '</div>'; }
            case "graf": return '<div class="msSec"><h4>GRAFFITI</h4><div class="msHint">Bigger tags score more but are easier to spot.</div><div class="msList">' + [["small", "Small"], ["medium", "Medium"], ["large", "Large"]].map(function (g) { return '<button data-graf="' + g[0] + '"><span>' + g[1] + '</span></button>'; }).join("") + '</div>' + back() + '</div>';
            case "low": { const hi = D.heatReducingItems || {};
                return '<div class="msSec"' + (placePic() ? ' style="background-image:linear-gradient(rgba(13,17,24,.72),rgba(13,17,24,.72)),url(' + placePic() + ');background-size:cover;background-position:center"' : '') + '><h4>LAY LOW</h4><div class="msHint">' + (D.isLayingLow ? 'You\'re laying low. Crimes are off until you come back out.' : 'Go quiet for a while so the heat dies down. No crimes while you\'re laying low.') + '</div><div class="msList"><button data-low="1"><span>' + (D.isLayingLow ? 'COME OUT OF HIDING' : 'START LAYING LOW') + '</span></button></div>' +
                    (Object.keys(hi).length ? '<div class="msHint" style="margin-top:10px">Or burn an item to drop your heat now:</div><div class="msList">' + Object.keys(hi).map(function (k) { return '<button data-heat="' + esc(k) + '"><span>' + ipic(k) + esc(nm(k)) + '</span><i style="background:#50e6ff;color:#06202a">-' + hi[k] + ' heat</i></button>'; }).join("") + '</div>' : '') + back() + '</div>'; }
            case "juan": { const sh = D.shopListing || [];
                return '<div class="msSec"><h4>JEAN\'S EMPORIUM</h4><div class="msHint">Jean taps the counter. "If it\'s on the shelf it has a price."</div><div class="msList">' + (sh.length ? sh.map(function (it, i) { return '<button data-buy="' + i + '"' + (it.price > (D.points || 0) ? ' disabled' : '') + '><span>' + ipic(it.name) + esc(nm(it.name)) + (it.quantity > 1 ? ' <em>x' + it.quantity + '</em>' : '') + '</span><i style="background:#ffcc00">' + it.price + ' cr</i></button>'; }).join("") : '<div class="msHint">Jean\'s shelves are bare right now.</div>') + '</div>' +
                    '<div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-go="find">ASK JEAN TO FIND</button><button data-go="sell">SELL AN ITEM</button></div>' + back() + '</div>'; }
            case "robgo": { const J = ROBJOB || { label: "the job", t: Date.now() }; const ov = D && D.panelOverride;
                // (2026-12-27) the job's picture fills the background, so you can see where you're hitting
                const robBg = J.pic ? ' style="background-image:linear-gradient(rgba(13,17,24,.5),rgba(13,17,24,.82)),url(' + ROBS + 'robbery-' + J.pic + '.png)"' : '';
                let res = ov && ov.mode === "robberyResult" && ovKey() !== J.ovBefore ? ov : null;
                if (res) { J.res = res; if (!J.resAt) J.resAt = Date.now(); noteRob(res, J.resAt); } else if (J.res) res = J.res;  /* (2026-12-28) once the result's in, keep showing it - never fall back to "No word yet" */
                const n = D && D.pickpocketNotice; let noteNew = n && n.message && JSON.stringify(n) !== J.noteBefore; if (noteNew) { PANELNOTE = JSON.stringify(n); J.note = n.message; } else if (J.note) noteNew = true;  /* (2026-12-28) keep the note once seen, even after it expires */
                let lines = ['<div class="msBig" style="animation:none;padding:6px 4px;font-size:16px">You head for <b style="color:#ffcc00">' + esc(J.label) + '</b>...</div>'];
                const outBtns = '<div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-robagain="1">ANOTHER JOB</button><button data-robdone="1">WALK AWAY</button></div>';
                if (noteNew && !res) return '<div class="msSec' + (SIDE ? '' : ' msRobBg') + '"' + (SIDE ? '' : robBg) + '><h4>ROBBERY</h4>' + lines.join("") + '<div class="msNote">' + esc(tickNote(J.note)) + '</div>' + robLuckyNote(true) + outBtns + '</div>';
                if (!res) { const waited = Date.now() - J.t; return '<div class="msSec' + (SIDE ? '' : ' msRobBg') + '"' + (SIDE ? '' : robBg) + '><h4>ROBBERY</h4>' + lines.join("") + '<div class="msHint">' + (waited > 30000 ? 'No word yet. Check back in a bit.' : 'Casing the place<span class="msDots"></span>') + '</div>' + (waited > 30000 ? outBtns : '') + '</div>'; }
                if (!J.started) { J.started = Date.now(); }
                const st = Math.floor((Date.now() - J.started) / 1600), ok = res.outcome === "success", nmP = esc((crewOn() && D.assignedPerpName) || res.perpName || D.name || "You"), tierW = esc(res.difficultyTier || (res.isHardJob ? "Hard" : "Easy"));
                lines = ['<div class="msBig" style="animation:none;padding:4px;font-size:15px">' + nmP + ' robs <b style="color:#ffcc00">' + esc(res.jobLabel || J.label) + '</b>. Will it go well?</div>'];
                if (st >= 1) lines.push('<div class="msHint" style="font-size:14px;color:#e8eef6">' + nmP + (res.hasGun ? ' goes in armed' : ' sizes up the job') + ', rated <b style="color:#ffcc00">' + tierW + '</b>.</div>');
                if (st >= 2) lines.push('<div class="msHint" style="font-size:14px;color:#e8eef6">Here comes the roll....</div>');
                if (st >= 3) lines.push('<div class="msBig" style="animation:none;padding:4px;font-size:17px;color:' + (ok ? '#3ce66e' : '#ff5a5a') + '">' + (ok ? 'SUCCESS! "Never in doubt."' : 'IT WENT WRONG. "Are there any Judges about?"') + '</div>');
                if (st >= 4 && res.resultLine) lines.push('<div class="msHint" style="font-size:14px;color:#e8eef6">' + esc(res.resultLine) + '</div>');
                const unseen = /nobody noticed/i.test(res.resultLine || "");  /* (2026-12-28) nobody noticed = no Judges were called, so don't say they were */
                if (st >= 4 && !ok) lines.push(!unseen && (Date.now() - J.resAt < 33000 || jailed()) ? '<div class="msHint" style="font-size:14px;color:#ffcc00">The Judges have been called. Keep your head down<span class="msDots"></span></div>' : '<div class="msBig" style="animation:none;padding:4px;font-size:16px;color:#3ce66e">Nobody came. You got lucky this time.</div>' + (robLuckyNote(true), ''));  /* (2026-12-28) tell them how it ended */
                return '<div class="msSec' + (SIDE ? '' : ' msRobBg') + '"' + (SIDE ? '' : robBg) + '><h4>ROBBERY</h4>' + lines.join("") + (st >= 4 ? outBtns : '') + '</div>'; }
            case "hwait": return '<div class="msSec"><h4>HAGGLING</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">' + esc(HG ? HG.line : "") + '</div><div class="msHint">Jean counts it slowly, eyes on you the whole time...</div></div>';
            case "hdone": { const r = HG || {}; const tierTxt = r.got && /\(([^)]+)\)/.test(r.got) ? '<div class="msHint">You got: <b style="color:#ffcc00">' + esc(nm(r.got)) + '</b></div>' : '';
                return '<div class="msSec"><h4>DEAL DONE</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">' + esc(r.result || "") + '</div>' + tierTxt + '<div class="msActs" style="grid-template-columns:1fr 1fr 1fr;margin-top:8px"><button data-go="find">FIND</button><button data-go="sell">SELL</button><button data-go="sheet">LEAVE JEAN\'S</button></div></div>'; }
            case "sell": if (!inv().length) return '<div class="msSec"><h4>SELL AN ITEM</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">Jean looks you up and down. "You\'ve got nothing I want to buy."</div><div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-go="find">ASK JEAN TO FIND</button><button data-go="sheet">LEAVE JEAN\'S</button></div></div>';
                return '<div class="msSec"><h4>SELL AN ITEM</h4><div class="msHint">Show Jean what you\'ve got. He\'ll name a price first.</div><div class="msList">' + inv().map(function (k) { return '<button data-sell="' + esc(k) + '"><span>' + ipic(k) + esc(nm(k)) + (D.inventory[k] > 1 ? ' <em>x' + D.inventory[k] + '</em>' : '') + (tierOf(k) > 1 ? ' <i class="tier">T' + tierOf(k) + '</i>' : '') + '</span></button>'; }).join("") + '</div><div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-go="find">ASK JEAN TO FIND</button><button data-go="sheet">LEAVE JEAN\'S</button></div></div>';
            case "find": { const fn = D && D.pickpocketNotice; if (FINDING && fn && fn.message && JSON.stringify(fn) !== FINDNOTE) { FINDING = 0; JEANSAID = neverHeard(fn.message); JEANNOTE = JSON.stringify(fn); } }  // (2026-12-27) Jean's answer ("never heard of it") shows here, not on the sheet
                if (FINDING && Date.now() - FINDING < 20000) return '<div class="msSec"><h4>ASK JEAN TO FIND</h4><div class="msHint">Jean\'s on the phone, making a few calls. Hang tight.</div><div class="msActs" style="grid-template-columns:1fr;margin-top:8px"><button data-go="sheet">LEAVE JEAN\'S</button></div></div>';  // (2026-12-27) no second ask while he's looking
                return '<div class="msSec"><h4>ASK JEAN TO FIND</h4>' + (JEANSAID ? '<div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">' + esc(JEANSAID) + '</div>' : '<div class="msHint">Name what you\'re after. Jean will name a price, and you can haggle.</div>') + '<input class="msIn" id="msFind" autocomplete="off" placeholder="e.g. Crowbar"><div id="msFindSug" class="msSug"></div><div class="msActs" style="grid-template-columns:1fr;margin-top:8px"><button data-find="1">ASK JEAN</button></div><div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-go="sell">SELL AN ITEM</button><button data-go="sheet">LEAVE JEAN\'S</button></div></div>';
            case "trade": { if (!TR.target) { const l = others(false); return '<div class="msSec"><h4>TRADE</h4><div class="msHint">Who do you want to trade with?</div><div class="msList">' + (l.length ? l.map(function (v) { return '<button data-tt="' + esc(v.userId) + '" data-tn="' + esc(v.name) + '"><span>' + esc(v.name) + '</span></button>'; }).join("") : '<div class="msHint">Nobody to trade with right now.</div>') + '</div>' + back() + '</div>'; }
                return '<div class="msSec"><h4>TRADE WITH ' + esc(String(TR.name).toUpperCase()) + '</h4><div class="msHint">Tap your items to offer them.</div><div class="msItems">' + inv().map(function (k) { return '<span class="msIt' + (TR.offer[k] ? ' used' : '') + '" data-offer="' + esc(k) + '" style="cursor:pointer">' + esc(nm(k)) + '</span>'; }).join("") + '</div>' +
                    '<div class="msHint" style="margin:8px 0 4px">Add creds:</div><input class="msIn" id="msTcr" type="number" min="0" value="' + TR.cr + '"><div class="msHint" style="margin:8px 0 4px">Creds you want back:</div><input class="msIn" id="msTwant" type="number" min="0" value="' + TR.want + '">' +
                    '<div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-propose="1">SEND OFFER</button><button data-tt="">CHANGE PERSON</button></div>' + back() + '</div>'; }
            case "heist": return heistView();
            case "vote": { const hv = D.heistVote || {}, mine = hv.votes ? hv.votes[userId] : null, left = hv.votingEndsAt ? Math.max(0, hv.votingEndsAt - Math.floor(Date.now() / 1000)) : null;
                return '<div class="msSec"><h4>PICK TONIGHT\'S HEIST</h4><div class="msHint">Most votes wins.' + (left != null ? ' ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, "0") + ' left.' : '') + '</div><div class="msList">' + (hv.candidates || []).map(function (c) { const n = hv.votes ? Object.values(hv.votes).filter(function (v) { return v === c.heistKey; }).length : 0; return '<button data-vote="' + esc(c.heistKey) + '"' + (mine === c.heistKey ? ' class="on"' : '') + '><span>' + esc(c.heistName || nm(c.heistKey)) + '</span><i style="background:#ffcc00">' + (mine === c.heistKey ? 'YOUR VOTE' : n + ' vote' + (n === 1 ? '' : 's')) + '</i></button>'; }).join("") + '</div>' + back() + '</div>'; }
            case "snitch": { const sl = D.snitchLine || {}, mine = sl.votes && sl.votes[userId] ? sl.votes[userId][0] : null, done = sl.resolvedTargets || {};
                return '<div class="msSec"><h4>SNITCH LINE</h4><div class="msHint">Think someone in the crew is Wally Squad? Dob them in to the Judges. You can change your mind until the Judges act.</div><div class="msList">' + (sl.candidates || []).filter(function (c) { return !done[c.userId]; }).map(function (c) { return '<button data-snitch="' + esc(c.userId) + '"' + (mine === c.userId ? ' class="on" disabled' : '') + '><span>' + esc(c.userName) + '</span><i style="background:#ff9a3c">' + (mine === c.userId ? 'ACCUSED' : 'ACCUSE') + '</i></button>'; }).join("") + '</div>' + back() + '</div>'; }
            case "blockwar": { const bw = D.blockWar || {}, team = bw.teams && (bw.teams.Wagner || []).indexOf(userId) !== -1 ? "Wagner" : bw.teams && (bw.teams.Ezquerra || []).indexOf(userId) !== -1 ? "Ezquerra" : null, mine = bw.votes ? bw.votes[userId] : null, left = bw.votingEndsAt ? Math.max(0, bw.votingEndsAt - Math.floor(Date.now() / 1000)) : 0;
                return '<div class="msSec msWar"><h4>BLOCK WAR!</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:20px">WAGNER BLOCK <span style="color:#ff3c32">vs</span> EZQUERRA BLOCK</div>' + (team ? '<div class="msHint" style="text-align:center">You\'re fighting for <b style="color:#ffcc00">' + team + ' Block</b>. ' + (left ? left + 's left' : '') + '</div><div class="msActs" style="grid-template-columns:1fr 1fr"><button data-bw="attack"' + (mine === 'attack' ? ' class="pick"' : mine ? ' disabled' : '') + '>' + (mine === 'attack' ? '&#10003; ATTACKING' : 'ATTACK') + '</button><button data-bw="defense"' + (mine === 'defense' ? ' class="pick"' : mine ? ' disabled' : '') + '>' + (mine === 'defense' ? '&#10003; DEFENDING' : 'DEFEND') + '</button></div>' : '<div class="msHint" style="text-align:center">You weren\'t around when the teams were picked, so you\'re watching this one.</div>') + back() + '</div>'; }
            case "mac": return '<div class="msSec msJudge"><h4>M.A.C.</h4><div class="msHint">Search the Mega-City database for people, places and items.</div><div style="display:flex;gap:6px"><input class="msIn" id="msMacQ" autocomplete="off" placeholder="Name, place or item" value="' + esc(MAC.q) + '">' + (macList(), '') + '<button class="msBtnS" data-macsearch="1">SEARCH</button></div><div id="msMacSug" class="msSug"></div>' +
                '<div class="msActs" style="grid-template-columns:1fr 1fr 1fr;margin-top:8px"><button data-macbrowse="person">PEOPLE A-Z</button><button data-macbrowse="place">PLACES A-Z</button><button data-macbrowse="item">ITEMS A-Z</button></div>' + back() + '</div>';
            case "ach": { const got = {}; (D.achievements || []).forEach(function (a) { got[a] = 1; });
                return '<div class="msSec"><h4>ACHIEVEMENTS</h4><div class="msHint">' + Object.keys(got).length + ' unlocked.</div><div class="msAch">' + ACH.map(function (a) { const u = got[a[0]], m = a[2] && !u; return '<div class="msAchC' + (u ? ' on' : '') + '"><b>' + (u ? '&#9733; ' : '') + (m ? '???' : esc(a[0])) + '</b><span>' + (m ? 'A mystery. Keep playing to find out.' : esc(a[1])) + '</span></div>'; }).join("") + '</div>' + back() + '</div>'; }
            case "guide": return '<div class="msSec"><h4>ITEM GUIDE</h4><div class="msAch">' + Object.keys(GUIDE).map(function (k) { return '<div class="msAchC on msGuide">' + ipic(k) + '<b>' + esc(nm(k)) + '</b><span>' + esc(GUIDE[k]) + '</span></div>'; }).join("") + '</div>' + back() + '</div>';
        }
        return sheet();
    }

    function heistView() {
        const bh = D.bigHeist; if (!bh) return '<div class="msSec"><h4>BIG HEIST</h4><div class="msHint">' + (D.heistRunning ? 'The job\'s going down right now. Watch the stream.' : 'No heist on right now.') + '</div>' + back() + '</div>';
        const crewF = bh.isInCrew && CREWLOGO[bh.crewName], topBg = crewF ? CREWS + encodeURIComponent(crewF) : (HEIST_IMAGES[bh.heistKey] ? HEISTS + HEIST_IMAGES[bh.heistKey] : "");
        let o = '<div class="msHeistCard msHeistTop" style="background-image:url(\'' + topBg + '\')"><h4>' + esc(String(bh.heistName || "Big Heist").toUpperCase()) + '</h4>' +
            '<div class="msHN">' + (bh.isInCrew ? esc(bh.crewName || "Your crew") : 'Join the crew') + '</div><div class="msTask">' + (bh.isInCrew ? 'You\'re in. Pick a task.' : 'Get a slice of ' + Number(bh.reward || 0).toLocaleString() + ' creds.') + '</div>' +
            (!bh.isInCrew && !hasMug() ? '<div class="msNote" style="margin:6px 8px">You need a perp before you can join a crew.</div><div class="msActs msSmall"><button data-go="welcome">SET UP MY PERP</button></div>' : '<div class="msActs msSmall"><button data-crew="' + (bh.isInCrew ? 'quit' : 'join') + '">' + (bh.isInCrew ? 'LEAVE THE CREW' : 'JOIN THE CREW') + '</button></div>') + '</div><div class="msSec"><div class="msList">';
        (bh.tasks || []).forEach(function (t, i) {
            const mine = !!t.isMine, full = t.taskFull && !mine, ti = tier(typeof t.needForYou === "number" ? t.needForYou : (t.difficulty || 40)) /* (2026-12-28) odds for you: skill + items taken off */, role = t.requiredRole && t.requiredRole !== "ANY" ? nm(t.requiredRole) : "Anyone";
            o += '<div class="msTaskRow' + (mine ? ' mine' : '') + '"><button data-task="' + esc(t.taskKey) + '" data-mine="' + (mine ? 1 : 0) + '"' + (!bh.isInCrew || full ? ' disabled' : '') + '><span><b>' + (i + 1) + '.</b> ' + esc(nm(t.taskKey)) + '<small>' + esc(role) + (t.requiredItem ? ' &middot; needs ' + ipic(t.requiredItem) + esc(nm(t.requiredItem)) : '') + (t.crewNeeded > 1 ? ' &middot; ' + t.crewFilled + '/' + t.crewNeeded + ' crew' : '') + '</small></span><i style="background:' + TIERCOL[ti] + '">' + (mine ? 'YOURS' : full ? 'TAKEN' : ti) + '</i></button>';
            if (t.requiredItem && t.requiredItemFilledByMe) o += '<button class="msItemBtn done" data-take="' + esc(t.taskKey) + '">&#10003; ' + (mine ? 'BROUGHT ' : 'YOUR ') + esc(nm(t.requiredItem).toUpperCase()) + (mine ? '' : ' IS LEFT HERE') + ' <small>&middot; take it back</small></button>';
            else if (mine && t.requiredItem && !t.requiredItemFilled) o += '<button class="msItemBtn" data-use="' + esc(t.requiredItem + " for " + t.taskKey) + '"' + (t.requiredItemOwned ? '' : ' disabled') + '>' + (t.requiredItemOwned ? 'BRING YOUR ' + esc(nm(t.requiredItem).toUpperCase()) + '?' : 'You don\'t have a ' + esc(nm(t.requiredItem))) + '</button>';
            else if (t.requiredItem && t.requiredItemFilled && !t.requiredItemFilledByMe) o += '<div class="msHint" style="margin-left:16px">&#10003; someone brought the ' + esc(nm(t.requiredItem)) + '</div>';
            o += '</div>';
        });
        return o + '</div>' + back() + '</div>';
    }

    function welcomeView() {
        if (D.found === false) return '<div class="msSec msWel"><h4>WELCOME TO SECTOR 21</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:17px">New face in the Big Meg, huh?<br>Right, citizen. Let\'s get your Mega-City ID.</div><div class="msHint" style="text-align:center">Which citizens should we match you up with?</div><div class="msActs" style="grid-template-columns:1fr 1fr 1fr"><button data-gender="male">MALE</button><button data-gender="female">FEMALE</button><button data-gender="">SURPRISE ME</button></div></div>';
        if (D.pendingMugshotPick) return '<div class="msSec msWel"><h4>WHICH CITIZEN DO YOU LOOK LIKE?</h4><div class="msHint">Pick your mugshot. This is how the whole city will see your name.</div><div class="msMugPick">' + [1, 2, 3].map(function (i) { return '<button data-mug="' + i + '"><div class="msMug" style="width:90px;height:90px;margin:auto"><img src="' + ((D.candidatePool && D.candidatePool[i - 1]) ? 'https://grumpybattersby.github.io/big-heist-extension/pool/' + D.candidatePool[i - 1] + '.png?cb=' : MUGSHOTS + encodeURIComponent(userId) + '-candidate' + i + '.png?cb=') + (D.candidateHashes && D.candidateHashes[i - 1] || i) + '&r=' + (window.MSMUGRETRY || 0) + '" onerror="this.style.visibility=\'hidden\';msMugRetry()"></div><span>CITIZEN ' + i + '</span></button>'; }).join("") + '</div>' + (D.mugshotPickError ? '<div class="msNote">' + esc(D.mugshotPickError) + '</div>' : '') + '</div>';
        return "";
    }

    function overrideView() {
        const ov = D.panelOverride; if (!ov || !ov.mode || dismissedOverride === ovKey()) return "";
        const ok = '<div class="msActs" style="grid-template-columns:1fr;margin-top:8px"><button data-ovok="1">OK</button></div>';
        /* (2026-12-28) opening a M.A.C. record: don't flash the old screen while the new one comes back */
        if (/^mac/.test(String(ov.mode || "")) && macWaiting(ov)) return '<div class="msSec msJudge"><h4>' + esc(String(MACWANT.name || "M.A.C.").toUpperCase()) + '</h4><div class="msHint">Pulling the file...</div></div>';
        if (macGot(ov)) MACWANT = null;
        switch (ov.mode) {
            case "oiWarning": return '<div class="msTip"><div class="msTipT">&#9995; SOMEONE\'S IN YOUR POCKET!</div><div class="msHint" style="margin:2px 0 6px">You feel a hand where it shouldn\'t be. Quick, do something before they get away!</div><button data-oi="1">OI!</button></div>';
            case "arrestAlert": return '<div class="msSec msJudge"><h4>' + (ov.crimeType === "turf" ? 'TURF TROUBLE' : 'CRIME IN PROGRESS') + '</h4><div class="msBig" style="animation:none;padding:10px 4px;font-size:18px"><b style="color:#ffcc00">' + esc(ov.perpName || "Someone") + '</b> ' + (ov.crimeType === "turf" ? 'is muscling in on your turf!' : 'has been spotted mid-crime!') + '</div><div class="msActs" style="grid-template-columns:1fr"><button data-arrest="1">' + (ov.crimeType === "turf" ? "RUN 'EM OFF!" : "ARREST") + '</button></div>' + back() + '</div>';
            case "distractAlert": return '<div class="msSec"><h4>' + (ov.runOff ? 'CRIME ON YOUR PATCH' : 'JUDGES CLOSING IN') + '</h4><div class="msBig" style="animation:none;padding:10px 4px;font-size:18px"><b style="color:#ffcc00">' + esc(ov.perpName || "Someone") + '</b> ' + (ov.runOff ? 'is mid-' + esc(ov.crimeType || "crime") + '. Run them off before the Judges get there!' : 'is about to get nabbed. Create a diversion?') + '</div><div class="msActs" style="grid-template-columns:1fr"><button data-distract="1">' + (ov.runOff ? "RUN 'EM OFF!" : "DISTRACT") + '</button></div>' + back() + '</div>';
            case "tradeIncoming": { const t = ov.trade || {}; const line = function (cr, items) { const p = []; if (cr > 0) p.push(cr + ' creds'); (items || []).forEach(function (l) { p.push((l.qty > 1 ? l.qty + 'x ' : '') + nm(l.itemKey)); }); return p.length ? p.join(', ') : 'nothing'; };
                return '<div class="msSec"><h4>TRADE OFFER</h4><div class="msBig" style="animation:none;padding:10px 4px;font-size:16px"><b style="color:#ffcc00">' + esc(t.fromUserName || "Someone") + '</b> offers <b style="color:#ffcc00">' + esc(line(t.offerCredits, t.offerItems)) + '</b><br>for <b style="color:#ffcc00">' + esc(line(t.requestCredits, t.requestItems)) + '</b></div><div class="msActs" style="grid-template-columns:1fr 1fr"><button data-accept="' + esc(t.tradeId || "") + '">ACCEPT</button><button data-decline="' + esc(t.tradeId || "") + '">DECLINE</button></div></div>'; }
            case "robberyResult": return '<div class="msSec"><h4>' + (ov.outcome === "success" ? 'CLEAN GETAWAY' : 'IT WENT WRONG') + '</h4><div class="msBig" style="animation:none;padding:10px 4px;font-size:17px">' + esc((crewOn() && D.assignedPerpName) || ov.perpName || D.name) + ' robbed ' + esc(ov.jobLabel || "the place") + ' - rated ' + esc(ov.difficultyTier || "") + '.<br>' + (ov.outcome === "success" ? 'Never in doubt.' : 'Oof. Are there any Judges about?') + '</div>' + ok + '</div>';
            case "wallySquadReveal": return wallyView(ov);
            case "findersFee": case "offendedDenied": return "";
            case "macSearchResults": case "macBrowseResults": { const rs = ov.results || ov.items || [];
                return '<div class="msSec msJudge"><h4>M.A.C. RESULTS</h4><div class="msList">' + (rs.length ? rs.map(function (r) { const n = r.name || r, t = r.type || ov.category || ""; return '<button data-macrec="' + esc(n) + '" data-mact="' + esc(t) + '"><span>' + esc(n) + '</span><i style="background:#50e6ff;color:#06202a">' + esc(t) + '</i></button>'; }).join("") : '<div class="msHint">No records found.</div>') + '</div>' + back("mac") + '</div>'; }
            case "macRecordDetail": return '<div class="msSec msJudge"><h4>' + esc(String(ov.name || "RECORD").toUpperCase()) + '</h4><div class="msRec">' + (function () { const pw = 'white-space:pre-wrap;color:#e8eef6;font-size:15px'; let h = ''; if (ov.subHeading) { /* (2026-12-28) one fact per line (no pipes); Owner left out altogether */ const parts = String(ov.subHeading).split(/\r?\n|\s*\|\s*/).map(function (x) { return x.trim(); }).filter(Boolean); const own = parts.filter(function (x) { return /^owner\s*:/i.test(x); }); const rest = parts.filter(function (x) { return !/^owner\s*:/i.test(x); }); h += '<div class="msHint" style="' + pw + ';color:#ffcc00;white-space:normal">' + rest.map(function (x) { const m = x.match(/^([^:]{1,24}):\s*(.*)$/); return m ? '<span style="color:#9fb3c8">' + esc(m[1]) + ':</span> ' + esc(m[2]) : esc(x); }).join('<br>') + '</div>'; } if (ov.details) h += '<div class="msHint" style="' + pw + '">' + esc(ov.details) + '</div>'; if (ov.additionalInfo) h += '<div class="msHint" style="' + pw + '">' + esc(ov.additionalInfo) + '</div>'; if (!h) { const t = ov.text || ov.description || ov.body || ""; h = '<div class="msHint">' + esc(t || "M.A.C. has nothing else on file for this one.") + '</div>'; } return h; })() + ''  /* (2026-12-28) Flag to the GM and Search results buttons taken off: the corner arrow goes back to the search */ + macXref(ov) + '</div></div>';
            case "macBrowseAlphabet": return '<div class="msSec msJudge"><h4>M.A.C. A TO Z</h4><div class="msAZ">' + "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(function (c) { return '<button data-macl="' + c + '" data-macc="' + esc(ov.category || "person") + '">' + c + '</button>'; }).join("") + '</div>' + back("mac") + '</div>';
        }
        // anything else the game shows (Jean's replies, finder's fee, heat refusals, item info...): show its words
        const words = ov.message || ov.text || ov.description || "";
        if (!words) return "";
        return '<div class="msSec"><h4>' + esc(nm(ov.mode).toUpperCase()) + '</h4><div class="msHint" style="font-size:15px;color:#e8eef6">' + esc(words) + '</div>' + ok + '</div>';
    }
    function wallyView(ov) {
        const bh = D.bigHeist, tasks = bh && bh.tasks || [];
        let o = '<div class="msSec msSecret"><h4>YOU ARE WALLY SQUAD</h4><div class="msHint">Shhh... only you can see this. You\'re secretly working for the Judges to sink tonight\'s heist from the inside. Stay hidden and you bank a Judge reward.</div>';
        if (ov.dobInAvailable) o += '<div class="msHint" style="color:#ffcc00">You got away clean. One last move: dob someone in?</div><div class="msList">' + (ov.dobInCrew || []).map(function (m) { return '<button data-dob="' + esc(m.userId) + '" data-dobp="' + esc(m.platform || "twitch") + '"><span>Dob in ' + esc(m.userName) + '</span><i style="background:#ff3c32;color:#fff">GRASS</i></button>'; }).join("") + '</div>';
        if (tasks.length && bh.isInCrew) o += '<div class="msHint" style="color:#ffcc00">Blend in: join a task, then leave it to quietly sabotage it. It stacks each time.</div><div class="msList">' + tasks.map(function (t) { return '<button data-task="' + esc(t.taskKey) + '" data-mine="' + (t.isMine ? 1 : 0) + '"><span>' + esc(nm(t.taskKey)) + '</span><i style="background:#ff3c32;color:#fff">' + (t.isMine ? 'LEAVE IT' : 'JOIN') + '</i></button>'; }).join("") + '</div>' +
            '<div class="msHint" style="color:#ffcc00;margin-top:8px">Or swap a task\'s item for a dud:</div><div class="msList">' + tasks.filter(function (t) { return t.requiredItem; }).map(function (t) { return '<button data-swap="' + esc(t.taskKey) + '"><span>' + esc(nm(t.requiredItem)) + '</span><i style="background:#50e6ff;color:#06202a">SWAP</i></button>'; }).join("") + '</div>';
        else if (tasks.length) o += '<div class="msActs" style="grid-template-columns:1fr"><button data-crew="join">JOIN THE CREW</button></div>';
        else o += '<div class="msHint">No heist tasks right now. Keep an eye here.</div>';
        return o + '</div>';
    }

    // ---------- drawing (only when something changed, never mid-press, so clicks always land) ----------
    function setH(id, html) { const el = $(id); if (el && el.__h !== html) { el.innerHTML = html; el.__h = html; } }
    // ---------- haggling flavour (2026-12-27) ----------
    let HG = null;
    function pickLine(a) { return a[Math.floor(Math.random() * a.length)]; }
    function offerLines(p) {
        if (p < 40) return ["You slap %c creds on the counter and dare him to say no.", "You lowball him with %c creds and try to keep a straight face.", "You flick %c creds across the counter like you're doing him a favour.", "You forcefully shove %c creds at Jean. Bold."];
        if (p < 75) return ["You tentatively offer %c creds.", "You push %c creds his way and wait.", "You count out %c creds, slowly, hoping he blinks first.", "You offer %c creds and do your best poker face."];
        if (p < 100) return ["You offer %c creds, firm but fair.", "You lay %c creds on the counter. Reasonable, you think.", "You hold out %c creds. \"That's my offer.\""];
        return ["You hand over the full %c creds without a fuss.", "You don't even argue. %c creds, straight onto the counter.", "You pay the full %c creds like a mug."];
    }
    function dealLines(p, it) {
        if (p < 40) return ["Jean reluctantly agrees. He looks like he's swallowed a wasp.", "Jean mutters something rude in three languages, then slides the " + it + " across.", "Jean sighs. \"You're robbing me blind.\" But he takes the creds.", "Jean stares at you for a long time. Then, grudgingly, the " + it + " is yours."];
        if (p < 75) return ["Jean grumbles, but the " + it + " slides across the counter.", "Jean shrugs. \"Fine. Don't tell anyone I went that low.\"", "Jean takes the creds with a pained little smile."];
        if (p < 100) return ["Jean nods and hands over the " + it + ". Fair's fair.", "Jean pockets the creds. \"Pleasure doing business.\""];
        return ["Jean grins a little too widely as he hands over the " + it + ". You get the uneasy feeling you've been diddled.", "Jean takes your creds very quickly. Too quickly.", "Jean hands over the " + it + " and winks. You're fairly sure you've just been had."];
    }
    function checkHaggle() {
        if (!HG || !D || HG.done) return;
        const inv = D.inventory || {}, want = String(HG.item || "").toLowerCase();
        const got = Object.keys(inv).find(function (k) { return (inv[k] || 0) > (HG.inv[k] || 0) && base(k).replace(/\s+/g, "").toLowerCase() === want.replace(/\s+/g, ""); });
        if (got) { HG.done = true; HG.got = got; HG.result = pickLine(dealLines(HG.pct, nm(base(got)))); VIEW = "hdone"; draw(); return; }
        if (D.panelOverride && D.panelOverride.mode === "offendedDenied") { HG = null; return; }
        if (D.panelOverride && D.panelOverride.mode === "findersFee" && D.panelOverride.refusedOffer && ovKey() !== dismissedOverride) { HG = null; VIEW = "sheet"; draw(); return; }  // (2026-12-27) he said no, deal still open
        if (Date.now() - HG.t > 25000) { HG.done = true; HG.result = "Jean's gone quiet. Check your items in a moment."; VIEW = "hdone"; draw(); }
    }
    const JEANVIEWS = { juan: 1, sell: 1, find: 1, hwait: 1, hdone: 1 };
    // (2026-12-27) robbery slides out in its own panel beside the sheet, like Jean's
    const ROBVIEWS = { mac: 1, rob: 1, robgo: 1, pick: 1, pickgo: 1, graf: 1, grafgo: 1, trade: 1, tradego: 1, ach: 1, guide: 1, vote: 1, heist: 1 }; let SIDE = false;
    function heistPic() { const bh = D && D.bigHeist; return bh && HEIST_IMAGES[bh.heistKey] ? HEISTS + HEIST_IMAGES[bh.heistKey] : ""; }
    function placePic() { return BLOCK && BLOCK.block ? "https://grumpybattersby.github.io/big-heist-extension/places/" + encodeURIComponent(BLOCK.block) + ".png" : ""; }
    function jeanOv() { const ov = D && D.panelOverride; return ov && (ov.mode === "findersFee" || ov.mode === "offendedDenied" || ov.mode === "sellOffer") && dismissedOverride !== ovKey() ? ov : null; }
    function jeanBan() { if (!D) return 0; const now = Date.now() / 1000; return Math.max(0, Number(D.offendedBannedUntil || 0) - now, Number(D.shopBannedUntil || 0) - now); }
    /* (2026-12-27) while the robbery panel is still revealing the result line by line, the sheet keeps showing the old creds and kudos so it doesn't give the ending away */
    function robHold() { return (VIEW === "robgo" && ROBJOB && ROBJOB.pts0 != null && !(ROBJOB.started && Date.now() - ROBJOB.started >= 4 * 1600)) || pickHold(); }
    function pickHold() { if (VIEW !== "pickgo" || !PICKJOB || PICKJOB.pts0 == null) return false; const n = D && D.pickpocketNotice; return !(n && n.message && !n.pending && JSON.stringify(n) !== PICKJOB.noteBefore); }
    function jeanBox() {
        if (!D || (jailed() && !judgeOn())) return "";
        const ov = jeanOv(); let inner = "", pic = "juan-shop.png";
        if (ov) { FINDING = 0; VIEW = "sheet"; const s0 = overrideJean(ov); inner = s0.html; pic = s0.pic; }
        else if (JEANVIEWS[VIEW] && jeanBan() > 0) { pic = "juan-upset.png";  /* (2026-12-28) the new upset picture, not the red-tinted shop one */ const mins = Math.max(1, Math.ceil(jeanBan() / 60));
            // (2026-12-27) still sulking after an insulting offer (or banned) - he won't serve you until the timer runs out
            inner = '<div class="msSec msJeanAngry msJeanUpset"><h4>JEAN\'S NOT HAVING IT</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">Jean doesn\'t even look up. "You again? I\'m not talking to you. Come back in ' + mins + ' minute' + (mins === 1 ? '' : 's') + '."</div><div class="msActs" style="grid-template-columns:1fr;margin-top:8px"><button data-go="sheet">LEAVE JEAN\'S</button></div></div>'; }
        else if (ROBVIEWS[VIEW]) { const rl = robList();
            pic = VIEW === "heist" ? heistPic() : (VIEW === "ach" || VIEW === "guide" || VIEW === "vote") ? "" : VIEW === "mac" ? "https://grumpybattersby.github.io/big-heist-extension/places/Sector%20House%2021.png" : VIEW === "robgo" && ROBJOB && ROBJOB.pic ? ROBS + "robbery-" + ROBJOB.pic + ".png" : VIEW === "pickgo" && PICKJOB && PICKJOB.bg ? PICKJOB.bg : placePic(); SIDE = true; try { inner = view(); } finally { SIDE = false; } }
        else if (macOv()) { pic = macPic() || "https://grumpybattersby.github.io/big-heist-extension/places/Sector%20House%2021.png";  /* (2026-12-28) Sector House behind M.A.C. until a record is open */ SIDE = true; try { inner = view(); } finally { SIDE = false; } }  /* (2026-12-28) M.A.C. results stay in the side panel */
        else if (VIEW === "override" && MACWANT && Date.now() - MACWANT.at < 8000) { pic = "https://grumpybattersby.github.io/big-heist-extension/places/Sector%20House%2021.png"; inner = '<div class="msSec msJudge"><h4>' + esc(String(MACWANT.name || "M.A.C.").toUpperCase()) + '</h4><div class="msHint">Pulling the file...</div></div>'; }  /* (2026-12-28) waiting for the first M.A.C. answer: stay on Sector House */
        else if (JEANVIEWS[VIEW]) { pic = (VIEW === "find" || VIEW === "hwait" || VIEW === "hdone") ? "juan-findersfee.png" : "juan-shop.png"; inner = view(); }
        if (!inner) return "";
        // back to the sheet = towards the sheet, which is on the right
        inner = inner.replace('data-ovok="1">&larr; WALK AWAY', 'data-ovok="1">WALK AWAY &rarr;');
        // Jean talks in the dark space at the top, his picture sits below, and the buttons/lists go underneath
        const m = inner.match(/^<div class="(msSec[^"]*)"><h4>([\s\S]*?)<\/h4>((?:<div class="ms(?:Hint|Big)"[^>]*>[\s\S]*?<\/div>)*)([\s\S]*)<\/div>$/);
        const jeanNoX = !(ROBVIEWS[VIEW] && !ov) && (inner.indexOf("msJeanUpset") !== -1 || /LEAVE JEAN/.test(inner));  /* (2026-12-28) Jean panels with Leave Jean's at the bottom: no cross, heading moves up */
        const noX = ({ rob: 1, robgo: 1, pick: 1, pickgo: 1, graf: 1, grafgo: 1, trade: 1, tradego: 1, ach: 1, guide: 1 }[VIEW] && !ov) || jeanNoX;  /* (2026-12-28) crime panels have their own way out at the bottom - no cross */  /* (2026-12-28) robbery panels: no cross, leave with the buttons at the bottom */
        const say = m ? '<div class="msJeanSay ' + m[1] + (noX ? ' msNoX' : '') + '"><h4>' + m[2] + '</h4>' + m[3] + '</div>' : '';
        const rest = m ? '<div class="' + m[1] + '">' + m[4] + '</div>' : inner;
        /* (2026-12-27) crime / trade / achievements panels: the choices sit right under the question, and the picture goes underneath, uncovered */
        /* (2026-12-27) Big Heist side panel: the heist's own picture fills the panel behind the see-through task buttons */
        if (VIEW === "heist" && !ov) return '<button class="msJeanX" data-go="sheet" title="Close">&times;</button><div class="msJeanBody msTopBody msHeistBody"' + (pic ? ' style="background-image:linear-gradient(rgba(10,14,20,.25),rgba(10,14,20,.55)),url(' + pic + ')"' : '') + '>' + inner + '</div>';
        if ((ROBVIEWS[VIEW] && !ov) || (!ov && VIEW === "override" && (macOv() || MACWANT) && !macPic())) return (noX ? "" : xBtn()) + say  /* (2026-12-28) M.A.C. lists: Sector House at the bottom like the search page */ + '<div class="msJeanBody msTopBody">' + rest + '</div>' + (pic ? '<div class="msJeanBg msBelow" style="background-image:url(' + (pic.indexOf("http") === 0 ? pic : UI + pic) + ')">' + ((VIEW === "graf" || VIEW === "grafgo") && D.profileImageUrl ? (tagArt(D.profileImageUrl) ? '<span class="msTagWrap"><img class="msTagArt" src="' + tagArt(D.profileImageUrl) + '" alt=""></span>' : '') : '') + '</div>' : '');
        return (jeanNoX ? "" : xBtn())  /* (2026-12-28) no cross where there's a Leave Jean's button at the bottom */ /* (2026-12-28) no cross when Jean throws you out - OK / LEAVE at the bottom only */ + say + (pic ? '<div class="msJeanBg" style="background-image:url(' + (pic.indexOf("http") === 0 ? pic : UI + pic) + ')">' + ((VIEW === "graf" || VIEW === "grafgo") && D.profileImageUrl ? (tagArt(D.profileImageUrl) ? '<span class="msTagWrap"><img class="msTagArt" src="' + tagArt(D.profileImageUrl) + '" alt=""></span>' : '') : '') + '</div>' : '<div class="msJeanBg msNoPic"></div>') + '<div class="msJeanBody">' + rest + '</div>';
    }
    function overrideJean(ov) {
        if (ov.mode === "sellOffer") return { pic: "juan-shop.png", html: '<div class="msSec"><h4>JEAN\'S OFFER</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">Jean turns your <b style="color:#ffcc00">' + esc(nm(ov.itemName || "")) + '</b> over in his hands.<br>"I\'ll give you <b style="color:#ffcc00">' + (ov.offer || 0) + ' creds</b> for it."</div><div class="msActs" style="grid-template-columns:1fr 1fr;margin-top:8px"><button data-selldeal="' + esc(ov.itemName || "") + '">DEAL</button><button data-sellnah="1">YEAH, NAH</button></div></div>' };
        if (ov.mode === "offendedDenied") return { pic: "juan-upset.png", html: '<div class="msSec msJeanAngry msJeanUpset"><h4>DEAL\'S OFF</h4><div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">' + (ov.reason === "noCreds" ? 'Jean\'s face goes cold. "You didn\'t even bring the creds? You waste my time? Get out of my shop, and don\'t come back until your pockets are full."' : 'Jean\'s face goes cold. "That offer is an insult. Get out of my shop, and don\'t come back until you\'ve learned some manners."') + '</div><div class="msActs" style="grid-template-columns:1fr;margin-top:8px"><button data-ovok="1">OK</button></div></div>' };
        return { pic: "juan-findersfee.png", html: '<div class="msSec"><h4>FINDER\'S FEE</h4><div class="msHint">' + (ov.refusedOffer ? 'Jean shakes his head. "' + ov.refusedOffer + '? Not a chance. Make me a real offer."' : 'Jean glances around, then leans in close. "I know a guy who knows a guy..."') + '</div><div class="msBig" style="animation:none;padding:8px 4px;font-size:16px">He can get you <b style="color:#ffcc00">' + esc(nm(ov.itemName || "")) + '</b>.<br>He wants <b style="color:#ffcc00">' + (ov.askingPrice || 0) + ' creds</b>. Your call.</div><input class="msIn" id="msHaggle" inputmode="numeric" placeholder="Your offer..." value="' + (ov.askingPrice || "") + '"><div class="msActs" style="grid-template-columns:1fr;margin-top:8px"><button data-haggle="1">MAKE OFFER</button></div><div class="msActs" style="grid-template-columns:1fr;margin-top:6px"><button class="msBtnS" data-ovok="1">&larr; WALK AWAY</button></div><div class="msHint" style="margin-top:6px">Lowball him too hard and he\'ll throw you out.</div></div>' };
    }
    function mainView() { if (JEANVIEWS[VIEW] || ROBVIEWS[VIEW] || macOv()) { const v = VIEW; VIEW = "sheet"; const h = view(); VIEW = v; return h; } return view(); }
    let jeanT = 0, PANELKEY = "";
    /* (2026-12-28) M.A.C. opens in the side panel like everything else: the search, the results, A to Z and records */
    /* (2026-12-28) on a M.A.C. record or results the corner button is a back arrow to the search, not a close */
    function xBtn() { return macOv() ? '<button class="msJeanX msBackArr" data-go="mac" title="Back to search">&rarr;</button>' : '<button class="msJeanX" data-go="sheet" title="Close">&times;</button>'; }
    function macOv() { const ov = D && D.panelOverride; return VIEW === "override" && !!ov && /^mac/.test(String(ov.mode || "")) && dismissedOverride !== ovKey(); }
    /* (2026-12-28) Jean's face changes (shop -> upset): blink from the old face to the new one instead of going blank */
    function jeanPicNow() { const b = document.querySelector("#msJean .msJeanBg"); return b ? b.style.backgroundImage : ""; }
    function jeanBlink(old) { const b = document.querySelector("#msJean .msJeanBg"); if (!old || !b || !b.style.backgroundImage || b.style.backgroundImage === old || old.indexOf("juan-") === -1 || b.style.backgroundImage.indexOf("juan-upset") === -1) return;  /* only when he gets upset */ if (Date.now() - (window.MSJBLINK || 0) < 3000) return; window.MSJBLINK = Date.now();  /* one blink per change, never repeated */
        const o = document.createElement("div"); o.className = "msJeanBlink"; o.style.backgroundImage = old; b.appendChild(o); setTimeout(function () { if (o.parentNode) o.parentNode.removeChild(o); }, 700); }
    ["juan-shop.png", "juan-upset.png", "juan-findersfee.png"].forEach(function (f) { const im = new Image(); im.src = UI + f; });  /* loaded up front, so the new face is ready to blink in */
    function panelKey() { if (jeanOv()) return "juan"; if (macOv()) return "mac"; if (JEANVIEWS[VIEW]) return "juan"; return String(VIEW).replace(/go$/, ""); }
    /* (2026-12-28) the tab says "<NAME>'S CHARACTER SHEET" once we know who they are (MY CHARACTER until then) */
    function capLabel() { const el = $("msCapTxt"); if (!el) return; const nm = String((D && D.name) || "").trim().toUpperCase();
        const t = nm ? nm + (/S$/.test(nm) ? "'" : "'S") + " CHARACTER SHEET" : "MY CHARACTER";
        if (el.dataset.t === t) return; el.dataset.t = t; el.innerHTML = '<i class="msMq">' + esc(t) + '</i>';
        /* (2026-12-28) too long for the tab: it slides along to show the rest, then back */
        requestAnimationFrame(function () { const i = el.firstChild; if (!i) return; const over = i.scrollWidth - el.clientWidth;
            el.classList.toggle("msScroll", over > 2); el.style.setProperty("--mq", (over > 2 ? -over - 4 : 0) + "px"); el.style.setProperty("--mqt", Math.max(5, over / 18 + 4) + "s"); }); }
    function draw() { if (!$("ms")) return; const jb = jeanBox(), msEl = $("ms");
        capLabel(); judgeBg(); msEl.classList.toggle("msMacRec", !!(macOv() && macPic())); { const ovN = macOv() && D.panelOverride.mode === "macRecordDetail" ? String(D.panelOverride.name || "") : ""; if (ovN !== MACTOP) { MACTOP = ovN; const jn = $("msJean"); if (jn) setTimeout(function () { jn.scrollTop = 0; }, 0); } }  /* (2026-12-28) a new record starts at the top */ const MKEEP = msEl.classList.contains("jeanClosing") || (msEl.classList.contains("jean") && !jeanBox());  /* (2026-12-28) panel about to slide away: keep the M.A.C. look so it doesn't jump */ { const jm = $("msJean"); if (jm && !MKEEP) { if (VIEW === "mac") { jm.style.minHeight = ""; setTimeout(function () { if (VIEW === "mac" && jm.offsetHeight > 300) MACH = jm.offsetHeight; }, 50); } else if (VIEW === "override" && (macOv() || MACWANT) && !macPic() && MACH) jm.style.minHeight = MACH + "px"; else jm.style.minHeight = ""; } }  /* (2026-12-28) M.A.C. pages keep the home page's height; only grow if the buttons need it */ if (!MKEEP) msEl.classList.toggle("msMacTop", VIEW === "mac"); if (!MKEEP) msEl.classList.toggle("msMacHome", VIEW === "mac" || (VIEW === "override" && (macOv() || !!MACWANT) && !macPic()));  /* (2026-12-28) one fixed Sector House size on every M.A.C. page */ if (!MKEEP) msEl.classList.toggle("msMacList", !!(macOv() && /^mac(SearchResults|BrowseResults|BrowseAlphabet)$/.test(String(D.panelOverride.mode || "")) && !macPic()));  /* (2026-12-28) results sit at the top over Sector House */ msEl.classList.toggle("msMacPlace", !!(macOv() && macPic() && D.panelOverride.type === "place"));
        /* (2026-12-27) switching from one panel to a different one (pickpocket -> graffiti): slide the old one back, then bring the new one out */
        const pk = jb ? panelKey() : "";
        if (jb && PANELKEY && pk !== PANELKEY && msEl.classList.contains("jean") && !msEl.classList.contains("jeanClosing")) { PANELKEY = ""; msEl.classList.add("jeanClosing"); clearTimeout(jeanT); jeanT = setTimeout(function () { msEl.classList.remove("jean", "jeanClosing"); setH("msJean", ""); void msEl.offsetWidth; draw(); }, 700); }
        else if (jb && msEl.classList.contains("jeanClosing") && !PANELKEY) { /* still sliding back - the new panel comes out when it's done */ }
        else if (jb) { clearTimeout(jeanT); msEl.classList.remove("jeanClosing"); const ob = msEl.classList.contains("jean") && PANELKEY === pk ? jeanPicNow() : ""; setH("msJean", jb); msEl.classList.add("jean"); PANELKEY = pk; jeanBlink(ob); }
        else if (msEl.classList.contains("jean") && !msEl.classList.contains("jeanClosing")) { PANELKEY = ""; msEl.classList.add("jeanClosing"); jeanT = setTimeout(function () { msEl.classList.remove("jean", "jeanClosing"); setH("msJean", ""); if (jeanBox()) draw(); }, 850); } $("ms").classList.toggle("cubed", jailed() && !judgeOn()); setH("msTop", jailed() && !judgeOn() ? "" : head()); setH("msMe", (D ? tipHTML() : "") + mainView()); place(); }

    // ---------- clicks ----------
    document.addEventListener("pointerdown", function (e) { if (e.target.closest && e.target.closest("#ms")) MSDOWN = true; }, true);
    document.addEventListener("pointerup", function () { setTimeout(function () { MSDOWN = false; }, 0); }, true);
    function busy(title, text, bg) { pending = { title: title, text: text, bg: bg || "" }; draw(); setTimeout(function () { pending = null; VIEW = "sheet"; draw(); }, 2800); }
    function val(id) { const e = $(id); return e ? e.value : ""; }
    function onClick(e) {
        const t = e.target, c = function (s) { return t.closest(s); };
        if (c("#msCap")) { if (TABJUST) { TABJUST = false; return; } const w = $("ms"); if (!w.classList.contains("ready")) { w.classList.add("ready"); void w.offsetHeight; } open(!isOpen()); return; }
        if (c("[data-tipcall]")) { tipCall(); return; }
        if (c("[data-hide]") || c(".msCubeArt")) { open(false); return; }
        if (!c("#msSheet") && !c("#msJean")) return;
        let b;
        if ((b = c("[data-go]"))) { if (b.dataset.go === "mac" && !b.classList.contains("msJeanX") && (VIEW === "mac" || macOv() || (VIEW === "override" && MACWANT))) { VIEW = "sheet"; MAC.q = ""; MACWANT = null; draw(); return; }  /* (2026-12-28) M.A.C. button again closes M.A.C. */ if (b.dataset.go === "sheet" && VIEW === "override" && D && D.panelOverride && URGENT[D.panelOverride.mode]) dismissedOverride = ovKey();  /* (2026-12-28) STAY OUT OF IT / LET THEM GO: stay closed, don't pop back up */ VIEW = b.dataset.go; if (VIEW === "sheet") MAC.q = "";  /* (2026-12-28) closing the panel clears the M.A.C. search box */ if (VIEW === "find") JEANSAID = ""; if (VIEW === "trade") { TR.target = null; TR.offer = {}; } draw(); return; }
        if (c("[data-share]")) { try { Twitch.ext.actions.requestIdShare(); } catch (err) { } return; }
        if (c("[data-gun]")) { useGun = t.checked; draw(); return; }
        if ((b = c("[data-rob]"))) { const r = ROB.find(function (x) { return x[0] === b.dataset.rob; }); const rl = robList().find(function (x) { return x[0] === r[0]; }) || r; send("robberyCategory", { category: r[0], useGun: ownsGun() && useGun }); ROBJOB = { pts0: D && D.points || 0, kudos0: D && D.kudos || 0, label: rl[1], pic: r[2], t: Date.now(), noteBefore: JSON.stringify(D && D.pickpocketNotice || null), ovBefore: ovKey(), stage: 0 }; VIEW = "robgo"; draw(); return; }
        if ((b = c("[data-pick]"))) { send("pickpocketTarget", { targetId: b.dataset.pick }); PICKJOB = { pts0: D && D.points || 0, kudos0: D && D.kudos || 0, name: b.dataset.pn, bg: MUGSHOTS + encodeURIComponent(String(b.dataset.pick).trim()) + ".png", t: Date.now(), noteBefore: JSON.stringify(D && D.pickpocketNotice || null) }; VIEW = "pickgo"; draw();  /* (2026-12-27) stays on the job, mark's face behind, until the result comes in */ return; }
        if ((b = c("[data-graf]"))) { send("graffitiAttempt", { size: b.dataset.graf }); GRAFJOB = { size: b.dataset.graf, t: Date.now(), noteBefore: JSON.stringify(D && D.pickpocketNotice || null) }; VIEW = "grafgo"; draw(); return; }
        if (c("[data-low]")) { const goLow = !lowNow(); send("toggleLayLow", {}); LOWWANT = { v: goLow, t: Date.now() }; say(goLow ? "Laying low..." : "Back on the streets."); VIEW = "sheet"; draw(); return; }
        if ((b = c("[data-heat]"))) { send("reduceHeat", { itemName: b.dataset.heat }); say("Burning it..."); VIEW = "sheet"; draw(); return; }
        if ((b = c("[data-buy]"))) { const it = (D.shopListing || [])[+b.dataset.buy]; if (it) { send("buyItem", { itemName: it.name }); say("You cut a deal with Jean: " + nm(it.name) + " for " + it.price + " creds."); } return; }
        if ((b = c("[data-sell]"))) { send("sellQuote", { itemName: b.dataset.sell }); dismissedOverride = ""; say("Jean turns it over in his hands..."); return; }
        if ((b = c("[data-selldeal]"))) { b.disabled = true; send("sellAccept", { itemName: b.dataset.selldeal }); dismissedOverride = ovKey(); VIEW = "juan"; say("Done. Jean counts out the creds."); return; }
        if (c("[data-sellnah]")) { send("clearOverride", {}); dismissedOverride = ovKey(); VIEW = "juan"; say("Jean shrugs. \"Your loss.\""); draw(); return; }
        if (c("[data-robagain]")) { if (D && D.panelOverride && D.panelOverride.mode === "robberyResult") send("clearOverride", {}); ROBJOB = null; VIEW = "rob"; draw(); return; }
        if (c("[data-robdone]")) { if (D && D.panelOverride && D.panelOverride.mode === "robberyResult") send("clearOverride", {}); ROBJOB = null; VIEW = "sheet"; draw(); return; }
        if (c("[data-haggle]")) { const v = val("msHaggle").replace(/[^0-9]/g, ""); if (!v) { say("Name a number first."); return; } c("[data-haggle]").disabled = true; const hov = D && D.panelOverride || {}; const ask = +hov.askingPrice || +v; HG = { item: hov.itemName || "", offer: +v, ask: ask, pct: Math.round(+v / ask * 100), t: Date.now(), inv: Object.assign({}, D && D.inventory || {}) }; HG.line = pickLine(offerLines(HG.pct)).replace("%c", v); send("haggleOffer", { amount: v }); dismissedOverride = ovKey(); VIEW = "hwait"; return; }
        if (c("[data-sug]")) { const f = $("msFind"); if (f) { f.value = c("[data-sug]").dataset.sug; f.focus(); } const sg = $("msFindSug"); if (sg) sg.innerHTML = ""; return; }
        if (c("[data-find]")) { const v = val("msFind").trim(); if (!v) return;
            /* (2026-12-27) not something Jean stocks at all - he answers straight away, no phone calls */
            if (!FINDNAMES.some(function (k) { return k.toLowerCase() === v.replace(/\s+/g, "").toLowerCase(); })) { JEANSAID = neverHeard("Jean squints. I have never heard of " + v + "."); FINDING = 0; const sg = $("msFindSug"); if (sg) sg.innerHTML = ""; draw(); const f = $("msFind"); if (f) { f.value = ""; f.focus(); } return; }
            send("finderSearch", { itemName: v }); FINDING = Date.now(); FINDNOTE = JSON.stringify(D && D.pickpocketNotice || null); JEANSAID = ""; setTimeout(draw, 20100); draw(); /* (2026-12-27) no "makes a few calls" pop-up - his screen already says he's on the phone */ return; }
        if ((b = c("[data-tt]"))) { TR.target = b.dataset.tt || null; TR.name = b.dataset.tn || ""; TR.offer = {}; draw(); return; }
        if ((b = c("[data-offer]"))) { TR.cr = +val("msTcr") || 0; TR.want = +val("msTwant") || 0; TR.offer[b.dataset.offer] = !TR.offer[b.dataset.offer]; draw(); return; }
        if (c("[data-propose]")) { TR.cr = Math.max(0, +val("msTcr") || 0); TR.want = Math.max(0, +val("msTwant") || 0);
            send("proposeTrade", { targetUserId: TR.target, offerCredits: TR.cr, offerItems: Object.keys(TR.offer).filter(function (k) { return TR.offer[k]; }).map(function (k) { return { itemKey: k, qty: 1 }; }), requestCredits: TR.want, requestItems: [] });
            /* (2026-12-27) stay in the trade panel while waiting, and show the answer there */
            TRADEJOB = { name: TR.name, t: Date.now(), noteBefore: JSON.stringify(D && D.pickpocketNotice || null) }; TR.target = null; VIEW = "tradego"; draw(); return; }
        if ((b = c("[data-crew]"))) { if (b.dataset.crew === "join" && !hasMug()) { VIEW = "welcome"; draw(); return; } send(b.dataset.crew === "quit" ? "quitCrew" : "joinCrew", {}); return; }
        if ((b = c("[data-task]"))) { send(b.dataset.mine === "1" ? "unassignTask" : "joinTask", { taskKey: b.dataset.task }); return; }
        if ((b = c("[data-use]"))) { send("useItem", { itemForDestination: b.dataset.use }); return; }
        if ((b = c("[data-take]"))) { send("takeItem", { taskKey: b.dataset.take, slotType: "required" }); return; }
        if ((b = c("[data-vote]"))) { send("voteHeist", { heistKey: b.dataset.vote }); say("Vote cast."); return; }
        if ((b = c("[data-snitch]"))) { send("wallySquadSnitchLine", { targetUserId: b.dataset.snitch }); say("You've made your accusation."); return; }
        if ((b = c("[data-bw]"))) { send("blockWarVote", { choice: b.dataset.bw }); say(b.dataset.bw === "attack" ? "Charge!" : "Hold the line!"); return; }
        if (c("[data-honour]")) { bagmanSent = true; send("bagmanHonour", {}); draw(); setTimeout(function () { open(false); }, 900); return;   /* (2026-12-29) choice made: tuck the sheet away so they can watch the board */ }
        if (c("[data-cross]")) { bagmanSent = true; send("bagmanDoublecross", {}); draw(); setTimeout(function () { open(false); }, 900); return;   /* (2026-12-29) choice made: tuck the sheet away so they can watch the board */ }
        if ((b = c("[data-gender]"))) { send("becomePerp", b.dataset.gender ? { gender: b.dataset.gender } : {}); busy("WELCOME", "Getting you sorted..."); WAITPICK = Date.now(); VIEW = "welcome"; return; }
        if ((b = c("[data-mug]"))) { send("pickMugshot", { choice: String(b.dataset.mug) }); PICKED = Date.now(); PICKEDPOOL = (D.candidatePool && D.candidatePool[Number(b.dataset.mug) - 1]) || ""; try { localStorage.setItem("msPickedPool", JSON.stringify({ u: userId, p: PICKEDPOOL, t: Date.now() })); } catch (e) {} WELCOMEUNTIL = Date.now() + 7000; setTimeout(draw, 7100); VIEW = "sheet"; draw(); return; }
        if (c("[data-oi]")) { send("oiResponse", {}); dismissedOverride = ovKey(); VIEW = "sheet"; draw(); return; }
        const ov = D && D.panelOverride || {};
        if (c("[data-arrest]")) { send("confirmArrest", { perpId: ov.perpId || "", perpName: ov.perpName || "", severity: ov.severity || "minor", kudosPenalty: ov.kudosPenalty || 0 }); dismissedOverride = ovKey(); VIEW = "sheet"; draw(); return; }
        if (c("[data-distract]")) { send("confirmDistract", { perpId: ov.perpId || "", perpName: ov.perpName || "" }); dismissedOverride = ovKey(); VIEW = "sheet"; draw(); return; }
        if ((b = c("[data-accept]"))) { send("acceptTrade", { tradeId: b.dataset.accept }); dismissedOverride = ovKey(); VIEW = "sheet"; draw(); return; }
        if ((b = c("[data-decline]"))) { send("declineTrade", { tradeId: b.dataset.decline }); dismissedOverride = ovKey(); VIEW = "sheet"; draw(); return; }
        if (c("[data-ovok]")) { send("clearOverride", {}); dismissedOverride = ovKey(); VIEW = "sheet"; draw(); return; }
        if ((b = c("[data-dob]"))) { send("wallySquadDobIn", { targetUserId: b.dataset.dob, targetPlatform: b.dataset.dobp }); return; }
        if ((b = c("[data-swap]"))) { send("wallySquadReplaceItem", { taskKey: b.dataset.swap, slotType: "required" }); say("Swapped for a dud. Nobody noticed."); return; }
        if (c("[data-pboard]")) { if (cbTooSmall(c("[data-pboard]"))) return; if (window.CrimeBoard) { window.CrimeBoard.setAccess({ crime: false, market: true }); window.CrimeBoard.open("market"); cbFly(e); } return; }
        if (c("[data-cboard]")) { if (cbTooSmall(c("[data-cboard]"))) return; if (window.CrimeBoard) { window.CrimeBoard.setAccess({ crime: true, market: false }); window.CrimeBoard.open("crime"); cbFly(e); } return; }
        if (c("[data-radio]")) { send("radioBeeps", {}); say("Boop boop boop..."); return; }
        if (c("[data-jperp]")) { send("toggleJudgePerpMode", {}); return; }
        if (c("[data-panon]")) { send("togglePerpAnonMode", {}); return; }  /* (2026-12-28) crew character <-> ordinary perp */
        if ((b = c("[data-macsug]"))) { const nmS = b.dataset.macsug, k = macKind(nmS); const sg = $("msMacSug"); if (sg) sg.innerHTML = ""; MAC.q = nmS; if (k) { MACWANT = { name: nmS, at: Date.now() }; send("macRecordRead", { name: nmS, type: k }); } else { send("macSearch", { query: nmS }); } VIEW = "override"; dismissedOverride = ""; return; }  /* (2026-12-28) a picked suggestion opens that record directly */
        if (c("[data-macsearch]")) { MAC.q = val("msMacQ").trim(); if (!MAC.q) return; MACWANT = { mode: "macSearchResults", at: Date.now() }; send("macSearch", { query: MAC.q }); VIEW = "override"; dismissedOverride = ""; say("Searching..."); return; }
        if ((b = c("[data-macbrowse]"))) { MACWANT = { mode: "macBrowseAlphabet", at: Date.now() }; send("macBrowseAlphabet", { category: b.dataset.macbrowse }); VIEW = "override"; dismissedOverride = ""; draw(); return; }
        if ((b = c("[data-macl]"))) { MACWANT = { mode: "macBrowseResults", at: Date.now() }; VIEW = "override"; dismissedOverride = ""; draw(); send("macBrowseLetter", { category: b.dataset.macc, letter: b.dataset.macl }); return; }
        if ((b = c("[data-macrec]"))) { MACWANT = { name: b.dataset.macrec, at: Date.now() }; VIEW = "override"; dismissedOverride = ""; draw(); send("macRecordRead", { name: b.dataset.macrec, type: b.dataset.mact }); return; }
        if (c("[data-macback]")) { send("macBackToSearchResults", {}); return; }
        if (c("[data-macflag]")) { send("macFlagToGm", { name: ov.name, type: ov.type }); say("Flagged to the GM."); return; }
    }


    /* (2026-12-27) graffiti tag built like the OBS one: the Twitch picture run through "find edges" (only the strong lines),
       laid over the blue paint splat in overlay mode. Made once per picture on a canvas, then reused. */
    const TAGART = {};
    function tagArt(url) {
        if (!url) return "";
        if (TAGART[url] !== undefined) return TAGART[url];
        TAGART[url] = "";
        const pic = new Image(), splat = new Image(); let n = 0;
        pic.crossOrigin = "anonymous"; pic.onload = splat.onload = function () { if (++n === 2) build(); };
        pic.onerror = splat.onerror = function () {};
        pic.src = url; splat.src = "tag-mask.png";
        function build() {
            try {
                const S = 256, c = document.createElement("canvas"); c.width = c.height = S; const x = c.getContext("2d");
                x.drawImage(pic, 0, 0, S, S); const p = x.getImageData(0, 0, S, S).data;
                const g = new Float32Array(S * S), b = new Float32Array(S * S);
                for (let i = 0; i < S * S; i++) g[i] = (p[i * 4] * .3 + p[i * 4 + 1] * .59 + p[i * 4 + 2] * .11) / 255;
                for (let y = 1; y < S - 1; y++) for (let xx = 1; xx < S - 1; xx++) { let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += g[(y + dy) * S + xx + dx]; b[y * S + xx] = s / 9; }
                const ink = new Float32Array(S * S).fill(1);
                for (let y = 1; y < S - 1; y++) for (let xx = 1; xx < S - 1; xx++) {
                    const k = function (dx, dy) { return b[(y + dy) * S + xx + dx]; };
                    const gx = -k(-1, -1) - 2 * k(-1, 0) - k(-1, 1) + k(1, -1) + 2 * k(1, 0) + k(1, 1);
                    const gy = -k(-1, -1) - 2 * k(0, -1) - k(1, -1) + k(-1, 1) + 2 * k(0, 1) + k(1, 1);
                    const m = Math.sqrt(gx * gx + gy * gy);
                    ink[y * S + xx] = m < .35 ? 1 : Math.max(0, 1 - (m - .35) * 2.2);  /* only strong edges become lines */
                }
                x.clearRect(0, 0, S, S); x.drawImage(splat, 0, 0, S, S); const o = x.getImageData(0, 0, S, S), d = o.data;
                /* pink lines only, inside the splat shape; everything else see-through */
                for (let i = 0; i < S * S; i++) { const sa = d[i * 4 + 3] / 255, line = 1 - ink[i];
                    d[i * 4] = 190; d[i * 4 + 1] = 20; d[i * 4 + 2] = 190; d[i * 4 + 3] = Math.round(255 * Math.min(1, line * 1.8) * sa); }
                x.putImageData(o, 0, 0); TAGART[url] = c.toDataURL("image/png"); draw();
            } catch (e) { }
        }
        return "";
    }
    const ACH = [["Rich", "Stack up 100,000 Creds.", 0], ["First Failure", "Get busted on a job for the first time.", 0], ["Not Buying Jean a Boat", "Talk Jean down to half his price, or less, and still get the deal. He only falls for it once.", 0], ["Banksy Who?", "Pull off 10 successful tags.", 0], ["Wheeler Dealer", "Complete 10 trades with other players.", 0], ["Off the Grid", "Lay low until your heat is all gone.", 0], ["Pickpocket Pro", "Land 10 successful pickpockets.", 0], ["Pickpocket Veteran", "Land 100 successful pickpockets.", 0], ["First Big Heist", "Take part in your first Big Heist.", 0], ["Born Unlucky", "Get arrested 5 times.", 0], ["Cube Yoyo", "Get arrested 20 times.", 0], ["Busted!", "Get arrested for the very first time.", 0], ["Robbery Pro", "Pull off 10 successful robberies.", 0], ["Robber Veteran", "Pull off 100 successful robberies.", 0], ["Clean Getaway", "Escape a Big Heist without getting caught.", 0], ["Smooth Criminal", "Complete 5 Big Heists.", 0], ["Street Cred", "Reach 100 Kudos.", 0], ["Known Face", "Reach 500 Kudos.", 0], ["Local Legend", "Reach 2,000 Kudos.", 0], ["In the Red", "Let your Kudos drop below zero.", 1], ["Enlisted", "Take part in your first Block War.", 0], ["First Blood", "Win your first Block War.", 0], ["Block Captain", "Win 5 Block Wars.", 0], ["Block Warlord", "Win 10 Block Wars.", 0], ["Last Block Standing", "Win 25 Block Wars.", 0], ["Survivor", "See a Block War through to the end.", 0], ["Coward's Way Out", "Flee a Block War by not voting.", 1], ["Too Hot for the Judges", "Be in a Block War the Judges break up.", 1], ["Glutton for Punishment", "Lose 5 Block Wars.", 1], ["Turncoat", "Fight for both blocks across different wars.", 1], ["Undercover", "Get picked as Wally Squad for the first time.", 0], ["Inside Job", "As Wally Squad, sabotage a task that sinks the heist.", 0], ["Ghost", "Finish a Big Heist as Wally Squad without getting caught.", 0], ["Backstabber", "Dob in a crewmate on your way out as Wally Squad.", 0]];
    const GUIDE = { Crowbar: "Forces doors and crates. Needed for most break-ins.", Lockpick: "Quiet way through locks.", HackingTool: "Gets you into terminals, cameras and timelocks.", SafeCrackingKit: "For vaults and safes. Pair it with the Safecracking skill.", FakeIDKit: "Talk your way past front desks and checkpoints.", Grapple: "Up walls, across gaps, out of windows.", Gun: "Makes robberies easier, but adds heat.", Disguise: "Blend in, or burn it to drop your heat.", C4: "Blows the door off anything. Very loud.", SmokeBomb: "Covers an escape, or burn it to drop your heat.", NitroInjector: "Extra speed for the getaway driver.", SignalJammer: "Knocks out comms and alarms for a while.", Thermite: "Burns through locks and bars.", SpyDrone: "Scout ahead before anyone goes in." };

    // ---------- start ----------
    function build() {
        const wrap = document.createElement("div");
        wrap.id = "ms"; if (PANEL) wrap.className = "msPanel open ready";
        wrap.innerHTML = '<div id="msCap"><span><b id="msCapTxt" style="font-weight:inherit">MY CHARACTER</b> <small>&#9660;</small></span></div><div id="msSheet"><div id="msTop"></div><div id="msMe"></div></div><div id="msJean"></div><div id="msToast"></div>';
        (PANEL && document.getElementById("msPanelHost") || document.body).appendChild(wrap);
        if (PANEL) { window.addEventListener("resize", fitPanel); setTimeout(fitPanel, 0); setTimeout(fitPanel, 800); }
        document.addEventListener("click", onClick);
        setTimeout(function () { wrap.classList.add("ready"); }, 600);
        // keep the tucked-away sheet fully hidden when its contents change size (pictures loading etc.)
        try { new ResizeObserver(function () { place(); }).observe($("msSheet")); } catch (e) { setInterval(place, 1000); }  // no slide animation on first load
        // Enter in Jean's boxes = press the button
        // (2026-12-27) ASK JEAN TO FIND: our own suggestion list under the box (OBS can't show the browser's built-in drop-downs)
        /* (2026-12-28) M.A.C. suggestions as you type - our own buttons, since OBS never shows the browser's dropdown */
        document.addEventListener("input", function (e) { if (!e.target || e.target.id !== "msMacQ") return; const sg = $("msMacSug"); if (!sg) return;
            const q = e.target.value.trim().toLowerCase(); if (q.length < 3 || !MACNAMES) { sg.innerHTML = ""; return; }  /* suggestions from 3 letters */
            const st = MACNAMES.filter(function (n) { return n.toLowerCase().indexOf(q) === 0; }), mid = MACNAMES.filter(function (n) { const l = n.toLowerCase(); return l.indexOf(q) > 0; });
            sg.innerHTML = st.concat(mid).slice(0, 8).filter(function (n) { return n.toLowerCase() !== q; }).map(function (n) { return '<button data-macsug="' + esc(n) + '">' + esc(n) + '</button>'; }).join(""); });
        document.addEventListener("input", function (e) { if (!e.target || e.target.id !== "msFind") return; const sg = $("msFindSug"); if (!sg) return;
            const q = e.target.value.trim().toLowerCase().replace(/\s+/g, ""); if (!q) { sg.innerHTML = ""; return; }
            const all = FINDNAMES.map(function (k) { return nm(k); }), key = function (n) { return n.toLowerCase().replace(/\s+/g, ""); };
            const hits = all.filter(function (n) { return key(n).indexOf(q) === 0; }).concat(all.filter(function (n) { return key(n).indexOf(q) > 0; })).slice(0, 5);
            sg.innerHTML = hits.filter(function (n) { return key(n) !== q; }).map(function (n) { return '<button data-sug="' + esc(n) + '">' + esc(n) + '</button>'; }).join(""); });
        document.addEventListener("keydown", function (e) { if (e.key !== "Enter" || !e.target || !e.target.id) return; const b = e.target.id === "msFind" ? document.querySelector("[data-find]") : e.target.id === "msHaggle" ? document.querySelector("[data-haggle]") : null; if (b && !b.disabled) { e.preventDefault(); b.click(); } });
        place();
        setInterval(function () { if (!MSDOWN && isOpen() && (TIP.active || jailed() || VIEW === "robgo" || VIEW === "pickgo" || VIEW === "grafgo" || VIEW === "sheet" || VIEW === "vote" || VIEW === "blockwar" || VIEW === "heist")) draw(); }, 1000);
    }
    if (typeof Twitch !== "undefined" && Twitch.ext) (PANEL && window.bhOnAuth ? window.bhOnAuth : function (f) { Twitch.ext.onAuthorized(f); })(function (auth) {  /* (2026-12-29) in the panel, panel-boot.js shares the one login */ const first = !token; token = auth.token; userId = auth.userId && auth.userId.charAt(0) === "U" ? auth.userId.slice(1) : userId; if (first) poll(); });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
