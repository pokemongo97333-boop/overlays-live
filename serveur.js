// Overlays du live : écoute ton live TikTok, garde tes stats (donateurs, tapoteurs, abonnés…)
// et sert des overlays que tu places toi-même dans le panneau (http://127.0.0.1:21216).
// Tout reste sur ton PC : stats.json, photos/ et reglages.json ne sont jamais envoyés ailleurs.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const { WebSocketServer } = require("ws");
const MAJ = require("./maj");

process.on("uncaughtException", e => console.log("⚠️ Erreur rattrapée :", e && e.message));
process.on("unhandledRejection", e => console.log("⚠️ Erreur rattrapée :", e && e.message));

const PORT = 21216;
const DEMO = process.argv.includes("--demo");
const DOSSIER = path.join(__dirname, DEMO ? "donnees_demo" : "donnees");
const PHOTOS = path.join(DOSSIER, "photos");
fs.mkdirSync(PHOTOS, { recursive: true });
const F_STATS = path.join(DOSSIER, "stats.json"), F_REGLAGES = path.join(DOSSIER, "reglages.json");

const lireJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const ecrire = (f, o) => { try { fs.writeFileSync(f + ".tmp", JSON.stringify(o)); fs.renameSync(f + ".tmp", f); } catch (e) { console.log("⚠️ Sauvegarde impossible :", e.message); } };

// ---------- réglages : compte TikTok + dispositions des overlays ----------
const reglages = lireJson(F_REGLAGES, {});
reglages.compte = reglages.compte || "";
reglages.dispositions = reglages.dispositions || { principale: { widgets: [] } };
const sauverReglages = () => ecrire(F_REGLAGES, reglages);

// ---------- stats ----------
// jours[date][id] = [pieces, likes, partages, messages, abonnements, cadeaux]
const S = lireJson(F_STATS, {});
S.users = S.users || {}; S.jours = S.jours || {}; S.lives = S.lives || []; S.derniers = S.derniers || {};
const PIECES = 0, LIKES = 1, PARTAGES = 2, MESSAGES = 3, ABOS = 4, CADEAUX = 5;
let session = null;   // le live en cours : { salle, debut, users: {id: [...]}, tot: [...], spect, spectMax }
let sale = false, minSauve = null;
function changer() {
  sale = true;
  if (!minSauve) minSauve = setTimeout(() => { minSauve = null; ecrire(F_STATS, S); }, 3000);
}
const jour = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function debutLive(salle) {
  if (session && String(session.salle) === String(salle)) return;
  const reprise = S.lives.find(l => String(l.salle) === String(salle));   // relance du pont pendant le même live
  session = reprise ? { ...reprise, users: reprise.users || {} } : { salle: String(salle), debut: Date.now(), fin: 0, users: {}, tot: [0, 0, 0, 0, 0, 0], spect: 0, spectMax: 0 };
  if (!reprise) { S.lives.push(session); if (S.lives.length > 400) S.lives.splice(0, S.lives.length - 400); }
  else S.lives[S.lives.indexOf(reprise)] = session;
  changer();
}
function ajouter(u, champ, n) {
  if (!u || !n) return;
  const j = jour(), J = (S.jours[j] = S.jours[j] || {});
  (J[u.id] = J[u.id] || [0, 0, 0, 0, 0, 0])[champ] += n;
  if (session) { (session.users[u.id] = session.users[u.id] || [0, 0, 0, 0, 0, 0])[champ] += n; session.tot[champ] += n; }
  changer();
}

// ---------- utilisateurs + photos (gardées en local : les liens de TikTok expirent) ----------
const lien = o => o && (o.url?.[0] || o.urlList?.[0] || o.url_list?.[0]);
const enCours = new Set();
function personne(d) {
  const u = d.user || d;
  const id = String(u.userId || u.id || u.uniqueId || u.secUid || "");
  if (!id || id === "0") return null;
  const nom = String(u.nickname || u.uniqueId || "Anonyme").slice(0, 40);
  const photo = d.profilePictureUrl || lien(u.avatarThumb) || lien(u.avatarMedium) || lien(u.profilePicture) || "";
  const e = S.users[id] || (S.users[id] = { nom, pseudo: u.uniqueId || "", photo: "" });
  e.nom = nom; if (u.uniqueId) e.pseudo = u.uniqueId;
  if (photo && photo !== e.photo) { e.photo = photo; e.photoOK = false; }
  return { id, ...e };
}
const fichierPhoto = id => path.join(PHOTOS, id.replace(/[^\w-]/g, "_") + ".jpg");
async function photoLocale(id) {
  const e = S.users[id]; if (!e || !e.photo || e.photoOK || enCours.has(id)) return;
  enCours.add(id);
  try {
    const r = await fetch(e.photo, { signal: AbortSignal.timeout(10000) });
    if (r.ok) { fs.writeFileSync(fichierPhoto(id), Buffer.from(await r.arrayBuffer())); e.photoOK = true; e.photoV = Date.now(); changer(); }
  } catch { } finally { enCours.delete(id); }
}

