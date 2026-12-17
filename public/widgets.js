// Dessin des overlays (le même code sert au panneau et à l'overlay de LIVE Studio).
(function () {
  const PERIODES = { live: "du live", jour: "du jour", hier: "d'hier", semaine: "de la semaine", mois: "du mois", total: "de tous les temps" };
  const CRITERES = { dons: "donateurs", likes: "tapoteurs", messages: "bavards", partages: "partageurs" };
  const CRIT1 = { dons: "Meilleur donateur", likes: "Meilleur tapoteur", messages: "Le plus bavard", partages: "Meilleur partageur" };
  const UNITE = { dons: "🪙", likes: "❤️", messages: "💬", partages: "↗️" };
  const METRIQUES = {
    likes: ["❤️", "j'aime", e => e.live.likesSalle || e.totaux.live.likes],
    abonnes: ["➕", "nouveaux abonnés", e => e.totaux.live.abonnes],
    partages: ["↗️", "partages", e => e.totaux.live.partages],
    spectateurs: ["👀", "spectateurs", e => e.live.spectateurs],
    messages: ["💬", "messages", e => e.totaux.live.messages],
    abonnesSemaine: ["➕", "abonnés cette semaine", e => e.totaux.semaine.abonnes],
    likesSemaine: ["❤️", "j'aime cette semaine", e => e.totaux.semaine.likes],
  };
  const DERNIERS = { abonne: "Dernier abonné", cadeau: "Dernier cadeau", partage: "Dernier partage" };

  // types : taille « naturelle » du dessin (il est ensuite agrandi ou réduit pour remplir sa boîte)
  const TYPES = {
    top3: { nom: "Top 3 (podium)", l: 720, h: 360, defaut: { periode: "semaine", critere: "dons" } },
    meilleur: { nom: "Le meilleur (1 personne)", l: 420, h: 470, defaut: { periode: "semaine", critere: "dons" } },
    classement: { nom: "Classement (liste)", l: 560, h: 520, defaut: { periode: "jour", critere: "dons", n: 5 } },
    compteur: { nom: "Compteur", l: 460, h: 150, defaut: { metrique: "likes" } },
    dernier: { nom: "Dernier abonné / cadeau", l: 600, h: 150, defaut: { quoi: "abonne" } },
    texte: { nom: "Texte libre", l: 640, h: 120, defaut: { titre: "Merci à vous ❤️" } },
  };

  // couleurs de base de chaque style (le panneau peut changer chacune d'elles, overlay par overlay)
  const THEMES = {
    or:    { nom: "Doré",       fond: "#1e0c30", op: 0.9,  bord: "#e9b949", titre: "#ffd77a", texte: "#ffffff", accent: "#ffd77a" },
    neon:  { nom: "Néon",       fond: "#080618", op: 0.85, bord: "#ff4fa3", titre: "#6ff3ff", texte: "#ffffff", accent: "#ff7fc0" },
    hud:   { nom: "HUD (XOXO)", fond: "#05070a", op: 0.6,  bord: "#ffffff", titre: "#ffffff", texte: "#ffffff", accent: "#ff2d55" },
    verre: { nom: "Verre",      fond: "#ffffff", op: 0.16, bord: "#ffffff", titre: "#ffffff", texte: "#ffffff", accent: "#ffffff" },
    sans:  { nom: "Sans fond",  fond: "#000000", op: 0,    bord: "#ffffff", titre: "#ffffff", texte: "#ffffff", accent: "#ffffff" },
  };
  const CHAMPS_COULEUR = { fond: "Fond", bord: "Bordure", titre: "Titre", texte: "Texte", accent: "Accent" };
  const rgba = (h, a) => { h = String(h || "#000").replace("#", ""); if (h.length === 3) h = h.replace(/./g, c => c + c); const n = parseInt(h, 16) || 0; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  function couleurs(w) {
    const T = THEMES[w.theme] || THEMES.or, c = { ...T, ...(w.couleurs || {}) };
    const op = Math.max(0, Math.min(1, Number(c.op)));
    return `--fond:${rgba(c.fond, op)};--fondPlein:${c.fond};--fondPh:${rgba(c.fond, Math.max(0.6, op))};--bord:${c.bord};--titre:${c.titre};--texte:${c.texte};--accent:${c.accent};`
      + `--lueur:${w.theme === "sans" || w.theme === "hud" ? "transparent" : rgba(c.bord, 0.55)};--lueur2:${w.theme === "or" ? rgba(c.bord, 0.18) : "transparent"};`
      + `--ligne:${rgba(c.accent, 0.12)};--ligne1:${rgba(c.accent, 0.3)};--argent:${w.theme === "hud" ? c.bord : "#dfe6f0"};--bronze:${w.theme === "hud" ? c.bord : "#e0955a"};`;
  }
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const nombre = n => (n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(".", ",") + " k" : String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
  function photo(p, taille, cls = "") {
    const init = esc((p && p.nom || "?").trim().charAt(0).toUpperCase() || "?");
    const img = p && p.photo ? `<img src="${esc(p.photo)}" onerror="this.remove()">` : "";
    return `<div class="ph ${cls}" style="width:${taille}px;height:${taille}px;font-size:${taille * 0.45}px"><span>${init}</span>${img}</div>`;
  }
  function titreAuto(w) {
    if (w.titre) return w.titre;
    if (w.type === "top3") return `Top 3 ${CRITERES[w.critere] || ""} ${PERIODES[w.periode] || ""}`;
    if (w.type === "meilleur") return `${CRIT1[w.critere] || ""} ${PERIODES[w.periode] || ""}`;
    if (w.type === "classement") return `Top ${w.n || 5} ${CRITERES[w.critere] || ""} ${PERIODES[w.periode] || ""}`;
    if (w.type === "compteur") return (METRIQUES[w.metrique] || METRIQUES.likes)[1];
    if (w.type === "dernier") return DERNIERS[w.quoi] || "";
    return "";
  }
  const valeur = (w, p) => (w.critere !== "dons" || w.montant) && p && p.valeur ? `<div class="val">${nombre(p.valeur)} ${UNITE[w.critere] || ""}</div>` : "";
  const liste = (w, e) => (e && e.classements[`${w.periode}:${w.critere}`]) || [];

  function contenu(w, e) {
    const t = `<div class="titre">${w.theme === "hud" ? '<span class="sl">//</span>' : ""}${esc(titreAuto(w))}</div>`;
    if (w.type === "top3") {
      const l = liste(w, e), place = (p, n, taille) => `<div class="place p${n}">${n === 1 ? '<div class="couronne">👑</div>' : ""}${photo(p, taille)}<div class="rang">${n}</div><div class="nom">${esc(p ? p.nom : "…")}</div>${valeur(w, p)}</div>`;
      return `${t}<div class="podium">${place(l[1], 2, 118)}${place(l[0], 1, 158)}${place(l[2], 3, 100)}</div>`;
    }
    if (w.type === "meilleur") {
      const p = liste(w, e)[0];
      return `${t}<div class="seul"><div class="couronne grande">👑</div>${photo(p, 230, "or")}<div class="nom grand">${esc(p ? p.nom : "À prendre !")}</div>${valeur(w, p)}</div>`;
    }
    if (w.type === "classement") {
      const l = liste(w, e), n = Math.max(1, Math.min(10, w.n || 5));
      let r = ""; for (let i = 0; i < n; i++) { const p = l[i]; r += `<div class="ligne r${i + 1}"><div class="num">${i + 1}</div>${photo(p, 54)}<div class="nom">${esc(p ? p.nom : "…")}</div>${valeur(w, p)}</div>`; }
      return `${t}<div class="liste">${r}</div>`;
    }
    if (w.type === "compteur") {
      const m = METRIQUES[w.metrique] || METRIQUES.likes;
      return `<div class="compteur"><div class="ico">${m[0]}</div><div><div class="gros">${nombre(e ? m[2](e) : 0)}</div><div class="lib">${esc(w.titre || m[1])}</div></div></div>`;
    }
    if (w.type === "dernier") {
      const p = e && e.derniers[w.quoi];
      return `<div class="dernier">${photo(p, 100)}<div><div class="lib">${esc(titreAuto(w))}</div><div class="nom grand">${esc(p ? p.nom : "…")}</div>${w.quoi === "cadeau" && p && p.detail ? `<div class="detail">${p.image ? `<img src="${esc(p.image)}">` : ""}${esc(p.detail)}</div>` : ""}</div></div>`;
    }
    return w.theme === "hud" ? `<div class="texte"><span class="sl">//</span>${esc(w.titre || "")}<span class="sl">//</span></div>` : `<div class="texte">${esc(w.titre || "")}</div>`;
  }

  // dessine un widget dans sa boîte (div positionnée), en gardant ses proportions
  function rendre(boite, w, e, marque = "XOXO") {
    const T = TYPES[w.type] || TYPES.texte;
    let h0 = T.h; if (w.type === "classement") h0 = 92 + 66 * Math.max(1, Math.min(10, w.n || 5));
    const deco = w.theme === "hud" ? `<i class="hud coin c1"></i><i class="hud coin c3"></i><i class="hud biseau1"></i><i class="hud biseau2"></i><i class="hud barre"></i>`
      + (h0 >= 140 ? `<i class="hud slashs"></i><i class="hud marque">${esc(marque)}</i><i class="hud x">✕✕✕</i>` : `<i class="hud slashs" style="top:auto;bottom:10px;width:80px"></i>`) : "";
    const html = `<div class="w w-${w.type} theme-${w.theme || "or"}" style="width:${T.l}px;height:${h0}px;${couleurs(w)}">${contenu(w, e)}${deco}</div>`;
    if (boite.__html !== html) { boite.innerHTML = html; boite.__html = html; }
    const el = boite.firstChild;
    // si le contenu dépasse (titre sur plusieurs lignes, pièces…), on agrandit le module
    // puis on réduit le tout pour que rien ne sorte du cadre
    el.style.height = "auto";
    const h = Math.max(h0, Math.ceil(el.scrollHeight));
    el.style.height = h + "px";
    const s = Math.min(boite.clientWidth / T.l, boite.clientHeight / h) || 0;
    el.style.transform = `translate(${(boite.clientWidth - T.l * s) / 2}px, ${(boite.clientHeight - h * s) / 2}px) scale(${s})`;
  }

  // fausses données pour voir la disposition avant le live
  function exemple() {
    const noms = ["Léa", "Kévin", "Sarah", "Mamie Josette", "Yanis", "Inès", "Tom", "Nour", "Jade", "Lucas"];
    const cl = (base) => noms.map((n, i) => ({ id: "x" + i, nom: n, photo: "", valeur: Math.round(base / (i + 1)) }));
    const c = {}; for (const p of Object.keys(PERIODES)) for (const k of Object.keys(CRITERES)) c[`${p}:${k}`] = cl(k === "likes" ? 4200 : 900);
    const tot = { pieces: 1890, likes: 12480, partages: 37, messages: 812, abonnes: 54, cadeaux: 160, personnes: 210 };
    const totaux = {}; for (const p of Object.keys(PERIODES)) totaux[p] = tot;
    return { exemple: true, live: { spectateurs: 63, spectMax: 88, likesSalle: 12480 }, totaux, classements: c, derniers: { abonne: { nom: "Jade" }, cadeau: { nom: "Kévin", detail: "5 × Rose" }, partage: { nom: "Tom" } } };
  }

  window.Widgets = { THEMES, CHAMPS_COULEUR, TYPES, PERIODES, CRITERES, METRIQUES, DERNIERS, rendre, exemple, titreAuto };
})();
