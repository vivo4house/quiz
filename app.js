/* Application de révision — voir quiz.md, § 5.
 * Données : window.QUIZ_DATA (data/donnees.js), sinon data/index.json et data/<chapitre>.json.
 * Progression : localStorage. Aucune connexion nécessaire.
 */
"use strict";

const CLE_PROGRESSION = "quiz-revisions-progression-v1";
const app = document.getElementById("app");
const fil = document.getElementById("fil");

let DONNEES = null;      // { index, chapitres: {id: chapitre} }
let MATIERES = [];       // [{nom, chapitres: [chapitre complet, ...]}]
let PROG = chargerProgression();
let ecouteurClavier = null;

/* ====================================================================== utilitaires DOM */

function el(tag, attrs = {}, ...enfants) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "texte") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, "");
    else n.setAttribute(k, v);
  }
  for (const e of enfants.flat()) {
    if (e === null || e === undefined || e === false) continue;
    n.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
  return n;
}

/** Texte avec du code : `x = 3` dans une phrase, ou un bloc entre deux lignes ```. Le reste est inchangé. */
function riche(s) {
  return String(s).split(/(```[\s\S]*?```|`[^`]+`)/).filter(Boolean).map((m) => {
    if (m.length > 6 && m.startsWith("```")) return el("pre", { class: "code" }, el("code", {}, m.slice(3, -3).replace(/^\n|\s+$/g, "")));
    if (m.length > 2 && m.startsWith("`")) return el("code", {}, m.slice(1, -1));
    return m;
  });
}

/** Affiche une vue : vide la page, rend les formules, place le focus. */
function afficher(titreFil, ...contenu) {
  if (ecouteurClavier) { document.removeEventListener("keydown", ecouteurClavier); ecouteurClavier = null; }
  app.replaceChildren(...contenu.flat().filter(Boolean));
  fil.textContent = titreFil || "";
  formules(app);
  window.scrollTo(0, 0);
  app.focus({ preventScroll: true });
}

function formules(noeud) {
  if (typeof renderMathInElement !== "function") return;
  renderMathInElement(noeud, {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\[", right: "\\]", display: true },
      { left: "$", right: "$", display: false },
      { left: "\\(", right: "\\)", display: false },
    ],
    throwOnError: false,
  });
}

function clavier(fn) {
  ecouteurClavier = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    fn(e);
  };
  document.addEventListener("keydown", ecouteurClavier);
}