// ---------- classements et compteurs envoyés aux overlays ----------
function lundi(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function joursDe(periode) {
  const now = new Date();
  if (periode === "jour") return [jour(now)];
  if (periode === "hier") { const h = new Date(now); h.setDate(h.getDate() - 1); return [jour(h)]; }
  if (periode === "semaine") { const l = lundi(now), r = []; for (let d = new Date(l); d <= now; d.setDate(d.getDate() + 1)) r.push(jour(d)); return r; }
  if (periode === "mois") return Object.keys(S.jours).filter(k => k.startsWith(jour(now).slice(0, 7)));
  return Object.keys(S.jours);   // total
}
function cumul(periode) {
  if (periode === "live") return session ? session.users : {};
  const t = {};
  for (const j of joursDe(periode)) for (const [id, v] of Object.entries(S.jours[j] || {})) { const a = (t[id] = t[id] || [0, 0, 0, 0, 0, 0]); for (let i = 0; i < 6; i++) a[i] += v[i] || 0; }
  return t;
}
const pers = id => { const e = S.users[id] || { nom: "?" }; return { id, nom: e.nom, photo: e.photoOK ? `/photo/${encodeURIComponent(id)}?v=${e.photoV || 0}` : "" }; };
function etat() {
  const classements = {}, totaux = {};
  for (const p of ["live", "jour", "hier", "semaine", "mois", "total"]) {
    const c = cumul(p), tt = [0, 0, 0, 0, 0, 0];
    for (const v of Object.values(c)) for (let i = 0; i < 6; i++) tt[i] += v[i] || 0;
    totaux[p] = { pieces: tt[PIECES], likes: tt[LIKES], partages: tt[PARTAGES], messages: tt[MESSAGES], abonnes: tt[ABOS], cadeaux: tt[CADEAUX], personnes: Object.keys(c).length };
    for (const [crit, i] of [["dons", PIECES], ["likes", LIKES], ["messages", MESSAGES], ["partages", PARTAGES]])
      classements[`${p}:${crit}`] = Object.entries(c).filter(([, v]) => v[i] > 0).sort((a, b) => b[1][i] - a[1][i]).slice(0, 10).map(([id, v]) => ({ ...pers(id), valeur: v[i] }));
  }
  const l = session || {};
  const der = {}; for (const [k, v] of Object.entries(S.derniers)) der[k] = { ...pers(v.id), detail: v.detail || "", image: v.image || "" };
  const now = Date.now(), dansPeriode = (p, t) => p === "total" || (p === "jour" && t >= new Date().setHours(0, 0, 0, 0)) || (p === "semaine" && t >= lundi().getTime()) || (p === "mois" && t >= new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime());
  const lives = {}; for (const p of ["jour", "semaine", "mois", "total"]) { const ls = S.lives.filter(x => dansPeriode(p, x.debut)); lives[p] = { nombre: ls.length, duree: ls.reduce((s, x) => s + ((x.fin || (x === session ? now : x.vu || x.debut)) - x.debut), 0), spectMax: ls.reduce((m, x) => Math.max(m, x.spectMax || 0), 0) }; }
  return { type: "etat", connecte: !!connecte, compte: reglages.compte, demo: DEMO, live: { debut: l.debut || 0, spectateurs: l.spect || 0, spectMax: l.spectMax || 0, likesSalle: l.likesSalle || 0 }, totaux, classements, derniers: der, lives };
}

// ---------- serveur web + temps réel ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml" };
const PUBLIC = path.join(__dirname, "public");
const serveur = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (req.method === "POST") {
    let corps = ""; req.on("data", c => { corps += c; if (corps.length > 2e6) req.destroy(); });
    req.on("end", () => {
      let o = {}; try { o = JSON.parse(corps || "{}"); } catch { }
      if (u.pathname === "/api/disposition" && o.nom && o.disposition) {
        reglages.dispositions[String(o.nom).slice(0, 40)] = o.disposition; sauverReglages();
        diffuser({ type: "dispositions", dispositions: reglages.dispositions });
      } else if (u.pathname === "/api/supprimer" && o.nom && o.nom !== "principale") {
        delete reglages.dispositions[o.nom]; sauverReglages(); diffuser({ type: "dispositions", dispositions: reglages.dispositions });
      } else if (u.pathname === "/api/compte") {
        const c = String(o.compte || "").replace(/^@/, "").trim().toLowerCase();
        if (/^[a-z0-9._]{2,24}$/.test(c)) { reglages.compte = c; sauverReglages(); brancher(); }
      } else if (u.pathname === "/api/reconnecter") brancher();
      else if (u.pathname === "/api/jeton") MAJ.enregistrerJeton(o.jeton);
      else if (u.pathname === "/api/maj") {
        return MAJ.installer().then(r => {
          res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: true, ...r }));
          console.log(`🔄 Mise à jour : version ${r.version} (${r.n} fichiers). Redémarrage...`);
          ecrire(F_STATS, S); setTimeout(() => process.exit(3), 400);
        }).catch(e => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ ok: false, erreur: e.message })); });
      }
      res.writeHead(200, { "Content-Type": "application/json" }); res.end("{}");
    });
    return;
  }
  if (u.pathname === "/api/maj") return MAJ.verifier().then(r => { res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" }); res.end(JSON.stringify(r)); });
  if (u.pathname.startsWith("/photo/")) {
    const id = decodeURIComponent(u.pathname.slice(7));
    return fs.readFile(fichierPhoto(id), (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "max-age=86400" }); res.end(d); });
  }
  let f = u.pathname === "/" ? "/panneau.html" : u.pathname;
  const p = path.normalize(path.join(PUBLIC, f));
  if (!p.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (e, d) => { if (e) { res.writeHead(404); return res.end("introuvable"); } res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" }); res.end(d); });
});
const wss = new WebSocketServer({ server: serveur });
const diffuser = o => { const s = JSON.stringify(o); for (const c of wss.clients) if (c.readyState === 1) c.send(s); };
wss.on("connection", c => { c.send(JSON.stringify({ type: "dispositions", dispositions: reglages.dispositions })); c.send(JSON.stringify(etat())); });
setInterval(() => { if (sale) { sale = false; diffuser(etat()); } }, 700);
setInterval(() => { if (session && connecte) { session.vu = Date.now(); changer(); } }, 30000);
serveur.on("error", e => { if (e.code === "EADDRINUSE") { console.log(`Les overlays tournent déjà (port ${PORT}). Ferme l'autre fenêtre noire, puis relance.`); process.exit(1); } throw e; });
serveur.listen(PORT, "127.0.0.1", () => {
  console.log(`\n✨ Overlays du live${DEMO ? " (MODE DÉMO, fausses données)" : ""}`);
  console.log(`   Panneau (pour placer tes overlays) : http://127.0.0.1:${PORT}`);
  console.log(`   Overlay à mettre dans LIVE Studio  : http://127.0.0.1:${PORT}/overlay.html  (source Lien, 1080 x 1920)\n`);
  MAJ.verifier().then(r => { if (r.dispo) console.log(`🔄 Nouvelle version disponible (${r.distante}) : clique "Mise à jour" dans le panneau.\n`); });
});

