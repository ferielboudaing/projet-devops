/* Nova — interface web (JavaScript natif, sans étape de build) */
(function () {
  'use strict';

  /* ---------- Utilitaires ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (x) => (x == null ? '—' : Number(x).toFixed(2).replace('.', ','));
  const dateFr = (d) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

  const ROLES = { admin: 'Administrateur', scolarite: 'Scolarité', responsable: 'Responsable de filière', enseignant: 'Enseignant', etudiant: 'Étudiant' };
  const TYPES = { cc: 'CC', td: 'TD', tp: 'TP', exam: 'Examen', rattrapage: 'Rattrapage' };
  const DECISION = { valide: ['ok', 'Validé'], ajourne: ['ko', 'Ajourné'], incomplet: ['', 'Incomplet'] };
  const STATUT = { ouverte: ['warn', 'Ouverte'], en_cours: ['warn', 'En cours'], acceptee: ['ok', 'Acceptée'], rejetee: ['ko', 'Rejetée'] };
  const NIVEAUX = ['L1', 'L2', 'L3', 'M1', 'M2'];
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  const state = { token: sessionStorage.getItem('nova_token'), user: null, filtres: {} };
  // Les droits viennent du serveur : aucune liste de rôles n'est recopiée ici
  const peut = (d) => state.user.droits.includes(d);
  const chip = (v, seuil = 10) => (v == null ? '<span class="g none">—</span>' : `<span class="g ${v >= seuil ? 'ok' : 'ko'}">${fmt(v)}</span>`);
  const badge = (kind, txt) => `<span class="badge ${kind}">${esc(txt)}</span>`;
  const head = (titre, actions = '') => `<header class="ph"><h1>${esc(titre)}</h1><div class="acts">${actions}</div></header>`;
  const empty = (titre, texte = '') => `<div class="empty"><h2>${esc(titre)}</h2><p>${esc(texte)}</p></div>`;
  const table = (entetes, lignes, vide = 'Aucun élément') => `<div class="tablewrap"><table class="tbl"><thead><tr>${entetes.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${lignes.join('') || `<tr><td colspan="${entetes.length}" class="muted">${esc(vide)}</td></tr>`}</tbody></table></div>`;
  const btn = (act, id, label, cls = '') => `<button class="btn sm ${cls}" data-act="${act}" data-id="${id}">${label}</button>`;
  const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

  async function api(path, opts = {}) {
    const headers = {};
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    let body;
    if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
    if (opts.fichier) { // .xlsx envoyé en binaire, sinon CSV
      headers['Content-Type'] = /\.xlsx$/i.test(opts.fichier.name) ? XLSX : 'text/csv';
      body = opts.fichier;
    }
    const res = await fetch('/api' + path, { method: opts.method || 'GET', headers, body });
    if (res.status === 401 && state.user) { logout(); throw new Error('Session expirée, reconnectez-vous'); }
    if (opts.blob && res.ok) return res.blob();
    const data = res.status === 204 ? null : await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data && data.erreurs) return data; // import refusé : le rapport est affiché
      throw new Error((data && data.error) || 'Erreur ' + res.status);
    }
    return data;
  }

  function toast(msg, kind = 'ok') {
    const t = document.createElement('div');
    t.className = 'toast ' + (kind === 'ko' ? 'ko' : '');
    t.textContent = msg;
    $('#toasts').append(t);
    setTimeout(() => t.remove(), kind === 'ko' ? 6000 : 3000);
  }
  // Exécute une action et affiche l'erreur éventuelle sous forme de notification
  const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, 'ko'); } };

  function saveFile(blob, nom) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nom;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  async function imprimer(path) {
    const fenetre = window.open('', '_blank'); // ouverte avant l'attente pour ne pas être bloquée
    const url = URL.createObjectURL(await api(path, { blob: true }));
    if (fenetre) fenetre.location = url; else toast('Autorisez les fenêtres pop-up pour imprimer', 'ko');
  }
  const telecharger = async (path, nom) => saveFile(await api(path, { blob: true }), nom);

  /* ---------- Thème clair / sombre ---------- */
  function basculerTheme() {
    const racine = document.documentElement;
    const sombre = racine.dataset.theme ? racine.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    racine.dataset.theme = sombre ? 'light' : 'dark';
    localStorage.setItem('nova_theme', racine.dataset.theme);
  }

  /* ---------- Boîtes de dialogue ---------- */
  function fieldHTML(f, v) {
    const id = 'f_' + f.name;
    const req = f.required ? 'required' : '';
    const cls = f.full || f.type === 'textarea' ? ' class="full"' : '';
    if (f.type === 'checkbox') return `<label class="check"${cls}><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
    let input;
    if (f.type === 'select') {
      const opts = f.options.map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(v ?? '') === String(val) ? 'selected' : ''}>${esc(lab)}</option>`; });
      input = `<select id="${id}" name="${f.name}" ${req}>${f.nullable ? '<option value="">— aucun —</option>' : ''}${opts.join('')}</select>`;
    } else if (f.type === 'textarea') {
      input = `<textarea id="${id}" name="${f.name}" ${req}>${esc(v ?? '')}</textarea>`;
    } else {
      input = `<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${esc(v ?? '')}" ${req} ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.pattern ? `pattern="${esc(f.pattern)}" title="${esc(f.aide)}"` : ''} placeholder="${esc(f.placeholder || '')}" ${f.type === 'password' ? 'autocomplete="new-password"' : ''}>`;
    }
    return `<label${cls}>${esc(f.label)}${input}</label>`;
  }

  function openDialog(html, { wide = false } = {}) {
    const dlg = document.createElement('dialog');
    if (wide) dlg.className = 'wide';
    dlg.innerHTML = html;
    document.body.append(dlg);
    dlg.addEventListener('close', () => dlg.remove());
    dlg.showModal();
    return dlg;
  }

  // Formulaire modal : renvoie les valeurs saisies, ou null si annulé
  function formDialog(titre, fields, values = {}, submit = 'Enregistrer', note = '') {
    return new Promise((resolve) => {
      let result = null;
      const dlg = openDialog(`<form method="dialog" class="dlg"><h2>${esc(titre)}</h2>${note ? `<p class="muted">${esc(note)}</p>` : ''}
        <div class="fields">${fields.map((f) => fieldHTML(f, values[f.name])).join('')}</div>
        <div class="dlg-actions"><button type="button" class="btn ghost" data-cancel>Annuler</button><button class="btn primary">${esc(submit)}</button></div></form>`);
      $('[data-cancel]', dlg).onclick = () => dlg.close();
      $('form', dlg).onsubmit = () => {
        result = {};
        for (const f of fields) {
          const el = $('form', dlg).elements[f.name];
          if (f.type === 'checkbox') result[f.name] = el.checked;
          else if (el.value.trim() === '') { if (f.nullable) result[f.name] = null; }
          else result[f.name] = el.value.trim();
        }
      };
      dlg.addEventListener('close', () => resolve(result));
    });
  }

  // Message avec boutons : renvoie true si le bouton principal est choisi
  function infoDialog(titre, html, principal = '', wide = false) {
    return new Promise((resolve) => {
      let ok = false;
      const dlg = openDialog(`<div class="dlg"><h2>${esc(titre)}</h2><div>${html}</div>
        <div class="dlg-actions"><button class="btn ghost" data-close>Fermer</button>${principal ? `<button class="btn primary" data-ok>${esc(principal)}</button>` : ''}</div></div>`, { wide });
      $('[data-close]', dlg).onclick = () => dlg.close();
      const b = $('[data-ok]', dlg);
      if (b) b.onclick = () => { ok = true; dlg.close(); };
      dlg.addEventListener('close', () => resolve(ok));
    });
  }

  const rapportErreurs = (erreurs) => erreurs.length
    ? `<div class="tablewrap" style="max-height:240px;overflow:auto"><table class="tbl"><thead><tr><th>Ligne</th><th>Problème</th></tr></thead><tbody>${erreurs.map((e) => `<tr><td>${e.ligne}</td><td>${esc(e.erreur)}</td></tr>`).join('')}</tbody></table></div>` : '';

  /* ---------- Champs vérifiés (mêmes règles que le serveur, qui reste l'arbitre) ---------- */
  const CHAMP = {
    nom: (name, label) => ({ name, label, required: true, pattern: "[^0-9]{2,80}", aide: 'Au moins 2 lettres, sans chiffres' }),
    email: (required) => ({ name: 'email', label: 'E-mail', type: 'email', required, full: true, pattern: '[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}', aide: 'Exemple : nom@univ.dz' }),
    tel: { name: 'telephone', label: 'Téléphone', type: 'tel', nullable: true, placeholder: '0551234567', pattern: '(0|\\+213)[5-7][0-9]{8}', aide: 'Mobile algérien : 0551234567 ou +213551234567' },
    mdp: (name, label, required = true) => ({ name, label, type: 'password', required, full: true, pattern: '(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{8,}', aide: '8 caractères minimum avec majuscule, minuscule et chiffre' }),
    code: { name: 'code', label: 'Code', required: true, pattern: '[A-Za-z0-9\\-]{2,20}', aide: '2 à 20 lettres, chiffres ou tirets' },
    intitule: { name: 'nom', label: 'Intitulé', required: true },
  };

  /* ---------- Identifiants générés : affichés une seule fois, copiables ---------- */
  async function copier(texte, zone) {
    try {
      await navigator.clipboard.writeText(texte);
    } catch { // page servie en HTTP hors localhost : ancienne méthode
      const t = document.createElement('textarea');
      t.value = texte;
      zone.append(t);
      t.select();
      const ok = document.execCommand('copy');
      t.remove();
      if (!ok) return toast('Copie impossible : sélectionnez le texte à la main', 'ko');
    }
    toast('Copié');
  }
  function montrerIdentifiants(comptes, note = '') {
    const ligne = (c) => `${c.prenom} ${c.nom} ; ${c.email} ; ${c.motDePasse}`;
    const promesse = infoDialog('Identifiants de connexion', `${note}<p class="note">Copiez-les maintenant : les mots de passe ne seront plus affichés.</p>`
      + table(['Nom', 'E-mail', 'Mot de passe', ''], comptes.map((c, i) =>
        `<tr><td>${esc(c.prenom)} ${esc(c.nom)}</td><td>${esc(c.email)}</td><td><code>${esc(c.motDePasse)}</code></td><td><button type="button" class="btn sm" data-copie="${i}">Copier</button></td></tr>`))
      + (comptes.length > 1 ? '<p><button type="button" class="btn" data-copie="tout">Tout copier</button></p>' : ''), '', true);
    const dlg = [...document.querySelectorAll('dialog')].pop();
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('[data-copie]');
      if (!b) return;
      const c = comptes[b.dataset.copie];
      copier(c ? `E-mail : ${c.email}\nMot de passe : ${c.motDePasse}` : comptes.map(ligne).join('\n'), dlg);
    });
    return promesse;
  }

  /* ---------- Connexion et structure de l'application ---------- */
  function renderLogin() {
    $('#app').innerHTML = `<div class="login"><form id="lf" class="card"><div class="brand big"><span class="mark"></span>Nova</div>
      <p class="muted" style="margin:0">Gestion des notes de la licence au master. Connectez-vous pour continuer.</p>
      <label>Adresse e-mail<input type="email" name="email" required autocomplete="username"></label>
      <label>Mot de passe<input type="password" name="password" required autocomplete="current-password"></label>
      <p class="err" id="err" role="alert"></p><button class="btn primary">Se connecter</button><button type="button" class="btn ghost sm" id="theme">Clair / sombre</button></form></div>`;
    $('#theme').onclick = basculerTheme;
    $('#lf').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      try {
        const r = await api('/auth/login', { method: 'POST', json: { email: f.email.value, password: f.password.value } });
        state.token = r.token;
        sessionStorage.setItem('nova_token', r.token);
        state.user = r.user;
        renderShell();
        route();
      } catch (err) { $('#err').textContent = err.message; }
    };
  }

  function logout() {
    state.token = null;
    state.user = null;
    sessionStorage.removeItem('nova_token');
    renderLogin();
  }

  const NAV = [
    ['dashboard', 'Tableau de bord', 'stats.voir'],
    ['mes-notes', 'Mes résultats', 'releve.propre'],
    ['users', 'Utilisateurs', 'users.gerer'],
    ['structure', 'Structure pédagogique', 'structure.voir'],
    ['etudiants', 'Étudiants', 'etudiants.lister'],
    ['notes', 'Notes', 'notes.voir'],
    ['resultats', 'Résultats et relevés', 'resultats.voir'],
    ['reclamations', 'Réclamations', 'reclamations.voir'],
    ['journal', 'Journal', 'journal.voir'],
  ];
  const navItems = () => NAV.filter((n) => peut(n[2]));

  function renderShell() {
    const u = state.user;
    $('#app').innerHTML = `<div class="shell"><aside class="side"><div class="brand"><span class="mark"></span>Nova</div>
      <nav>${navItems().map((n) => `<a href="#${n[0]}" data-nav="${n[0]}">${esc(n[1])}</a>`).join('')}</nav>
      <div class="me"><strong>${esc(u.prenom)} ${esc(u.nom)}</strong><span>${esc(ROLES[u.role])}</span>
      <button class="btn ghost sm" id="theme">Clair / sombre</button><button class="btn ghost sm" id="pwd">Mot de passe</button><button class="btn ghost sm" id="out">Se déconnecter</button></div></aside>
      <main id="main"></main></div>`;
    $('#theme').onclick = basculerTheme;
    $('#out').onclick = logout;
    $('#pwd').onclick = run(async () => {
      const v = await formDialog('Changer le mot de passe', [
        { name: 'ancien', label: 'Mot de passe actuel', type: 'password', required: true, full: true },
        CHAMP.mdp('nouveau', 'Nouveau mot de passe (majuscule, minuscule, chiffre)'),
      ]);
      if (v) { await api('/auth/password', { method: 'POST', json: v }); toast('Mot de passe modifié'); }
    });
  }

  const PAGES = {};
  async function route() {
    if (!state.user) return;
    const allowed = navItems();
    let id = location.hash.slice(1);
    if (!allowed.find((n) => n[0] === id)) id = allowed[0][0];
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === id));
    const main = $('#main');
    main.onclick = null;
    main.innerHTML = '<p class="muted">Chargement…</p>';
    try { await PAGES[id](main); } catch (e) { main.innerHTML = empty('Impossible d’afficher cette page', e.message); }
  }

  /* ---------- Barre de filtres commune à toutes les pages ---------- */
  // defs : { id, label, options(valeurs) -> [[valeur, libellé]], tous?, type? } ; les choix sont mémorisés
  function filtres(zone, defs, onChange) {
    const v = state.filtres;
    zone.innerHTML = defs.map((d) => (d.type === 'search'
      ? `<input type="search" data-f="${d.id}" placeholder="${esc(d.label)}" aria-label="${esc(d.label)}">`
      : `<label>${esc(d.label)} <select data-f="${d.id}"></select></label>`)).join('');
    const remplir = () => {
      for (const d of defs) {
        const el = $(`[data-f="${d.id}"]`, zone);
        if (d.type === 'search') { el.value = v[d.id] || ''; continue; }
        const opts = d.options(v);
        if (!opts.some(([val]) => String(val) === String(v[d.id]))) v[d.id] = d.tous || !opts.length ? '' : String(opts[0][0]);
        el.innerHTML = (d.tous ? `<option value="">${esc(d.tous)}</option>` : '') + opts.map(([val, lab]) => `<option value="${esc(val)}">${esc(lab)}</option>`).join('');
        el.value = v[d.id];
      }
    };
    let attente;
    zone.oninput = (e) => {
      v[e.target.dataset.f] = e.target.value;
      remplir();
      clearTimeout(attente);
      attente = setTimeout(run(onChange), e.target.type === 'search' ? 250 : 0);
    };
    remplir();
    return () => Object.fromEntries(defs.map((d) => [d.id, v[d.id] || '']));
  }
  const paires = (liste) => liste.map((x) => [x, x]);
  const F = {
    filiere: (filieres, tous = 'Toutes') => ({ id: 'filiere_id', label: 'Filière', tous, options: () => filieres.map((f) => [f.id, f.code]) }),
    niveau: { id: 'niveau', label: 'Niveau', tous: 'Tous', options: () => paires(NIVEAUX) },
    groupe: (groupes) => ({ id: 'groupe', label: 'Groupe', tous: 'Tous', options: () => paires(groupes) }),
    semestre: (sems) => ({
      id: 'semestre_id', label: 'Semestre',
      options: (v) => sems.filter((s) => (!v.filiere_id || String(s.filiere_id) === v.filiere_id) && (!v.niveau || s.niveau === v.niveau))
        .map((s) => [s.id, `${s.filiere_code} · ${s.niveau} · S${s.numero} · ${s.annee}`]),
    }),
    module: (mods, tous) => ({
      id: 'module_id', label: 'Module', tous,
      options: (v) => mods.filter((m) => (!v.filiere_id || String(m.filiere_id) === v.filiere_id) && (!v.niveau || m.niveau === v.niveau))
        .map((m) => [m.id, `${m.code} — ${m.nom} (${m.niveau} S${m.numero}, ${m.annee})`]),
    }),
  };

  /* ---------- Tri des étudiants (même choix partout) ---------- */
  const TRIS = { az: 'Nom A → Z', za: 'Nom Z → A', haut: 'Moyenne : haute → basse', bas: 'Moyenne : basse → haute' };
  const F_TRI = { id: 'tri', label: 'Trier', options: () => Object.entries(TRIS) };
  function trier(liste, tri, etudiant = (x) => x) {
    const nom = (a, b) => `${etudiant(a).nom} ${etudiant(a).prenom}`.localeCompare(`${etudiant(b).nom} ${etudiant(b).prenom}`, 'fr');
    const note = (sens) => (a, b) => { // les moyennes absentes restent à la fin
      if (a.moyenne == null || b.moyenne == null) return (a.moyenne == null) - (b.moyenne == null) || nom(a, b);
      return sens * (a.moyenne - b.moyenne) || nom(a, b);
    };
    return liste.sort({ az: nom, za: (a, b) => nom(b, a), haut: note(-1), bas: note(1) }[tri] || nom);
  }

  /** Le relevé s'affiche d'abord dans l'application ; on peut ensuite l'imprimer ou le télécharger. */
  async function voirReleve(id) {
    const rel = await api('/releve/' + id);
    const dlg = openDialog(`<div class="dlg"><h2>${esc(rel.etudiant.prenom)} ${esc(rel.etudiant.nom)}</h2>
      <p class="muted">Matricule ${esc(rel.etudiant.matricule)} · ${esc(rel.etudiant.filiere_nom)} · ${esc(rel.etudiant.niveau)} · ${esc(rel.etudiant.groupe || '—')}</p>${releveHTML(rel)}
      <div class="dlg-actions"><button class="btn ghost" data-close>Fermer</button>${rel.semestres.length ? '<button class="btn" data-imprimer>Imprimer</button><button class="btn primary" data-telecharger>Télécharger (PDF)</button>' : ''}</div></div>`, { wide: true });
    $('[data-close]', dlg).onclick = () => dlg.close();
    if (!rel.semestres.length) return;
    $('[data-imprimer]', dlg).onclick = run(() => imprimer(`/releve/${id}/pdf`));
    $('[data-telecharger]', dlg).onclick = run(() => telecharger(`/releve/${id}/pdf`, `releve-${rel.etudiant.matricule}.pdf`));
  }

  /* ---------- Rendu partagé : relevé de notes ---------- */
  function releveHTML(rel, { reclamer = false } = {}) {
    if (!rel.semestres.length) return empty('Aucun résultat publié pour le moment', 'Vos notes apparaîtront ici dès que le responsable aura publié les résultats du semestre.');
    return rel.semestres.map((s) => {
      const seuil = s.semestre.seuil;
      const [k, lab] = DECISION[s.decision];
      const lignes = s.ues.map((u) => `<tr class="ue"><td>${esc(u.code)} — ${esc(u.nom)}</td><td></td><td class="num">${u.coefficient}</td><td class="num">${u.credits}</td>
        <td class="num">${chip(u.moyenne, seuil)}</td><td></td><td>${u.acquise === 'compensation' ? badge('warn', 'Compensée') : u.acquise === 'directe' ? badge('ok', 'Acquise') : u.acquise === 'non' ? badge('ko', 'Non acquise') : ''}</td></tr>`
        + u.modules.map((m) => `<tr><td class="ind">${esc(m.code)} — ${esc(m.nom)}</td>
          <td class="muted">${[...Object.entries(m.notes || {}).map(([t, v]) => `${TYPES[t]} ${fmt(v)}`), ...(m.cc == null ? [] : [`CC ${fmt(m.cc)}`])].join(' · ') || '—'}</td>
          <td class="num">${m.coefficient}</td><td class="num">${m.credits}</td><td class="num">${chip(m.moyenne, seuil)}</td><td class="num">${m.session || '—'}</td>
          <td>${reclamer && s.semestre.publie ? `<button class="btn sm ghost" data-reclam="${m.id}" data-nom="${esc(m.code)}">Réclamer</button>` : ''}</td></tr>`).join('')).join('');
      return `<section class="sheet"><h3>Semestre ${s.semestre.numero} — ${esc(s.semestre.niveau)} — ${esc(s.semestre.annee)}</h3>
        <div class="tablewrap"><table class="tbl"><thead><tr><th>Unité / module</th><th>Notes</th><th class="num">Coef.</th><th class="num">Crédits</th><th class="num">Moyenne</th><th class="num">Session</th><th></th></tr></thead><tbody>${lignes}</tbody></table></div>
        <p class="muted">Session de la note d’examen : N = normale, R = rattrapage.</p>
        <p class="sum">Moyenne du semestre ${chip(s.moyenne, seuil)} · Crédits <b>${s.creditsAcquis} / ${s.creditsTotal}</b> · ${badge(k, lab)}</p></section>`;
    }).join('') + rel.annees.map((a) =>
      `<p class="sum">Année ${esc(a.annee)} (${esc(a.niveau)}) : ${a.moyenne == null ? 'moyenne annuelle en attente des deux semestres' : `moyenne annuelle ${chip(a.moyenne)} · ${badge(a.decision === 'admis' ? 'ok' : 'ko', a.decision === 'admis' ? (a.parCompensation ? 'Admis(e) par compensation' : 'Admis(e)') : 'Ajourné(e)')}`}</p>`).join('');
  }

  /* ---------- Statistiques ---------- */
  function statsHTML(r) {
    const s = r.stats;
    const seuil = r.semestre.seuil;
    let html = '';
    if (s) {
      const max = Math.max(...s.distribution, 1);
      html = `<div class="strip"><div><b>${s.effectif}</b><span>étudiants avec moyenne</span></div><div><b>${fmt(s.moyenne)}</b><span>moyenne générale</span></div>
        <div><b>${fmt(s.mediane)}</b><span>médiane</span></div><div><b>${s.tauxReussite == null ? '—' : fmt(s.tauxReussite) + ' %'}</b><span>taux de réussite</span></div>
        <div><b>${s.valides} / ${s.ajournes} / ${s.incomplets}</b><span>validés / ajournés / incomplets</span></div></div>
        <div class="card"><h2>Distribution des moyennes</h2><div class="hist">${s.distribution.map((n, i) =>
          `<div class="hb"><em>${n || ''}</em><i class="${i * 2 >= seuil ? 'ok' : ''}" style="height:${(n / max) * 100}%"></i><span>${i * 2}–${i * 2 + 2}</span></div>`).join('')}</div></div>`;
    }
    return html + '<h2>Statistiques par module</h2>' + table(['Module', 'Effectif', 'Moyenne', 'Min', 'Max', 'Réussite'], r.statsModules.map((m) =>
      `<tr><td>${esc(m.code)} — ${esc(m.nom)}</td><td>${m.effectif}</td><td>${chip(m.moyenne, seuil)}</td><td>${fmt(m.min)}</td><td>${fmt(m.max)}</td>
       <td>${m.tauxReussite == null ? '—' : `<span class="rate ${m.tauxReussite < 50 ? 'low' : ''}" style="width:${m.tauxReussite * 0.6}px"></span>${fmt(m.tauxReussite)} %`}</td></tr>`), 'Aucun module');
  }

  PAGES.dashboard = async (el) => {
    const [d, filieres, sems, groupes] = await Promise.all([api('/stats/dashboard'), api('/filieres'), api('/semestres'), api('/groupes')]);
    const tuile = (n, label) => `<div><b>${n}</b><span>${label}</span></div>`;
    el.innerHTML = head('Tableau de bord') + `<div class="strip">${tuile(d.etudiants, 'étudiants')}${tuile(d.modules, 'modules')}${tuile(d.valides, 'modules validés')}${tuile(d.notes, 'notes saisies')}${tuile(d.reclamations, 'réclamations à traiter')}</div>`
      + (d.comptes ? `<h2>Supervision des comptes</h2><div class="strip">${d.comptes.map((c) => tuile(c.n, `${ROLES[c.role]}${Number(c.inactifs) ? ` (${c.inactifs} désactivé)` : ''}`)).join('')}</div>` : '')
      + '<div class="bar" id="f"></div><div id="stats"></div>';
    let lire;
    const show = async () => {
      const v = lire();
      $('#stats').innerHTML = v.semestre_id ? statsHTML(await api(`/stats/semestre/${v.semestre_id}?${qs({ groupe: v.groupe })}`)) : empty('Aucun semestre');
    };
    lire = filtres($('#f'), [F.filiere(filieres), F.niveau, F.semestre(sems), F.groupe(groupes)], show);
    await show();
  };

  /* ---------- Utilisateurs (administrateur) ---------- */
  PAGES.users = async (el) => {
    el.innerHTML = head('Utilisateurs', '<button class="btn primary" id="add">Créer un compte</button>') + '<div class="bar" id="f"></div><div id="list"></div>';
    let rows = [];
    let lire;
    const load = async () => {
      rows = await api('/users?' + qs(lire()));
      $('#list').innerHTML = table(['Nom', 'E-mail', 'Téléphone', 'Rôle', 'État', ''], rows.map((u) =>
        `<tr><td>${esc(u.prenom)} ${esc(u.nom)}</td><td>${esc(u.email)}</td><td>${esc(u.telephone || '—')}</td><td>${esc(ROLES[u.role])}</td>
         <td>${u.actif ? badge('ok', 'Actif') : badge('ko', 'Désactivé')}</td><td class="rowacts">${btn('mdp', u.id, 'Nouveau mot de passe')}${u.role === 'etudiant' ? '' : btn('edit', u.id, 'Modifier') + btn('del', u.id, 'Supprimer', 'danger')}</td></tr>`));
    };
    lire = filtres($('#f'), [{ id: 'q', label: 'Nom ou e-mail', type: 'search' }, { id: 'role', label: 'Rôle', tous: 'Tous', options: () => Object.entries(ROLES) }], load);
    const editer = async (u) => {
      const v = await formDialog(u ? 'Modifier le compte' : 'Créer un compte', [
        { name: 'role', label: 'Rôle', type: 'select', options: Object.entries(ROLES).filter(([k]) => k !== 'etudiant'), required: true, full: true },
        CHAMP.nom('prenom', 'Prénom'), CHAMP.nom('nom', 'Nom'),
        CHAMP.email(true), CHAMP.tel,
        ...(u ? [{ name: 'actif', label: 'Compte actif', type: 'checkbox' }] : []),
      ], u || { role: 'enseignant' });
      if (!v) return;
      const r = await api(u ? '/users/' + u.id : '/users', { method: u ? 'PUT' : 'POST', json: v });
      toast('Compte enregistré');
      await load();
      if (r.motDePasse) await montrerIdentifiants([r]);
    };
    $('#add').onclick = run(() => editer());
    $('#list').onclick = run(async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const compte = rows.find((u) => u.id === Number(b.dataset.id));
      if (b.dataset.act === 'edit') await editer(compte);
      else if (b.dataset.act === 'mdp') {
        if (confirm(`Générer un nouveau mot de passe pour ${compte.prenom} ${compte.nom} ? L’ancien ne fonctionnera plus.`)) {
          await montrerIdentifiants([await api(`/users/${compte.id}/mot-de-passe`, { method: 'POST', json: {} })]);
        }
      } else if (confirm('Supprimer définitivement ce compte ?')) { await api('/users/' + b.dataset.id, { method: 'DELETE' }); toast('Compte supprimé'); await load(); }
    });
    await load();
  };

  /* ---------- Structure pédagogique ---------- */
  const REGLES = [
    { name: 'seuil', label: 'Seuil de validation', type: 'number', step: '0.25', min: 0, max: 20 },
    { name: 'rattrapage_mode', label: 'Rattrapage', type: 'select', options: [['remplace', 'Remplace la note d’examen'], ['max', 'Meilleure des deux notes']] },
    { name: 'compensation', label: 'Compensation entre UE et entre semestres', type: 'checkbox' },
  ];
  const nombre = (name, label, extra = {}) => ({ name, label, type: 'number', step: 'any', min: 0, ...extra });
  const F_MOD = [CHAMP.code, CHAMP.intitule, nombre('coefficient', 'Coefficient', { required: true }), nombre('credits', 'Crédits', { required: true, step: 1, max: 30 }),
    { name: 'compo', label: 'Contrôle continu (CC)', type: 'select', required: true, full: true, options: [['td_tp', '(TD + TP) / 2'], ['td', 'TD seul'], ['tp', 'TP seul']] },
    nombre('poids_cc', 'Poids CC (%)', { max: 100, required: true }), nombre('poids_exam', 'Poids examen (%)', { max: 100, required: true })];
  // Le formulaire parle en « CC » ; la base garde la part du TD et du TP
  const versFormulaire = (m) => ({ ...m, poids_cc: Number(m.poids_td) + Number(m.poids_tp) + Number(m.poids_cc), compo: m.poids_td > 0 && m.poids_tp > 0 ? 'td_tp' : m.poids_tp > 0 ? 'tp' : 'td' });
  const versServeur = ({ compo, poids_cc, ...v }) => ({ ...v, poids_cc: 0,
    poids_td: compo === 'td' ? poids_cc : compo === 'td_tp' ? poids_cc / 2 : 0,
    poids_tp: compo === 'tp' ? poids_cc : compo === 'td_tp' ? poids_cc / 2 : 0 });
  const motifField = [{ name: 'motif', label: 'Motif (conservé dans le journal)', type: 'textarea', required: true }];
  const poidsCC = (m) => Number(m.poids_td) + Number(m.poids_tp);
  const formuleCC = (m) => (m.poids_td > 0 && m.poids_tp > 0 ? '(TD + TP) / 2' : m.poids_tp > 0 ? 'TP' : 'TD');
  const poidsTexte = (m) => [poidsCC(m) ? `CC ${poidsCC(m)} = ${formuleCC(m)}` : '', `Examen ${Number(m.poids_exam)}`].filter(Boolean).join(' · ');
  // CC affiché pendant la saisie (le serveur refait le même calcul)
  const calculCC = (valeurs) => (!valeurs.length || valeurs.some((v) => String(v).trim() === '') ? null
    : valeurs.reduce((s, v) => s + Number(String(v).replace(',', '.')), 0) / valeurs.length);
  const etatModule = (m) => (m.valide ? badge('ok', 'Validées') : m.verrouille ? badge('warn', 'Verrouillées') : badge('', 'En saisie'));

  PAGES.structure = async (el) => {
    const gererF = peut('filieres.gerer');
    const affecter = peut('affectations.gerer');
    const filieres = await api('/filieres');
    const comptes = affecter ? await api('/affectables') : [];
    const choix = (role) => comptes.filter((u) => u.role === role).map((u) => [u.id, `${u.prenom} ${u.nom}`]);
    el.innerHTML = head('Structure pédagogique', gererF ? '<button class="btn" data-act="fil-add">+ Filière</button>' : '') + '<div class="bar" id="f"></div><div id="s"></div>';
    let sems = [];
    let lire;
    const trouver = (liste, id) => liste.find((x) => x.id === Number(id));
    const ues = () => sems.flatMap((s) => s.ues);
    const mods = () => ues().flatMap((u) => u.modules);

    const draw = async () => {
      const { filiere_id: fid, niveau } = lire();
      if (!fid) { $('#s').innerHTML = empty('Aucune filière', gererF ? 'Ajoutez une filière pour commencer.' : 'Aucune filière ne vous est attribuée.'); return; }
      const fil = trouver(filieres, fid);
      sems = await api('/structure?filiere_id=' + fid);
      const entete = `<div class="card"><h2>${esc(fil.code)} — ${esc(fil.nom)}</h2>${[...new Set(sems.map((s) => s.niveau))].sort().map((n) => `<p class="params">${n} — responsable : <b>${esc(fil.responsables.find((r) => r.niveau === n)?.nom || 'non attribué')}</b> ${affecter ? btn('niv-resp', n, 'Attribuer') : ''}</p>`).join('')}
        <div class="acts">${gererF ? btn('niv-add', fil.id, '+ Niveau (2 semestres)', 'primary') + btn('fil-edit', fil.id, 'Modifier') + btn('fil-del', fil.id, 'Supprimer', 'danger') : ''}</div></div>`;
      $('#s').innerHTML = entete + sems.filter((s) => !niveau || s.niveau === niveau).map((s) => {
        const modif = peut('modules.gerer') && !s.publie;
        const total = s.ues.flatMap((u) => u.modules).reduce((t, m) => t + m.credits, 0);
        return `<section class="card sem"><h2>${esc(s.niveau)} — Semestre ${s.numero} — ${esc(s.annee)} ${s.publie ? badge('ok', 'Résultats publiés') : badge('', 'Non publié')}</h2>
          <p class="params">Seuil ${fmt(s.seuil)} · compensation ${s.compensation ? 'activée' : 'désactivée'} · rattrapage : ${s.rattrapage_mode === 'max' ? 'meilleure note' : 'remplace l’examen'} · ${total}/30 crédits ${total === 30 ? '' : badge('warn', 'À compléter')}</p>
          <div class="acts">${gererF && !s.publie ? btn('sem-edit', s.id, 'Règles') + btn('sem-del', s.id, 'Supprimer', 'danger') : ''}${modif ? btn('ue-add', s.id, '+ UE', 'primary') : ''}
          ${peut('notes.verrouiller') ? btn('sem-lock', s.id, 'Verrouiller la saisie') + btn('sem-unlock', s.id, 'Déverrouiller') : ''}
          ${peut('resultats.publier') ? (s.publie ? btn('sem-unpub', s.id, 'Dépublier') : btn('sem-pub', s.id, 'Publier les résultats', 'primary')) : ''}</div>
          ${s.ues.map((u) => `<div class="uehead"><h3>${esc(u.code)} — ${esc(u.nom)} <span class="muted">· coef. ${u.modules.reduce((t, m) => t + m.coefficient, 0)} · ${u.modules.reduce((t, m) => t + m.credits, 0)} crédits</span></h3>
            <div class="acts">${modif ? btn('ue-edit', u.id, 'Modifier') + btn('ue-del', u.id, 'Supprimer', 'danger') + btn('mod-add', u.id, '+ Module') : ''}</div></div>`
            + table(['Module', 'Coef.', 'Crédits', 'Pondération (%)', 'Enseignant', 'Notes', ''], u.modules.map((m) =>
              `<tr><td>${esc(m.code)} — ${esc(m.nom)}</td><td>${m.coefficient}</td><td>${m.credits}</td><td>${poidsTexte(m)}</td><td>${esc(m.enseignant_nom || '—')}</td><td>${etatModule(m)}</td>
               <td class="rowacts">${affecter ? btn('mod-ens', m.id, 'Enseignant') : ''}${peut('notes.verrouiller') ? (m.verrouille ? btn('mod-unlock', m.id, 'Déverrouiller') : btn('mod-lock', m.id, 'Verrouiller')) : ''}${peut('notes.valider') && !m.valide ? btn('mod-val', m.id, 'Valider', 'primary') : ''}${modif && !m.verrouille && !m.valide ? btn('mod-edit', m.id, 'Modifier') + btn('mod-del', m.id, 'Supprimer', 'danger') : ''}</td></tr>`), 'Aucun module dans cette UE')).join('') || '<p class="muted">Aucune unité d’enseignement.</p>'}</section>`;
      }).join('');
    };
    lire = filtres($('#f'), [F.filiere(filieres, null), F.niveau], draw);

    const apres = async (msg) => { toast(msg); await draw(); };
    const envoyer = async (path, json, msg, method = 'POST') => { await api(path, { method, json }); await apres(msg); };
    const supprimer = async (path, quoi) => { if (confirm(`Supprimer ${quoi} ? Cette action est définitive.`)) { await api(path, { method: 'DELETE' }); await apres('Supprimé'); } };
    const saisir = async (path, method, titre, champs, base, extra) => {
      const v = await formDialog(titre, champs, base || {});
      if (v) await envoyer(path, { ...v, ...extra }, 'Enregistré', method);
    };
    const avecMotif = async (path, json, titre, msg) => { const v = await formDialog(titre, motifField, {}, 'Confirmer'); if (v) await envoyer(path, { ...json, ...v }, msg); };
    const attribuer = async (path, champ, role, actuel) => {
      const v = await formDialog('Attribution', [{ name: champ, label: ROLES[role], type: 'select', options: choix(role), nullable: true, full: true }], { [champ]: actuel });
      if (v) await envoyer(path, v, 'Attribution enregistrée', 'PUT');
    };
    // Les listes de filières changent : on recharge la page entière
    const filiere = async (path, method, base) => {
      const v = await formDialog('Filière', [CHAMP.code, CHAMP.intitule], base);
      if (!v) return;
      const r = await api(path, { method, json: v });
      state.filtres.filiere_id = String(r.id);
      await PAGES.structure(el);
    };

    el.onclick = run(async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const id = b.dataset.id;
      const A = {
        'fil-add': () => filiere('/filieres', 'POST', {}),
        'fil-edit': () => filiere('/filieres/' + id, 'PUT', trouver(filieres, id)),
        'fil-del': async () => { if (confirm('Supprimer cette filière, ses semestres et ses étudiants ?')) { await api('/filieres/' + id, { method: 'DELETE' }); await PAGES.structure(el); } },
        'niv-resp': async () => {
          const fil = trouver(filieres, lire().filiere_id);
          await attribuer(`/filieres/${fil.id}/niveaux/${id}/responsable`, 'responsable_id', 'responsable', fil.responsables.find((r) => r.niveau === id)?.user_id);
          await PAGES.structure(el);
        },
        'niv-add': () => saisir(`/filieres/${id}/niveaux`, 'POST', 'Ouvrir un niveau (ses deux semestres)', [
          { name: 'niveau', label: 'Niveau', type: 'select', options: NIVEAUX, required: true },
          { name: 'annee', label: 'Année universitaire', required: true, placeholder: '2026-2027', pattern: '[0-9]{4}-[0-9]{4}', aide: 'Format 2026-2027' }, ...REGLES], { seuil: 10, compensation: true }),
        'sem-edit': () => saisir('/semestres/' + id, 'PUT', 'Règles de calcul du semestre', REGLES, trouver(sems, id)),
        'sem-del': () => supprimer('/semestres/' + id, 'ce semestre et tout son contenu'),
        'sem-lock': () => envoyer(`/semestres/${id}/verrou`, { verrouille: true }, 'Saisie verrouillée'),
        'sem-unlock': () => avecMotif(`/semestres/${id}/verrou`, { verrouille: false }, 'Déverrouiller la saisie du semestre', 'Saisie déverrouillée'),
        'sem-pub': async () => {
          if (confirm('Publier les résultats ? Les étudiants les verront ; les notes manquantes s’afficheront « — ».')) await envoyer(`/semestres/${id}/publication`, { publie: true }, 'Résultats publiés');
        },
        'sem-unpub': () => avecMotif(`/semestres/${id}/publication`, { publie: false }, 'Dépublier les résultats', 'Résultats dépubliés'),
        'ue-add': () => saisir('/ues', 'POST', 'Nouvelle UE', [CHAMP.code, CHAMP.intitule], {}, { semestre_id: Number(id) }),
        'ue-edit': () => saisir('/ues/' + id, 'PUT', 'Modifier l’UE', [CHAMP.code, CHAMP.intitule], trouver(ues(), id)),
        'ue-del': () => supprimer('/ues/' + id, 'cette UE et ses modules'),
        'mod-add': async () => {
          const v = await formDialog('Nouveau module', F_MOD, { compo: 'td_tp', poids_cc: 40, poids_exam: 60 });
          if (v) await envoyer('/modules', { ...versServeur(v), ue_id: Number(id) }, 'Enregistré');
        },
        'mod-edit': async () => {
          const v = await formDialog('Modifier le module', F_MOD, versFormulaire(trouver(mods(), id)));
          if (v) await envoyer('/modules/' + id, versServeur(v), 'Enregistré', 'PUT');
        },
        'mod-del': () => supprimer('/modules/' + id, 'ce module et ses notes'),
        'mod-ens': () => attribuer(`/modules/${id}/enseignant`, 'enseignant_id', 'enseignant', trouver(mods(), id).enseignant_id),
        'mod-lock': () => envoyer(`/modules/${id}/verrou`, { verrouille: true }, 'Saisie verrouillée'),
        'mod-unlock': () => avecMotif(`/modules/${id}/verrou`, { verrouille: false }, 'Déverrouiller la saisie du module', 'Saisie déverrouillée'),
        'mod-val': () => envoyer(`/modules/${id}/validation`, {}, 'Notes validées'),
      };
      await A[b.dataset.act]();
    });
    await draw();
  };

  /* ---------- Étudiants ---------- */
  PAGES.etudiants = async (el) => {
    const gerer = peut('etudiants.gerer');
    const [filieres, groupes] = await Promise.all([api('/filieres'), api('/groupes')]);
    // Enseignant : moyennes d'un de ses modules ; responsable : moyennes d'un semestre
    const reference = peut('notes.saisir') ? F.module(await api('/modules')) : peut('notes.valider') ? F.semestre(await api('/semestres')) : null;
    el.innerHTML = head('Étudiants', '<button class="btn" id="pdf">Télécharger la liste (PDF)</button>' + (gerer ? '<button class="btn" id="tous">Imprimer tous les relevés</button>' : '') + (gerer ? '<button class="btn" id="imp">Importer Excel / CSV</button><input type="file" id="file" accept=".xlsx,.csv" hidden><button class="btn primary" id="add">Ajouter un étudiant</button>' : ''))
      + '<div class="bar" id="f"></div><div id="list"></div>';
    let rows = [];
    let lire;
    const load = async () => {
      const v = lire();
      rows = await api('/etudiants?' + qs({ q: v.q, filiere_id: v.filiere_id, niveau: v.niveau, groupe: v.groupe }));
      if (reference) {
        const cle = v[reference.id];
        let notes = [];
        if (cle && reference.id === 'module_id') notes = (await api('/notes?' + qs({ module_id: cle }))).etudiants.map((e) => [e.id, e.moyenne]);
        if (cle && reference.id === 'semestre_id') notes = (await api('/resultats/semestre/' + cle)).lignes.map((l) => [l.etudiant.id, l.moyenne]);
        const moyennes = new Map(notes);
        rows = rows.filter((e) => moyennes.has(e.id)).map((e) => ({ ...e, moyenne: moyennes.get(e.id) }));
        trier(rows, v.tri);
      }
      $('#list').innerHTML = table(['Matricule', 'Nom', 'Prénom', 'Filière', 'Niveau', 'Groupe', ...(gerer ? ['Contact'] : []), ...(reference ? ['Moyenne'] : []), ''], rows.map((e) =>
        `<tr><td>${esc(e.matricule)}</td><td>${esc(e.nom)}</td><td>${esc(e.prenom)}</td><td>${esc(e.filiere_code)}</td><td>${esc(e.niveau)}</td><td>${esc(e.groupe || '—')}</td>
         ${gerer ? `<td class="muted">${esc([e.email, e.telephone].filter(Boolean).join(' · ') || '—')}</td>` : ''}
         ${reference ? `<td>${chip(e.moyenne)}</td>` : ''}<td class="rowacts">${peut('resultats.voir') ? btn('releve', e.id, 'Relevé') : ''}${gerer ? btn('edit', e.id, 'Modifier') + btn('del', e.id, 'Supprimer', 'danger') : ''}</td></tr>`), 'Aucun étudiant trouvé');
    };
    lire = filtres($('#f'), [{ id: 'q', label: 'Nom ou matricule', type: 'search' }, F.filiere(filieres), F.niveau, F.groupe(groupes), ...(reference ? [reference, F_TRI] : [])], load);
    $('#pdf').onclick = run(() => telecharger('/etudiants.pdf?' + qs(lire()), 'liste-etudiants.pdf'));
    const editer = async (etu) => {
      const v = await formDialog(etu ? 'Modifier l’étudiant' : 'Nouvel étudiant', [
        { name: 'matricule', label: 'Matricule', required: true, pattern: '[A-Za-z0-9]{4,20}', aide: '4 à 20 lettres ou chiffres' },
        { name: 'groupe', label: 'Groupe', nullable: true, placeholder: 'G1', pattern: '[Gg][0-9]{1,2}', aide: 'G1, G2…' },
        CHAMP.nom('nom', 'Nom'), CHAMP.nom('prenom', 'Prénom'), { ...CHAMP.email(true), label: 'E-mail (sert à se connecter)' }, CHAMP.tel,
        { name: 'filiere_id', label: 'Filière', type: 'select', options: filieres.map((f) => [f.id, `${f.code} — ${f.nom}`]), required: true },
        { name: 'niveau', label: 'Niveau', type: 'select', options: NIVEAUX, required: true },
      ], etu || {});
      if (!v) return;
      const r = await api(etu ? '/etudiants/' + etu.id : '/etudiants', { method: etu ? 'PUT' : 'POST', json: v });
      toast('Étudiant enregistré');
      await load();
      if (r.motDePasse) await montrerIdentifiants([{ ...etu, ...v, motDePasse: r.motDePasse }]);
    };
    $('#list').onclick = run(async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const etu = rows.find((x) => x.id === Number(b.dataset.id));
      if (b.dataset.act === 'releve') await voirReleve(etu.id);
      if (b.dataset.act === 'edit') await editer(etu);
      if (b.dataset.act === 'del' && confirm('Supprimer cet étudiant, son compte et toutes ses notes ?')) { await api('/etudiants/' + etu.id, { method: 'DELETE' }); toast('Étudiant supprimé'); await load(); }
    });
    if (gerer) {
      $('#add').onclick = run(() => editer());
      $('#tous').onclick = run(() => { const v = lire(); return imprimer('/releves/pdf?' + qs({ filiere_id: v.filiere_id, niveau: v.niveau, groupe: v.groupe })); });
      $('#imp').onclick = () => $('#file').click();
      $('#file').onchange = run(async (e) => {
        const fichier = e.target.files[0];
        if (!fichier) return;
        const r = await api('/etudiants/import', { method: 'POST', fichier });
        e.target.value = '';
        const bilan = `<p><b>${r.importes}</b> étudiant(s) importé(s), <b>${r.comptes.length}</b> compte(s) créé(s), <b>${r.erreurs.length}</b> ligne(s) refusée(s).</p>${rapportErreurs(r.erreurs)}`;
        await load();
        if (r.comptes.length) await montrerIdentifiants(r.comptes, bilan);
        else await infoDialog('Import terminé', bilan);
      });
    }
    await load();
  };

  /* ---------- Notes (enseignant : saisie ; responsable : contrôle et validation) ---------- */
  PAGES.notes = async (el) => {
    const [mods, groupes] = await Promise.all([api('/modules'), api('/groupes')]);
    el.innerHTML = head('Notes') + (mods.length ? '<div class="bar" id="f"></div><div id="grid"></div>' : empty('Aucun module', 'Aucun module ne vous est attribué pour le moment.'));
    if (!mods.length) return;
    let lire;
    const grid = async () => {
      const v = lire();
      if (!v.module_id) { $('#grid').innerHTML = empty('Aucun module pour ces filtres'); return; }
      const g = await api('/notes?' + qs({ module_id: v.module_id, groupe: v.groupe, session: v.session }));
      const m = g.module;
      const saisie = peut('notes.saisir') && !m.verrouille;
      const rattrapage = v.session === 'rattrapage';
      trier(g.etudiants, v.tri);
      const avecCC = !rattrapage && poidsCC(m) > 0;
      // Colonnes : TD, TP, CC (calculé), puis examen
      const colonnes = avecCC ? [...g.composantes.filter((c) => c !== 'exam'), 'calc', 'exam'] : g.composantes;
      const titre = (c) => (c === 'calc' ? `CC = ${formuleCC(m)} (${poidsCC(m)} %)` : c === 'exam' ? `Examen (${Number(m.poids_exam)} %)` : TYPES[c]);
      const ccDe = (e) => calculCC(['td', 'tp'].filter((c) => m['poids_' + c] > 0).map((c) => e.notes[c] ?? ''));
      $('#grid').innerHTML = `${m.verrouille ? `<p class="note">${m.valide ? 'Notes validées par le responsable' : 'Saisie verrouillée par la scolarité'} : modification impossible sans déverrouillage.</p>` : ''}
        <div class="strip"><div><b>${fmt(g.stats.moyenne)}</b><span>moyenne du module</span></div><div><b>${g.stats.tauxReussite == null ? '—' : fmt(g.stats.tauxReussite) + ' %'}</b><span>taux de réussite</span></div>
          <div><b>${fmt(g.stats.min)} / ${fmt(g.stats.max)}</b><span>min / max</span></div><div><b>${g.etudiants.length}</b><span>${rattrapage ? 'convoqués au rattrapage' : 'étudiants'}</span></div></div>
        <div class="bar">${saisie ? '<button class="btn primary" id="save">Enregistrer les notes</button><button class="btn" id="tpl">Modèle Excel</button><button class="btn" id="imp">Importer Excel / CSV</button><input type="file" id="file" accept=".xlsx,.csv" hidden>' : ''}
          ${peut('notes.valider') && !m.valide ? '<button class="btn primary" id="val">Valider les notes du module</button>' : ''}</div>`
        + table(['Matricule', 'Étudiant', 'Groupe', ...colonnes.map(titre), 'Moyenne'], g.etudiants.map((e) =>
          `<tr><td>${esc(e.matricule)}</td><td>${esc(e.nom)} ${esc(e.prenom)}</td><td>${esc(e.groupe || '')}</td>${colonnes.map((c) => (c === 'calc'
            ? `<td><b data-cc="${e.id}">${fmt(ccDe(e))}</b></td>`
            : `<td><input class="gi" inputmode="decimal" data-e="${e.id}" data-t="${c}" data-v="${e.notes[c] ?? ''}" value="${e.notes[c] ?? ''}" ${saisie ? '' : 'disabled'} aria-label="${esc(e.nom)} ${TYPES[c]}"></td>`)).join('')}<td>${chip(e.moyenne, m.seuil)}</td></tr>`),
          rattrapage ? 'Aucun étudiant convoqué au rattrapage' : 'Aucun étudiant')
        + (saisie ? '<p class="muted">Notes de 0 à 20. Entrée passe à l’étudiant suivant.</p>' : '');

      const inputs = () => [...document.querySelectorAll('.gi')];
      inputs().forEach((i) => {
        i.oninput = () => {
          const n = i.value.replace(',', '.').trim();
          i.classList.toggle('bad', n !== '' && !(/^\d+(\.\d+)?$/.test(n) && Number(n) <= 20));
          const cc = document.querySelector(`[data-cc="${i.dataset.e}"]`);
          if (cc) {
            const v = calculCC(inputs().filter((x) => x.dataset.e === i.dataset.e && ['td', 'tp'].includes(x.dataset.t)).map((x) => x.value));
            cc.textContent = fmt(Number.isNaN(v) ? null : v);
          }
        };
        i.onkeydown = (ev) => {
          if (ev.key !== 'Enter') return;
          ev.preventDefault();
          const col = inputs().filter((x) => x.dataset.t === i.dataset.t);
          col[col.indexOf(i) + 1]?.focus();
        };
      });
      if ($('#val')) $('#val').onclick = run(async () => { await api(`/modules/${m.id}/validation`, { method: 'POST', json: {} }); toast('Notes validées'); await grid(); });
      if (!saisie) return;
      $('#save').onclick = run(async () => {
        if (document.querySelector('.gi.bad')) throw new Error('Corrigez les notes en rouge (entre 0 et 20)');
        const notes = inputs().filter((i) => i.value.trim() !== i.dataset.v).map((i) => ({ etudiant_id: Number(i.dataset.e), type: i.dataset.t, valeur: i.value.trim() }));
        if (!notes.length) return toast('Aucune modification à enregistrer');
        const vides = inputs().filter((i) => !i.value.trim()).length;
        if (vides && !confirm(`${vides} note(s) manquante(s). Enregistrer quand même ?`)) return;
        const r = await api('/notes', { method: 'PUT', json: { module_id: m.id, notes } });
        toast(`${r.enregistrees} note(s) enregistrée(s)`);
        if (r.erreurs.length) await infoDialog('Certaines notes ont été refusées', rapportErreurs(r.erreurs));
        await grid();
      });
      $('#tpl').onclick = run(() => telecharger('/notes/modele?' + qs({ module_id: m.id, groupe: v.groupe, session: v.session }), `notes-${m.code}.xlsx`));
      $('#imp').onclick = () => $('#file').click();
      $('#file').onchange = run(async (e) => {
        const fichier = e.target.files[0];
        if (!fichier) return;
        e.target.value = '';
        const url = '/notes/import?' + qs({ module_id: m.id, session: v.session });
        const p = await api(url + '&apercu=1', { method: 'POST', fichier });
        const ok = await infoDialog('Vérification du fichier', `<p><b>${p.valides}</b> note(s) lue(s), <b>${p.erreurs.length}</b> erreur(s).</p>${rapportErreurs(p.erreurs)}
          ${p.erreurs.length ? '<p>Corrigez le fichier puis réimportez-le : rien n’a été enregistré.</p>' : ''}`, p.erreurs.length ? '' : 'Valider l’import');
        if (!ok) return;
        const r = await api(url, { method: 'POST', fichier });
        toast(`${r.enregistrees} note(s) importée(s)`);
        await grid();
      });
    };
    lire = filtres($('#f'), [F.niveau, F.module([...mods].sort((a, b) => a.verrouille - b.verrouille)), F.groupe(groupes),
      { id: 'session', label: 'Session', options: () => [['normale', 'Normale'], ['rattrapage', 'Rattrapage']] },
      F_TRI], grid);
    await grid();
  };

  /* ---------- Résultats et relevés ---------- */
  PAGES.resultats = async (el) => {
    const [filieres, sems, groupes] = await Promise.all([api('/filieres'), api('/semestres'), api('/groupes')]);
    el.innerHTML = head('Résultats et relevés', (peut('etudiants.gerer') ? '<button class="btn" id="tous">Imprimer tous les relevés</button>' : '') + '<button class="btn" id="csv">Exporter (Excel)</button><button class="btn" id="pdf">Liste PDF</button>') + '<div class="bar" id="f"></div><div id="res"></div>';
    let lire;
    const chemin = (suffixe = '') => { const v = lire(); return v.semestre_id ? `/resultats/semestre/${v.semestre_id}${suffixe}?${qs({ groupe: v.groupe })}` : null; };
    const load = async () => {
      if (!chemin()) { $('#res').innerHTML = empty('Aucun semestre'); return; }
      if (lire().vue === 'annee') { await annuel(); return; }
      const r = await api(chemin());
      const seuil = r.semestre.seuil;
      trier(r.lignes, lire().tri, (l) => l.etudiant);
      $('#res').innerHTML = `<p>${r.semestre.publie ? badge('ok', 'Résultats publiés') : badge('', 'Non publié')}</p>`
        + table(['Étudiant', ...r.ues.map((u) => esc(u.code)), 'Moyenne', 'Crédits', 'Décision', ''], r.lignes.map((l) => {
          const [k, lab] = DECISION[l.decision];
          return `<tr><td>${esc(l.etudiant.nom)} ${esc(l.etudiant.prenom)} <span class="muted">${esc(l.etudiant.matricule)}</span></td>
            ${l.ues.map((u) => `<td>${chip(u.moyenne, seuil)}${u.acquise === 'compensation' ? ' *' : ''}</td>`).join('')}
            <td>${chip(l.moyenne, seuil)}</td><td>${l.creditsAcquis}/${l.creditsTotal}</td><td>${badge(k, lab)}</td>
            <td class="rowacts">${btn('voir', l.etudiant.id, 'Relevé')}</td></tr>`;
        }), 'Aucun étudiant') + '<p class="muted">* UE acquise par compensation.</p>' + statsHTML(r);
    };
    const annuel = async () => {
      const r = await api(chemin('/annee'));
      trier(r.lignes, lire().tri, (l) => l.etudiant);
      $('#res').innerHTML = `<h2>Année ${esc(r.annee)} — ${esc(r.niveau)}</h2>`
        + table(['Étudiant', ...r.semestres.map((n) => 'Moy. S' + n), 'Moyenne annuelle', 'Crédits', 'Décision'], r.lignes.map((l) =>
          `<tr><td>${esc(l.etudiant.nom)} ${esc(l.etudiant.prenom)}</td>${l.moyennes.map((m) => `<td>${chip(m, r.seuil)}</td>`).join('')}
           <td>${chip(l.moyenne, r.seuil)}</td><td>${l.creditsAcquis ?? '—'}</td>
           <td>${l.decision === 'incomplet' ? badge('', 'Incomplet') : l.decision === 'ajourne' ? badge('ko', 'Ajourné') : l.parCompensation ? badge('warn', 'Admis par compensation') : badge('ok', 'Admis')}</td></tr>`), 'Aucun étudiant')
        + '<p class="muted">Moyenne annuelle = (semestre 1 + semestre 2) / 2. Compensation entre semestres : admis si elle atteint le seuil.</p>';
    };
    lire = filtres($('#f'), [F.filiere(filieres), F.niveau, F.semestre(sems), F.groupe(groupes),
      { id: 'vue', label: 'Vue', options: () => [['semestre', 'Semestre'], ['annee', 'Année (compensation)']] },
      F_TRI], load);
    $('#csv').onclick = run(async () => chemin() && telecharger(chemin('/export'), 'resultats.csv'));
    $('#pdf').onclick = run(async () => chemin() && telecharger(chemin('/pdf'), 'resultats.pdf'));
    if ($('#tous')) {
      $('#tous').onclick = run(() => {
        const sem = sems.find((x) => String(x.id) === lire().semestre_id);
        return sem && imprimer('/releves/pdf?' + qs({ filiere_id: sem.filiere_id, niveau: sem.niveau, groupe: lire().groupe }));
      });
    }
    $('#res').onclick = run(async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      await voirReleve(b.dataset.id);
    });
    await load();
  };

  /* ---------- Espace étudiant ---------- */
  PAGES['mes-notes'] = async (el) => {
    const id = state.user.etudiantId;
    if (!id) { el.innerHTML = head('Mes résultats') + empty('Compte non lié à un étudiant', 'Contactez la scolarité.'); return; }
    const rel = await api('/releve/' + id);
    el.innerHTML = head(`${rel.etudiant.prenom} ${rel.etudiant.nom}`, rel.semestres.length ? '<button class="btn" id="print">Imprimer</button><button class="btn primary" id="pdf">Télécharger mon relevé (PDF)</button>' : '')
      + `<p class="muted">Matricule ${esc(rel.etudiant.matricule)} · ${esc(rel.etudiant.filiere_nom)} · ${esc(rel.etudiant.niveau)}</p>` + releveHTML(rel, { reclamer: true });
    if ($('#pdf')) $('#pdf').onclick = run(() => telecharger(`/releve/${id}/pdf`, `releve-${rel.etudiant.matricule}.pdf`));
    if ($('#print')) $('#print').onclick = run(() => imprimer(`/releve/${id}/pdf`));
    el.onclick = run(async (e) => {
      const b = e.target.closest('[data-reclam]');
      if (!b) return;
      const v = await formDialog(`Réclamation — ${b.dataset.nom}`, [{ name: 'motif', label: 'Expliquez votre demande (10 caractères minimum)', type: 'textarea', required: true }], {}, 'Envoyer la réclamation');
      if (v) { await api('/reclamations', { method: 'POST', json: { module_id: Number(b.dataset.reclam), motif: v.motif } }); toast('Réclamation envoyée'); }
    });
  };

  /* ---------- Réclamations ---------- */
  PAGES.reclamations = async (el) => {
    const etu = peut('reclamations.deposer');
    const traiter = peut('reclamations.traiter');
    let mods = etu ? [] : await api('/modules');
    const groupes = etu ? [] : await api('/groupes');
    el.innerHTML = head('Réclamations') + '<div class="bar" id="f"></div><div id="ouverture"></div><div id="list"></div>';
    let rows = [];
    let lire;
    const load = async () => {
      const v = lire();
      rows = await api('/reclamations?' + qs(v));
      if (traiter) {
        $('#ouverture').innerHTML = '<h2>Verrouillage des réclamations par module</h2>' + table(['Module', 'État', ''], mods.map((m) =>
          `<tr><td>${esc(m.code)} — ${esc(m.nom)}</td><td>${m.reclamations_ouvertes ? badge('ok', 'Déverrouillées') : badge('ko', 'Verrouillées')}</td>
           <td class="rowacts">${btn('ouv', m.id, m.reclamations_ouvertes ? 'Verrouiller' : 'Déverrouiller', m.reclamations_ouvertes ? 'danger' : 'primary')}</td></tr>`), 'Aucun module') + '<h2>Demandes reçues</h2>';
      }
      $('#list').innerHTML = table(['Date', ...(etu ? [] : ['Étudiant']), 'Module', 'Demande', 'Statut', 'Réponse', ''], rows.map((r) =>
        `<tr><td>${dateFr(r.created_at)}</td>${etu ? '' : `<td>${esc(r.nom)} ${esc(r.prenom)} <span class="muted">${esc(r.groupe || '')}</span></td>`}<td>${esc(r.module_code)}</td><td>${esc(r.motif)}</td>
         <td>${badge(...STATUT[r.statut])}</td><td>${esc(r.reponse || '—')}</td><td class="rowacts">${traiter ? btn('traiter', r.id, 'Traiter') : ''}</td></tr>`),
        etu ? 'Aucune réclamation. Vous pouvez réclamer depuis « Mes résultats ».' : 'Aucune réclamation');
    };
    const defs = [{ id: 'statut', label: 'Statut', tous: 'Tous', options: () => Object.entries(STATUT).map(([k, s]) => [k, s[1]]) }];
    if (!etu) defs.push(F.niveau, F.module(mods, 'Tous'), F.groupe(groupes));
    lire = filtres($('#f'), defs, load);
    el.onclick = run(async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'ouv') {
        const m = mods.find((x) => x.id === Number(b.dataset.id));
        await api(`/modules/${m.id}/reclamations`, { method: 'PUT', json: { ouvertes: !m.reclamations_ouvertes } });
        mods = await api('/modules');
        return load();
      }
      const r = rows.find((x) => x.id === Number(b.dataset.id));
      const v = await formDialog(`Réclamation de ${r.nom} ${r.prenom}`, [
        { name: 'statut', label: 'Décision', type: 'select', options: [['en_cours', 'Prise en charge'], ['acceptee', 'Acceptée (note révisée)'], ['rejetee', 'Rejetée']], required: true },
        { name: 'reponse', label: 'Réponse à l’étudiant (obligatoire pour accepter ou rejeter)', type: 'textarea' },
      ], { statut: r.statut === 'ouverte' ? 'en_cours' : r.statut, reponse: r.reponse }, 'Enregistrer', `Demande : ${r.motif}`);
      if (v) { await api('/reclamations/' + r.id, { method: 'PATCH', json: v }); toast('Réclamation mise à jour'); await load(); }
    });
    await load();
  };

  /* ---------- Journal (supervision) ---------- */
  PAGES.journal = async (el) => {
    const rows = await api('/historique?limit=500');
    el.innerHTML = head('Journal des actions') + '<div class="bar" id="f"></div><div id="list"></div>';
    let lire;
    const draw = async () => {
      const { jq, action } = lire();
      const liste = rows.filter((h) => (!action || h.action === action) && `${h.utilisateur} ${h.entite} ${h.details}`.toLowerCase().includes(jq.toLowerCase()));
      $('#list').innerHTML = table(['Date', 'Utilisateur', 'Action', 'Élément', 'Détails'], liste.map((h) =>
        `<tr><td>${dateFr(h.created_at)}</td><td>${esc(h.utilisateur || '—')}</td><td>${esc(h.action.replace(/_/g, ' '))}</td><td>${esc(h.entite)}${h.entite_id ? ' #' + h.entite_id : ''}</td>
         <td class="muted" title="${esc(h.details || '')}">${esc((h.details || '').slice(0, 90))}</td></tr>`));
    };
    lire = filtres($('#f'), [{ id: 'jq', label: 'Rechercher', type: 'search' },
      { id: 'action', label: 'Action', tous: 'Toutes', options: () => paires([...new Set(rows.map((h) => h.action))].sort()) }], draw);
    await draw();
  };

  /* ---------- Démarrage ---------- */
  window.addEventListener('hashchange', route);
  (async () => {
    if (state.token) {
      try { state.user = await api('/auth/me'); renderShell(); return route(); } catch { /* jeton invalide : retour à la connexion */ }
    }
    renderLogin();
  })();
})();