function melanger(t) {
  const a = t.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function dateCourte(iso) {
  if (!iso) return "jamais";
  const d = new Date(iso);
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) + " à " +
    d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

const plur = (n, s, p) => `${n} ${n > 1 ? (p || s + "s") : s}`;

/* ====================================================================== progression */

function chargerProgression() {
  try {
    const p = JSON.parse(localStorage.getItem(CLE_PROGRESSION));
    if (p && typeof p === "object") return { questions: {}, flashcards: {}, seances: {}, ...p };
  } catch (e) { /* progression illisible : on repart de zéro */ }
  return { questions: {}, flashcards: {}, seances: {} };
}

function sauver() {
  try { localStorage.setItem(CLE_PROGRESSION, JSON.stringify(PROG)); }
  catch (e) { alert("Impossible d'enregistrer la progression dans ce navigateur (stockage plein ou désactivé)."); }
}

function enregistrerReponse(qid, juste) {
  const p = PROG.questions[qid] || { tentatives: 0 };
  PROG.questions[qid] = { juste, tentatives: p.tentatives + 1, date: new Date().toISOString() };
  sauver();
}

function marquerSeance(matiere) {
  PROG.seances[matiere] = new Date().toISOString();
  sauver();
}

/* ====================================================================== données */

async function chargerDonnees() {
  if (window.QUIZ_DATA) return window.QUIZ_DATA;
  // Sans data/donnees.js : lecture des fichiers JSON (nécessite un serveur web local).
  const index = await (await fetch("../data/index.json")).json();
  const chapitres = {};
  for (const m of index.matieres) {
    for (const c of m.chapitres) chapitres[c.id] = await (await fetch("../data/" + c.fichier)).json();
  }
  return { index, chapitres };
}

function preparer(d) {
  MATIERES = d.index.matieres.map((m) => ({
    nom: m.nom,
    chapitres: m.chapitres.map((c) => d.chapitres[c.id]).filter(Boolean),
  })).filter((m) => m.chapitres.length);
  for (const m of MATIERES) {
    for (const c of m.chapitres) {
      c._matiere = m.nom;
      c._themes = Object.fromEntries(c.themes.map((t) => [t.id, t]));
      for (const q of c.questions) { q._chap = c; q._theme = c._themes[q.theme] || { id: q.theme, titre: "—" }; }
      for (const f of c.flashcards || []) { f._chap = c; f._theme = c._themes[f.theme] || { id: f.theme, titre: "—" }; }
    }
  }
}

const matiere = (nom) => MATIERES.find((m) => m.nom === nom);
const questionsDe = (chapitres) => chapitres.flatMap((c) => c.questions);
const erreursDe = (chapitres) => questionsDe(chapitres).filter((q) => PROG.questions[q.id] && PROG.questions[q.id].juste === false);
const nomChapitre = (c) => `Chap. ${c.numero} — ${c.titre}`;

/** Score sur la dernière tentative des questions déjà vues. */
function score(questions) {
  let vues = 0, justes = 0;
  for (const q of questions) {
    const p = PROG.questions[q.id];
    if (p) { vues++; if (p.juste) justes++; }
  }
  return { vues, justes, total: questions.length, pct: vues ? Math.round((100 * justes) / vues) : null };
}

const couleur = (pct) => (pct === null ? "" : pct < 50 ? "rouge" : pct < 80 ? "orange" : "vert");

function barre(nom, s, detail) {
  const pct = s.pct;
  return el("div", { class: "score" },
    el("div", { class: "nom" }, nom),
    el("div", { class: "jauge", role: "img", "aria-label": pct === null ? "pas encore commencé" : `${pct} % de bonnes réponses` },
      el("span", { class: couleur(pct), style: `width:${pct ?? 0}%` })),
    el("div", { class: "valeur" }, pct === null ? "—" : `${pct} %`,
      el("small", {}, detail ?? `${s.vues}/${s.total} vues`)));
}

/* ====================================================================== accueil */

function vueAccueil() {
  if (!MATIERES.length) {
    return afficher("", el("div", { class: "carte vide" },
      el("h1", {}, "Aucun cours disponible"),
      el("p", {}, "Déposez un PDF dans le dossier sources/, puis lancez le générateur :"),
      el("p", {}, el("code", {}, "python generator/generate.py")),
      el("p", { class: "doux petit" }, "Ensuite, rechargez cette page.")));
  }
  const cartes = MATIERES.map((m) => {
    const s = score(questionsDe(m.chapitres));
    return el("div", { class: "carte cliquable", role: "button", tabindex: "0",
      onclick: () => vueMatiere(m.nom), onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); vueMatiere(m.nom); } } },
      el("div", { class: "ligne" }, el("h3", {}, m.nom), el("span", { class: "espace" }),
        el("span", { class: "doux petit" }, plur(m.chapitres.length, "chapitre"))),
      barre("Score global", s),
      el("p", { class: "doux petit" }, "Dernière séance : " + dateCourte(PROG.seances[m.nom])));
  });
  afficher("", el("h1", {}, "Mes matières"), cartes, blocProgression());
}

function blocProgression() {
  const entree = el("input", { type: "file", accept: "application/json,.json", hidden: true, onchange: importer });
  return el("section", {},
    el("h2", {}, "Ma progression"),
    el("p", { class: "doux petit" }, "Elle est enregistrée dans ce navigateur. Pour réviser sur un autre appareil, exportez-la puis importez-la là-bas."),
    el("div", { class: "pied", style: "justify-content:flex-start" },
      el("button", { class: "discret", onclick: exporter }, "Exporter ma progression"),
      el("button", { class: "discret", onclick: () => entree.click() }, "Importer une progression"),
      el("button", { class: "danger", onclick: reinitialiser }, "Réinitialiser ma progression"),
      entree));
}