// ---------- connexion au live TikTok (reprise du pont du voyant) ----------
let connecte = false, live = null, generation = 0;
const NAV = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8", "Accept": "text/html,application/json;q=0.9,*/*;q=0.8" };
const lire = async url => (await fetch(url, { headers: NAV, redirect: "follow", signal: AbortSignal.timeout(10000) })).text();
function numeros(txt) { const v = new Set(); for (const re of [/\\?"roomId\\?"\s*:\s*\\?"?(\d{15,})/g, /room_id=(\d{15,})/g]) for (const m of txt.matchAll(re)) if (m[1] !== "0") v.add(m[1]); return [...v]; }
async function salleVivante(id) { try { const j = JSON.parse(await lire(`https://webcast.tiktok.com/webcast/room/check_alive/?aid=1988&region=FR&room_ids=${id}&user_is_login=false`)); const d = (j.data || [])[0]; return d ? !!d.alive : null; } catch { return null; } }
async function trouverSalle(compte) {
  for (const url of [`https://www.tiktok.com/api-live/user/room/?aid=1988&app_name=tiktok_web&device_platform=web_pc&app_language=fr-FR&browser_language=fr-FR&region=FR&sourceType=54&uniqueId=${compte}`, `https://www.tiktok.com/@${compte}/live`]) {
    try {
      const txt = await lire(url);
      if (txt.startsWith("{")) { try { const j = JSON.parse(txt), u = j?.data?.user; if (u && u.roomId !== undefined) { if ((u.status === 2 || j.data.liveRoom?.status === 2) && u.roomId) return u.roomId; continue; } } catch { } }
      for (const id of numeros(txt)) if (await salleVivante(id) !== false) return id;
    } catch { }
  }
  return undefined;
}
function brancher() {
  const g = ++generation;
  try { live && live.disconnect(); } catch { }
  connecte = false; sale = true;
  if (DEMO) return demo();
  if (!reglages.compte) return console.log("👉 Ouvre le panneau et écris ton pseudo TikTok pour te connecter à ton live.");
  const { TikTokLiveConnection, WebcastEvent, ControlEvent, RoomIdRouteConfig } = require("tiktok-live-connector");
  RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute = true;
  live = new TikTokLiveConnection(reglages.compte, { enableExtendedGiftInfo: true });
  const vus = new Set(), deja = id => { if (!id || id === "0") return false; if (vus.has(id)) return true; vus.add(id); if (vus.size > 8000) vus.delete(vus.values().next().value); return false; };
  const idMsg = d => String(d?.common?.msgId ?? d?.msgId ?? "");
  live.on(WebcastEvent.ROOM_USER, d => { const n = Number(d && (d.viewerCount ?? d.totalUser)); if (session && Number.isFinite(n)) { session.spect = n; session.spectMax = Math.max(session.spectMax || 0, n); changer(); } });
  live.on(WebcastEvent.CHAT, d => { const p = personne(d); if (p) ajouter(p, MESSAGES, 1); });
  live.on(WebcastEvent.LIKE, d => { if (deja(idMsg(d))) return; const p = personne(d); if (p) { ajouter(p, LIKES, Number(d.likeCount) || 1); photoLocale(p.id); } if (session && Number(d.totalLikeCount)) session.likesSalle = Number(d.totalLikeCount); });
  live.on(WebcastEvent.FOLLOW, d => { if (deja("f" + idMsg(d))) return; const p = personne(d); if (!p) return; ajouter(p, ABOS, 1); S.derniers.abonne = { id: p.id }; photoLocale(p.id); console.log(`➕ Nouvel abonné : ${p.nom}`); });
  live.on(WebcastEvent.SHARE, d => { if (deja("s" + idMsg(d))) return; const p = personne(d); if (!p) return; ajouter(p, PARTAGES, 1); S.derniers.partage = { id: p.id }; photoLocale(p.id); });
  // cadeaux : comptés au fur et à mesure de la série (même logique que le pont du voyant)
  const series = new Map();
  live.on(WebcastEvent.GIFT, d => {
    if (deja("g" + idMsg(d))) return;
    const g = d.gift || d.giftDetails || d.extendedGiftInfo || {}, p = personne(d); if (!p) return;
    const prix = Number(g.diamondCount ?? g.diamond_count ?? d.diamondCount) || 1, nom = g.name ?? g.giftName ?? d.giftName ?? "cadeau";
    const total = Number(d.repeatCount ?? d.comboCount) || 1, cle = `${p.id}|${d.giftId ?? nom}|${d.groupId || ""}`, s = series.get(cle);
    let avant = s && Date.now() - s.vu < 60000 ? s.compte : 0; if (total < avant) avant = 0;
    const nouveaux = total - avant;
    if (d.repeatEnd) series.delete(cle); else series.set(cle, { compte: total, vu: Date.now() });
    for (const [k, v] of series) if (Date.now() - v.vu > 120000) series.delete(k);
    if (nouveaux <= 0) return;
    ajouter(p, PIECES, prix * nouveaux); ajouter(p, CADEAUX, nouveaux);
    const image = [d.giftDetails?.giftImage?.url?.[0], g.image?.url_list?.[0], g.image?.urlList?.[0], g.icon?.url_list?.[0], d.giftPictureUrl].find(u => typeof u === "string" && u) || "";
    S.derniers.cadeau = { id: p.id, detail: `${nouveaux > 1 ? nouveaux + " × " : ""}${nom}`, image };
    photoLocale(p.id);
    console.log(`🎁 ${p.nom} : ${nouveaux} × ${nom}`);
  });
  live.on(WebcastEvent.STREAM_END, () => { if (session) { session.fin = Date.now(); changer(); } connecte = false; console.log("📴 TikTok signale la fin du live."); });
  live.on(ControlEvent.DISCONNECTED, () => { connecte = false; sale = true; if (g === generation) { console.log("Live déconnecté, nouvel essai dans 20 s…"); plus_tard(20); } });
  let essais = 0, minuteur = null;
  const plus_tard = s => { clearTimeout(minuteur); if (g === generation) minuteur = setTimeout(connecter, s * 1000); };
  function connecter() {
    if (g !== generation) return;
    trouverSalle(reglages.compte).then(id => live.connect(id)).then(s => {
      essais = 0; connecte = true; debutLive(s.roomId); sale = true;
      console.log(`✅ Connecté au live de @${reglages.compte} (salle ${s.roomId}).`);
    }).catch(e => {
      essais++; const attente = Math.min(120, 30 * 2 ** Math.min(2, essais - 1));
      console.log(`… Pas de live trouvé pour @${reglages.compte} (${String(e.message || e).slice(0, 120)}). Nouvel essai dans ${attente} s.`);
      plus_tard(attente);
    });
  }
  console.log(`🔌 Connexion au live de @${reglages.compte}…`);
  connecter();
}

// ---------- mode démo : de faux spectateurs pour tester les overlays ----------
let demoMin = null;
function demo() {
  clearInterval(demoMin); connecte = true; debutLive("demo-" + jour());
  const noms = ["Léa", "Kévin", "Sarah", "Mamie Josette", "Yanis", "Inès", "Tom", "Nour", "Jade", "Lucas", "Chloé", "Rayan"];
  const couleurs = ["#f9a8d4", "#93c5fd", "#fcd34d", "#a7f3d0", "#c4b5fd", "#fdba74"];
  noms.forEach((n, i) => {
    const id = "demo" + i;
    S.users[id] = S.users[id] || { nom: n, pseudo: n.toLowerCase() };
    if (!fs.existsSync(fichierPhoto(id))) fs.writeFileSync(fichierPhoto(id).replace(/\.jpg$/, ".svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${couleurs[i % 6]}"/><circle cx="50" cy="40" r="20" fill="#fff" opacity=".85"/><ellipse cx="50" cy="95" rx="34" ry="28" fill="#fff" opacity=".85"/></svg>`);
  });
  demoMin = setInterval(() => {
    const i = Math.floor(Math.random() ** 1.6 * noms.length), p = { id: "demo" + i, nom: noms[i] };
    const r = Math.random();
    if (r < 0.15) { const prix = [1, 1, 5, 10, 30, 99][Math.floor(Math.random() * 6)]; ajouter(p, PIECES, prix); ajouter(p, CADEAUX, 1); S.derniers.cadeau = { id: p.id, detail: ["Rose", "Rose", "Donut", "Chapeau", "Parfum", "Coeur"][Math.floor(Math.random() * 6)] }; }
    else if (r < 0.2) { ajouter(p, ABOS, 1); S.derniers.abonne = { id: p.id }; }
    else if (r < 0.23) { ajouter(p, PARTAGES, 1); S.derniers.partage = { id: p.id }; }
    else if (r < 0.4) ajouter(p, MESSAGES, 1);
    else ajouter(p, LIKES, 1 + Math.floor(Math.random() * 15));
    session.spect = 40 + Math.floor(Math.random() * 30); session.spectMax = Math.max(session.spectMax, session.spect);
  }, 600);
}
// en démo, les photos sont de petits dessins
const lirePhotoOrig = fichierPhoto;
if (DEMO) for (const k of Object.keys(S.users)) if (k.startsWith("demo")) { S.users[k].photoOK = true; }
if (DEMO) {
  const orig = serveur.listeners("request")[0];
  serveur.removeAllListeners("request");
  serveur.on("request", (req, res) => {
    const m = req.url.match(/^\/photo\/(demo\d+)/);
    if (m) return fs.readFile(lirePhotoOrig(m[1]).replace(/\.jpg$/, ".svg"), (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": "image/svg+xml" }); res.end(d); });
    orig(req, res);
  });
  setTimeout(() => { for (const k of Object.keys(S.users)) if (k.startsWith("demo")) S.users[k].photoOK = true; }, 100);
}

brancher();
process.on("SIGINT", () => { ecrire(F_STATS, S); process.exit(0); });
