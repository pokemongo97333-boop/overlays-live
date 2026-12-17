// Mise à jour automatique depuis GitHub : télécharge les fichiers de l'appli listés dans version.json.
// Ne touche jamais à donnees/, donnees_demo/, node_modules/ ni aux fichiers .bat.
"use strict";
const fs = require("fs"), path = require("path");
const RACINE = __dirname, PERSO = path.join(RACINE, "donnees");
const CONF = Object.assign({ depot: "pokemongo97333-boop/overlays-live", branche: "main", chemin: "" },
  (() => { try { return JSON.parse(fs.readFileSync(path.join(PERSO, "maj.json"), "utf8")); } catch { return {}; } })());
const F_JETON = path.join(PERSO, "jeton_github.txt");
const jeton = () => { try { return fs.readFileSync(F_JETON, "utf8").trim(); } catch { return ""; } };
const locale = () => { try { return JSON.parse(fs.readFileSync(path.join(RACINE, "version.json"), "utf8")); } catch { return { version: 0, fichiers: [] }; } };

async function telecharger(f) {
  const p = [CONF.chemin, f].filter(Boolean).join("/").split("/").map(encodeURIComponent).join("/");
  const h = { "Accept": "application/vnd.github.raw", "User-Agent": "overlays-live", "X-GitHub-Api-Version": "2022-11-28" };
  const j = jeton(); if (j) h.Authorization = "Bearer " + j;
  const r = await fetch(`${process.env.MAJ_API || "https://api.github.com"}/repos/${CONF.depot}/contents/${p}?ref=${encodeURIComponent(CONF.branche)}`, { headers: h, signal: AbortSignal.timeout(20000) });
  if (r.status === 404 || r.status === 401 || r.status === 403) { const e = new Error("acces"); e.code = r.status; throw e; }
  if (!r.ok) throw new Error("GitHub a répondu " + r.status);
  return Buffer.from(await r.arrayBuffer());
}
const sur = f => typeof f === "string" && !path.isAbsolute(f) && !f.split(/[\\/]/).includes("..")
  && !/^(donnees|donnees_demo|node_modules)([\\/]|$)/.test(f) && !/\.bat$/i.test(f);

async function verifier() {
  const loc = locale();
  try {
    const dist = JSON.parse((await telecharger("version.json")).toString("utf8"));
    return { locale: loc.version, distante: dist.version, dispo: dist.version > loc.version, notes: dist.notes || "" };
  } catch (e) { return { locale: loc.version, erreur: e.message === "acces" ? "acces" : e.message }; }
}
async function installer() {
  const brut = await telecharger("version.json"), dist = JSON.parse(brut.toString("utf8"));
  const fichiers = (dist.fichiers || []).filter(sur);
  const recus = [];
  for (const f of fichiers) recus.push([f, await telecharger(f)]);   // tout télécharger d'abord
  for (const [f, d] of recus) {                                       // puis tout écrire
    const cible = path.join(RACINE, f);
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    fs.writeFileSync(cible + ".nouveau", d); fs.renameSync(cible + ".nouveau", cible);
  }
  fs.writeFileSync(path.join(RACINE, "version.json"), brut);
  return { version: dist.version, n: recus.length };
}
function enregistrerJeton(j) { fs.mkdirSync(PERSO, { recursive: true }); fs.writeFileSync(F_JETON, String(j || "").trim()); }
module.exports = { verifier, installer, enregistrerJeton, CONF };