function exporter() {
  const blob = new Blob([JSON.stringify({ format: CLE_PROGRESSION, ...PROG }, null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `progression-revisions-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importer(e) {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  f.text().then((t) => {
    let p;
    try { p = JSON.parse(t); } catch { return alert("Ce fichier n'est pas un fichier de progression valide."); }
    if (!p || typeof p.questions !== "object" || typeof p.flashcards !== "object") {
      return alert("Ce fichier n'est pas un fichier de progression valide.");
    }
    if (!confirm("Remplacer la progression actuelle par celle du fichier ?")) return;
    PROG = { questions: p.questions || {}, flashcards: p.flashcards || {}, seances: p.seances || {} };
    sauver();
    vueAccueil();
  });
}

function reinitialiser() {
  if (!confirm("Effacer toute la progression (scores, erreurs, flashcards) ? Cette action est définitive.")) return;
  PROG = { questions: {}, flashcards: {}, seances: {} };
  sauver();
  vueAccueil();
}

/* ====================================================================== matière et tableau de bord */

function vueMatiere(nom, tri = "cours") {
  const m = matiere(nom);
  const nbErreurs = erreursDe(m.chapitres).length;
  const nbCartes = m.chapitres.reduce((n, c) => n + (c.flashcards || []).length, 0);

  const chapitres = m.chapitres.slice();
  const cleTri = (s) => (s.pct === null ? 101 : s.pct);
  if (tri === "faibles") chapitres.sort((a, b) => cleTri(score(a.questions)) - cleTri(score(b.questions)));

  const lignes = chapitres.map((c) => {
    const themes = c.themes.map((t) => ({ t, s: score(c.questions.filter((q) => q.theme === t.id)) }))
      .sort((a, b) => cleTri(a.s) - cleTri(b.s));
    return el("details", { class: "carte" },
      el("summary", {}, el("div", { class: "ligne" }, el("span", { class: "chevron", "aria-hidden": "true" }, "▶"),
        el("h3", {}, nomChapitre(c))), barre("Score du chapitre", score(c.questions))),
      el("div", { class: "sous-scores" },
        el("p", { class: "doux petit" }, "Par thème, du plus faible au plus fort :"),
        themes.map(({ t, s }) => barre(t.titre, s))));
  });

  afficher(nom,
    el("h1", {}, nom),
    el("div", { class: "actions" },
      el("button", { class: "principal", onclick: () => vueParametresQuiz(nom) }, "Quiz"),
      el("button", { onclick: () => vueRevoirErreurs(nom), disabled: nbErreurs === 0 },
        nbErreurs ? `Revoir mes erreurs (${nbErreurs})` : "Aucune erreur à revoir 🎉"),
      el("button", { onclick: () => vueParametresFlashcards(nom), disabled: nbCartes === 0 }, `Flashcards (${nbCartes})`)),
    el("div", { class: "ligne" }, el("h2", { style: "margin-bottom:.5rem" }, "Score par chapitre"), el("span", { class: "espace" }),
      el("label", { class: "doux petit" }, "Ordre : ",
        el("select", { onchange: (e) => vueMatiere(nom, e.target.value) },
          el("option", { value: "cours", selected: tri === "cours" }, "du cours"),
          el("option", { value: "faibles", selected: tri === "faibles" }, "à retravailler d'abord")))),
    el("p", { class: "doux petit" }, "Calculé sur votre dernière réponse à chaque question déjà vue. Ouvrez un chapitre pour voir le détail par thème."),
    lignes,
    el("p", { class: "doux petit" }, "Dernière séance : " + dateCourte(PROG.seances[nom])));
}

/* ====================================================================== sélection chapitres / thèmes */

/** Cases à cocher : chapitres, et thèmes de chaque chapitre. Renvoie {noeud, selection()} */
function selecteurChapitres(m, avecThemes) {
  const blocs = m.chapitres.map((c) => {
    const caseChap = el("input", { type: "checkbox", checked: true });
    const casesThemes = c.themes.map((t) => ({ t, input: el("input", { type: "checkbox", checked: true }) }));
    caseChap.addEventListener("change", () => casesThemes.forEach((x) => (x.input.checked = caseChap.checked)));
    casesThemes.forEach((x) => x.input.addEventListener("change", () => {
      const n = casesThemes.filter((y) => y.input.checked).length;
      caseChap.checked = n > 0;
      caseChap.indeterminate = n > 0 && n < casesThemes.length;
    }));
    const noeud = el("div", {},
      el("label", { class: "case" }, caseChap, el("strong", {}, nomChapitre(c))),
      avecThemes && casesThemes.length > 1 ? el("details", { class: "themes-chapitre" },
        el("summary", { class: "doux petit" }, el("span", { class: "chevron", "aria-hidden": "true" }, "▶ "), "Choisir des thèmes précis"),
        casesThemes.map((x) => el("label", { class: "case" }, x.input, x.t.titre))) : null);
    return { c, caseChap, casesThemes, noeud };
  });
  const tout = (v) => blocs.forEach((b) => { b.caseChap.checked = v; b.caseChap.indeterminate = false; b.casesThemes.forEach((x) => (x.input.checked = v)); });
  return {
    noeud: el("fieldset", {}, el("legend", {}, "Chapitres"),
      m.chapitres.length > 1 ? el("div", { class: "choix-ligne", style: "margin-bottom:.5rem" },
        el("button", { type: "button", class: "discret", onclick: () => tout(true) }, "Tout cocher"),
        el("button", { type: "button", class: "discret", onclick: () => tout(false) }, "Tout décocher")) : null,
      blocs.map((b) => b.noeud)),
    /** filtre(element) : vrai si son chapitre et son thème sont cochés */
    filtre: () => {
      const ok = new Set();
      for (const b of blocs) for (const x of b.casesThemes) if (x.input.checked) ok.add(b.c.id + "/" + x.t.id);
      return (item) => ok.has(item._chap.id + "/" + item.theme);
    },
  };
}

function radios(nom, legende, options, defaut) {
  return el("fieldset", {}, el("legend", {}, legende),
    el("div", { class: "choix-ligne" }, options.map(([v, txt]) =>
      el("label", {}, el("input", { type: "radio", name: nom, value: v, checked: v === defaut }), txt))));
}
const valeurRadio = (nom) => (document.querySelector(`input[name="${nom}"]:checked`) || {}).value;

/* ====================================================================== quiz : paramètres */

function vueParametresQuiz(nom) {
  const m = matiere(nom);
  const sel = selecteurChapitres(m, true);
  const msg = el("p", { class: "doux", role: "alert" });
  const lancer = () => {
    const qs = questionsDe(m.chapitres).filter(sel.filtre());
    if (!qs.length) { msg.textContent = "Cochez au moins un chapitre ou un thème."; return; }
    const ordre = valeurRadio("ordre");
    const nb = valeurRadio("nb");
    let liste = ordre === "cours" ? qs : melanger(qs);
    if (nb !== "toutes") {
      const n = Number(nb);
      // En ordre du cours, on tire n questions au hasard mais on les présente dans l'ordre du cours.
      liste = ordre === "cours" ? melanger(qs).slice(0, n).sort((a, b) => qs.indexOf(a) - qs.indexOf(b)) : liste.slice(0, n);
    }
    lancerQuiz(nom, liste, "quiz");
  };
  afficher(`${nom} › Quiz`,
    el("h1", {}, "Nouveau quiz"),
    sel.noeud,
    radios("nb", "Nombre de questions", [["10", "10"], ["20", "20"], ["toutes", "Toutes"]], "10"),
    radios("ordre", "Ordre", [["melange", "Mélangé"], ["cours", "Ordre du cours"]], "melange"),
    msg,
    el("div", { class: "pied" },
      el("button", { class: "discret", onclick: () => vueMatiere(nom) }, "Annuler"),
      el("button", { class: "principal", onclick: lancer }, "Commencer")));
}

function vueRevoirErreurs(nom) {
  const m = matiere(nom);
  const avecErreurs = m.chapitres.filter((c) => erreursDe([c]).length);
  if (!avecErreurs.length) return vueMatiere(nom);
  if (avecErreurs.length === 1) return lancerQuiz(nom, melanger(erreursDe(avecErreurs)), "erreurs");
  afficher(`${nom} › Revoir mes erreurs`,
    el("h1", {}, "Revoir mes erreurs"),
    el("p", {}, "Les questions que vous avez ratées la dernière fois. Une question réussie sort de la liste."),
    el("div", { class: "actions", style: "grid-template-columns:1fr" },
      el("button", { class: "principal", onclick: () => lancerQuiz(nom, melanger(erreursDe(m.chapitres)), "erreurs") },
        `Toute la matière (${erreursDe(m.chapitres).length})`),
      avecErreurs.map((c) => el("button", { onclick: () => lancerQuiz(nom, melanger(erreursDe([c])), "erreurs") },
        `${nomChapitre(c)} (${erreursDe([c]).length})`))),
    el("div", { class: "pied" }, el("button", { class: "discret", onclick: () => vueMatiere(nom) }, "Retour")));
}

/* ====================================================================== quiz : déroulé */

function lancerQuiz(nom, questions, mode) {
  const seance = { nom, mode, questions, i: 0, resultats: [] };
  vueQuestion(seance);
}

function vueQuestion(S) {
  const q = S.questions[S.i];
  const total = S.questions.length;
  let repondu = false;
  const zone = el("div", {});
  const correction = el("div", { "aria-live": "assertive" });

  const conclure = (juste, bonneReponseTexte, apresAffichage) => {
    if (repondu) return;
    repondu = true;
    const res = { q, juste };
    S.resultats.push(res);
    enregistrerReponse(q.id, juste);
    const suivant = el("button", { class: "principal", onclick: () => suite() },
      S.i + 1 < total ? "Question suivante" : "Voir le résultat");
    const boite = el("div", { class: "correction " + (juste ? "juste" : "faux") },
      el("div", { class: "verdict" }, juste ? "✓ Juste" : "✗ Faux"),
      !juste && bonneReponseTexte ? el("p", {}, el("strong", {}, "Bonne réponse : "), bonneReponseTexte) : null,
      el("p", {}, riche(q.explication)),
      el("div", { class: "ref" }, `Voir cours, ${q.pages.length > 1 ? "p. " + q.pages.join(", ") : "p. " + q.pages[0]}`));
    const pied = el("div", { class: "pied" });
    if (!juste && q.type === "reponse_courte") {
      pied.append(el("button", { class: "discret", onclick: (e) => {
        res.juste = true;
        enregistrerReponse(q.id, true);
        PROG.questions[q.id].tentatives--; // même tentative, corrigée par l'élève
        sauver();
        boite.className = "correction juste";
        boite.querySelector(".verdict").textContent = "✓ Juste (corrigé par vous)";
        e.target.remove();
      } }, "J'avais juste"));
    }
    pied.append(suivant);
    correction.replaceChildren(boite, pied);
    formules(correction);
    if (apresAffichage) apresAffichage();
    suivant.focus({ preventScroll: true });
    suivant.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  const suite = () => {
    S.i++;
    if (S.i < total) vueQuestion(S); else vueFinSeance(S);
  };

  let touches = () => {};

  if (q.type === "qcm") {
    const ordre = melanger([0, 1, 2, 3]);
    const boutons = ordre.map((idx, k) => el("button", { type: "button", onclick: () => choisir(k) },
      el("span", { class: "touche", "aria-hidden": "true" }, String(k + 1)), el("span", {}, riche(q.choix[idx]))));
    const choisir = (k) => {
      if (repondu) return;
      const juste = ordre[k] === q.reponse;
      boutons.forEach((b, j) => { b.disabled = true; if (ordre[j] === q.reponse) b.classList.add("bonne"); });
      if (!juste) boutons[k].classList.add("mauvaise");
      conclure(juste, null);
    };
    zone.append(el("div", { class: "reponses" }, boutons));
    touches = (e) => { const n = Number(e.key); if (n >= 1 && n <= 4) { e.preventDefault(); choisir(n - 1); } };
  } else if (q.type === "vrai_faux") {
    const bV = el("button", { type: "button", onclick: () => choisir(true) }, el("span", { class: "touche", "aria-hidden": "true" }, "V"), "Vrai");
    const bF = el("button", { type: "button", onclick: () => choisir(false) }, el("span", { class: "touche", "aria-hidden": "true" }, "F"), "Faux");
    const choisir = (v) => {
      if (repondu) return;
      const juste = v === q.reponse;
      [bV, bF].forEach((b) => (b.disabled = true));
      (q.reponse ? bV : bF).classList.add("bonne");
      if (!juste) (v ? bV : bF).classList.add("mauvaise");
      conclure(juste, null);
    };
    zone.append(el("div", { class: "reponses vf" }, bV, bF));
    touches = (e) => { const k = e.key.toLowerCase(); if (k === "v") choisir(true); else if (k === "f") choisir(false); };
  } else {
    const numerique = q.type === "numerique";
    const champ = el("input", {
      type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false",
      inputmode: numerique ? "decimal" : "text", "aria-label": "Votre réponse",
      placeholder: numerique ? "Valeur" : "Votre réponse",
    });
    const aide = el("div", { class: "aide-saisie" });
    const valider = () => {
      if (repondu) return;
      const v = champ.value.trim();
      if (!v) { champ.focus(); return; }
      let juste, attendu;
      if (numerique) {
        const x = lireNombre(v);
        if (x === null) { aide.textContent = "Nombre non reconnu. Exemples acceptés : 314,16 — 3,14e2 — 3,14×10^2"; champ.focus(); return; }
        juste = Math.abs(x - q.reponse) <= q.tolerance * Math.abs(q.reponse) || (q.reponse === 0 && Math.abs(x) <= q.tolerance);
        attendu = `${formaterNombre(q.reponse)}${q.unite ? " " + q.unite : ""} (à ${Math.round(q.tolerance * 100)} % près)`;
      } else {
        juste = reponseCourteJuste(v, q.reponses_acceptees);
        attendu = q.reponses_acceptees[0];
      }
      champ.readOnly = true;
      champ.classList.add(juste ? "bonne" : "mauvaise");
      btn.disabled = true;
      aide.textContent = "";
      conclure(juste, attendu);
    };
    const btn = el("button", { type: "button", class: "principal", onclick: valider }, "Valider");
    champ.addEventListener("keydown", (e) => { if (e.key === "Enter" && !repondu) { e.preventDefault(); e.stopPropagation(); valider(); } });
    zone.append(el("div", { class: "saisie" }, champ, numerique && q.unite ? el("span", { class: "unite" }, q.unite) : null, btn),
      ...(numerique ? [el("div", { class: "aide-saisie" }, "Virgule ou point ; puissances de 10 : 3,2e-3 ou 3,2×10^-3")] : []), aide);
    setTimeout(() => champ.focus({ preventScroll: true }), 0);
  }

  const libelles = { qcm: "QCM", vrai_faux: "Vrai ou faux", reponse_courte: "Réponse courte", numerique: "Application numérique" };
  afficher(`${S.nom} › ${S.mode === "erreurs" ? "Revoir mes erreurs" : "Quiz"}`,
    el("div", { class: "entete-question" },
      el("span", {}, `${nomChapitre(q._chap)} · ${q._theme.titre}`),
      el("span", { style: "white-space:nowrap;font-weight:600" }, `${S.i + 1} / ${total}`)),
    el("div", { class: "progression", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(total), "aria-valuenow": String(S.i + 1) },
      el("span", { style: `width:${(100 * (S.i + 1)) / total}%` })),
    el("div", { class: "carte" },
      el("span", { class: "badge" }, libelles[q.type] + " · " + "★".repeat(q.difficulte)),
      el("div", { class: "enonce" }, riche(q.enonce)),
      zone,
      correction),
    el("div", { class: "pied" }, el("button", { class: "discret", onclick: () => {
      if (!S.resultats.length || confirm("Arrêter la séance ? Les réponses déjà données sont enregistrées.")) {
        S.resultats.length ? vueFinSeance(S) : vueMatiere(S.nom);
      }
    } }, "Arrêter")));

  clavier((e) => {
    if (e.target.tagName === "INPUT" && !repondu) return; // saisie en cours
    if (repondu && e.key === "Enter") {
      if (e.target.tagName === "BUTTON" && !e.target.classList.contains("principal")) return;
      e.preventDefault(); suite(); return;
    }
    if (!repondu) touches(e);
  });
}

/* ---------------------------------------------------------------- correction des saisies */

function normaliserTexte(t) {
  let s = t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  s = s.replace(/[’']/g, "' ").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:(?:le|la|les|l'|un|une|des|du|de la|de l'|d')\s*)+/, "");
  return s.replace(/'/g, "").replace(/\s+/g, " ").trim();
}

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

function reponseCourteJuste(saisie, acceptees) {
  const s = normaliserTexte(saisie);
  if (!s) return false;
  return acceptees.some((a) => {
    const r = normaliserTexte(a);
    return s === r || (r.length >= 5 && distance(s, r) <= 1);
  });
}

/** Lit « 314,16 », « 3,14e2 », « 3,14×10^2 », « 3.14 x 10^-2 », « 10^-3 ». Renvoie null si illisible. */
function lireNombre(t) {
  let s = t.replace(/[\s\u00a0\u202f]/g, "").replace(/−/g, "-").replace(/,/g, ".");
  s = s.replace(/[×x*·]10\^?\(?([+-]?\d+)\)?$/i, "e$1");
  s = s.replace(/^10\^\(?([+-]?\d+)\)?$/, "1e$1");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
}

function formaterNombre(x) {
  const a = Math.abs(x);
  if (a !== 0 && (a < 1e-3 || a >= 1e6)) {
    const [m, e] = x.toExponential(3).split("e");
    return `${Number(m).toLocaleString("fr-FR")}×10^${Number(e)}`;
  }
  return x.toLocaleString("fr-FR", { maximumSignificantDigits: 6 });
}

/* ====================================================================== fin de séance */

function vueFinSeance(S) {
  marquerSeance(S.nom);
  const res = S.resultats;
  const justes = res.filter((r) => r.juste).length;
  const s = { pct: res.length ? Math.round((100 * justes) / res.length) : 0 };

  // Score de la séance par chapitre, détaillé par thème.
  const parChap = new Map();
  for (const r of res) {
    const c = r.q._chap;
    if (!parChap.has(c)) parChap.set(c, []);
    parChap.get(c).push(r);
  }
  const scoreDe = (rs) => {
    const j = rs.filter((r) => r.juste).length;
    return { vues: rs.length, total: rs.length, pct: rs.length ? Math.round((100 * j) / rs.length) : null, j };
  };
  const blocsChap = [...parChap.entries()].map(([c, rs]) => {
    const sc = scoreDe(rs);
    const parTheme = new Map();
    rs.forEach((r) => { if (!parTheme.has(r.q._theme)) parTheme.set(r.q._theme, []); parTheme.get(r.q._theme).push(r); });
    return el("div", { class: "carte" },
      barre(el("strong", {}, nomChapitre(c)), sc, `${sc.j}/${sc.vues}`),
      el("div", { class: "sous-scores" }, [...parTheme.entries()].map(([t, rt]) => {
        const st = scoreDe(rt);
        return barre(t.titre, st, `${st.j}/${st.vues}`);
      })));
  });

  const ratees = res.filter((r) => !r.juste);
  const restantes = erreursDe(matiere(S.nom).chapitres).length;

  afficher(`${S.nom} › Résultat`,
    el("h1", {}, S.mode === "erreurs" ? "Fin de la révision des erreurs" : "Fin du quiz"),
    el("div", { class: "carte", style: "text-align:center" },
      el("div", { class: "gros-score" }, `${justes} / ${res.length}`),
      el("p", { class: "doux" }, res.length < S.questions.length ? `Séance arrêtée après ${plur(res.length, "question")}. ` : "",
        s.pct >= 80 ? "Excellent travail !" : s.pct >= 50 ? "C'est en bonne voie, continuez !" : "Pas de panique : revoyez vos erreurs, c'est comme ça qu'on progresse.")),
    el("h2", {}, "Score par chapitre"),
    blocsChap,
    el("div", { class: "pied" },
      el("button", { class: "discret", onclick: () => vueAccueil() }, "Retour à l'accueil"),
      el("button", { class: "principal", disabled: restantes === 0, onclick: () => vueRevoirErreurs(S.nom) },
        restantes ? `Revoir mes erreurs (${restantes})` : "Aucune erreur à revoir 🎉")),
    ratees.length ? el("section", { class: "liste-erreurs" },
      el("h2", {}, `Questions ratées (${ratees.length})`),
      ratees.map(({ q }) => el("div", { class: "carte" },
        el("p", { class: "doux petit" }, `${nomChapitre(q._chap)} · ${q._theme.titre}`),
        el("div", { class: "enonce-court" }, riche(q.enonce)),
        el("p", {}, el("strong", {}, "Réponse : "), texteBonneReponse(q)),
        el("p", {}, riche(q.explication)),
        el("p", { class: "doux petit" }, `Voir cours, p. ${q.pages.join(", ")}`)))) : null);
}

function texteBonneReponse(q) {
  switch (q.type) {
    case "qcm": return riche(q.choix[q.reponse]);
    case "vrai_faux": return q.reponse ? "Vrai" : "Faux";
    case "reponse_courte": return q.reponses_acceptees[0];
    case "numerique": return `${formaterNombre(q.reponse)}${q.unite ? " " + q.unite : ""}`;
    default: return "";
  }
}

/* ====================================================================== flashcards */

function vueParametresFlashcards(nom) {
  const m = matiere(nom);
  const sel = selecteurChapitres(m, true);
  const msg = el("p", { class: "doux", role: "alert" });
  const lancer = () => {
    const cartes = m.chapitres.flatMap((c) => c.flashcards || []).filter(sel.filtre());
    if (!cartes.length) { msg.textContent = "Aucune flashcard pour cette sélection."; return; }
    // Les cartes « à revoir » d'abord, puis les jamais vues, puis les cartes sues ; mélangées dans chaque groupe.
    const rang = (f) => ({ a_revoir: 0, su: 2 }[(PROG.flashcards[f.id] || {}).statut] ?? 1);
    const paquet = [0, 1, 2].flatMap((r) => melanger(cartes.filter((f) => rang(f) === r)));
    vueCarte({ nom, paquet, i: 0, sues: 0, aRevoir: new Set(), vues: 0 });
  };
  const nbARevoir = m.chapitres.flatMap((c) => c.flashcards || []).filter((f) => (PROG.flashcards[f.id] || {}).statut === "a_revoir").length;
  afficher(`${nom} › Flashcards`,
    el("h1", {}, "Flashcards"),
    el("p", { class: "doux" }, nbARevoir ? `${plur(nbARevoir, "carte")} à revoir passeront en premier.` : "Retournez chaque carte, puis dites si vous saviez."),
    sel.noeud, msg,
    el("div", { class: "pied" },
      el("button", { class: "discret", onclick: () => vueMatiere(nom) }, "Annuler"),
      el("button", { class: "principal", onclick: lancer }, "Commencer")));
}

function vueCarte(S) {
  if (S.i >= S.paquet.length) return vueFinCartes(S);
  const f = S.paquet[S.i];
  let retournee = false;
  const carte = el("div", { class: "flashcard", role: "button", tabindex: "0", "aria-label": "Retourner la carte" },
    el("div", { class: "interieur" },
      el("div", { class: "face recto" }, el("div", { class: "contenu" }, riche(f.recto)), el("span", { class: "indication" }, "Cliquez ou appuyez sur Espace pour retourner")),
      el("div", { class: "face verso", "aria-hidden": "true" }, el("div", { class: "contenu" }, riche(f.verso)),
        el("span", { class: "indication" }, `Voir cours, p. ${f.pages.join(", ")}`))));
  const boutons = el("div", { class: "actions", style: "visibility:hidden" },
    el("button", { class: "danger", onclick: () => noter(false) }, "À revoir (2)"),
    el("button", { class: "principal", onclick: () => noter(true) }, "Je savais (1)"));
  const retourner = () => {
    retournee = !retournee;
    carte.classList.toggle("retournee", retournee);
    carte.querySelector(".verso").setAttribute("aria-hidden", String(!retournee));
    carte.querySelector(".recto").setAttribute("aria-hidden", String(retournee));
    if (retournee) boutons.style.visibility = "visible";
  };
  const noter = (su) => {
    PROG.flashcards[f.id] = { statut: su ? "su" : "a_revoir", date: new Date().toISOString() };
    sauver();
    S.vues++;
    if (su) { S.sues++; S.aRevoir.delete(f.id); }
    else { S.aRevoir.add(f.id); S.paquet.push(f); } // la carte revient en fin de paquet
    S.i++;
    vueCarte(S);
  };
  carte.addEventListener("click", retourner);
  const restantes = S.paquet.length - S.i;
  afficher(`${S.nom} › Flashcards`,
    el("div", { class: "entete-question" },
      el("span", {}, `${nomChapitre(f._chap)} · ${f._theme.titre}`),
      el("span", { style: "white-space:nowrap;font-weight:600" }, `${plur(restantes, "carte")} restante${restantes > 1 ? "s" : ""}`)),
    carte, boutons,
    el("div", { class: "pied" }, el("button", { class: "discret", onclick: () => vueFinCartes(S) }, "Terminer")));
  clavier((e) => {
    if (e.key === " " || e.key === "Enter") { if (e.target.tagName === "BUTTON" && retournee) return; e.preventDefault(); retourner(); }
    else if (retournee && (e.key === "1" || e.key.toLowerCase() === "j")) noter(true);
    else if (retournee && (e.key === "2" || e.key.toLowerCase() === "r")) noter(false);
  });
  carte.focus({ preventScroll: true });
}

function vueFinCartes(S) {
  marquerSeance(S.nom);
  afficher(`${S.nom} › Flashcards`,
    el("h1", {}, "Fin des flashcards"),
    el("div", { class: "carte", style: "text-align:center" },
      el("div", { class: "gros-score" }, `${S.sues} / ${S.vues}`),
      el("p", { class: "doux" }, S.vues ? `cartes sues du premier coup ou après révision` : "Aucune carte vue."),
      S.aRevoir.size ? el("p", {}, `${plur(S.aRevoir.size, "carte")} encore à revoir : elle${S.aRevoir.size > 1 ? "s" : ""} passer${S.aRevoir.size > 1 ? "ont" : "a"} en premier la prochaine fois.`) : null),
    el("div", { class: "pied" },
      el("button", { class: "discret", onclick: () => vueAccueil() }, "Retour à l'accueil"),
      el("button", { class: "principal", onclick: () => vueParametresFlashcards(S.nom) }, "Recommencer")));
}

/* ====================================================================== démarrage */

document.getElementById("btn-accueil").addEventListener("click", () => {
  if (app.querySelector(".enonce, .flashcard") && !confirm("Quitter la séance en cours ?")) return;
  vueAccueil();
});

chargerDonnees()
  .then((d) => { DONNEES = d; preparer(d); vueAccueil(); })
  .catch(() => {
    afficher("", el("div", { class: "carte vide" },
      el("h1", {}, "Aucune donnée trouvée"),
      el("p", {}, "Lancez d'abord le générateur depuis le dossier du projet :"),
      el("p", {}, el("code", {}, "python generator/generate.py")),
      el("p", { class: "doux petit" }, "Il crée le dossier data/ que cette page utilise. Rechargez ensuite la page.")));
  });
