/* Nova — interface web (JavaScript natif, sans étape de build) */
(function () {
  'use strict';

  /* ---------- Utilitaires ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (x) => (x == null ? '—' : Number(x).toFixed(2).replace('.', ','));
  const dateFr = (d) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

  const ROLES = { admin: 'Administrateur', scolarite: 'Scolarité', responsable: 'Responsable de filière', jury: 'Jury', enseignant: 'Enseignant', etudiant: 'Étudiant' };
  const TYPES = { cc: 'CC', td: 'TD', tp: 'TP', exam: 'Examen', rattrapage: 'Rattrapage' };
  const DECISION = { valide: ['ok', 'Validé'], ajourne: ['ko', 'Ajourné'], incomplet: ['', 'Incomplet'] };
  const STATUT = { ouverte: ['warn', 'Ouverte'], en_cours: ['warn', 'En cours'], acceptee: ['ok', 'Acceptée'], rejetee: ['ko', 'Rejetée'] };
  const GESTION = ['admin', 'scolarite', 'responsable'];
  const CONSULTATION = [...GESTION, 'jury'];
  const PERSONNEL = [...CONSULTATION, 'enseignant'];

  const state = { token: sessionStorage.getItem('nova_token'), user: null, filiereId: null, semestreId: null, moduleId: null };
  const role = () => state.user.role;
  const semLabel = (s) => `${s.filiere_code} · ${s.niveau} · S${s.numero} · ${s.annee}`;
  const chip = (v, seuil = 10) => (v == null ? '<span class="g none">—</span>' : `<span class="g ${v >= seuil ? 'ok' : 'ko'}">${fmt(v)}</span>`);
  const badge = (kind, txt) => `<span class="badge ${kind}">${esc(txt)}</span>`;
  const head = (titre, actions = '') => `<header class="ph"><h1>${esc(titre)}</h1><div class="acts">${actions}</div></header>`;
  const empty = (titre, texte = '') => `<div class="empty"><h2>${esc(titre)}</h2><p>${esc(texte)}</p></div>`;

  async function api(path, opts = {}) {
    const headers = {};
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    let body;
    if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
    if (opts.csv !== undefined) { headers['Content-Type'] = 'text/csv'; body = opts.csv; }
    const res = await fetch('/api' + path, { method: opts.method || 'GET', headers, body });
    if (res.status === 401 && state.user) { logout(); throw new Error('Session expirée, reconnectez-vous'); }
    if (opts.blob && res.ok) return res.blob();
    const data = res.status === 204 ? null : await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data && data.error) || 'Erreur ' + res.status);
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
      input = `<input id="${id}" name="${f.name}" type="${f.type || 'text'}" value="${esc(v ?? '')}" ${req} ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} placeholder="${esc(f.placeholder || '')}" ${f.type === 'password' ? 'autocomplete="new-password"' : ''}>`;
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

  /* ---------- Connexion et structure de l'application ---------- */
  function renderLogin() {
    $('#app').innerHTML = `<div class="login"><form id="lf" class="card"><div class="brand big"><span class="mark"></span>Nova</div>
      <p class="muted" style="margin:0">Gestion des notes de la licence au master. Connectez-vous pour continuer.</p>
      <label>Adresse e-mail<input type="email" name="email" required autocomplete="username"></label>
      <label>Mot de passe<input type="password" name="password" required autocomplete="current-password"></label>
      <p class="err" id="err" role="alert"></p><button class="btn primary">Se connecter</button></form></div>`;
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
    ['dashboard', 'Tableau de bord', PERSONNEL],
    ['mes-notes', 'Mes résultats', ['etudiant']],
    ['structure', 'Structure pédagogique', PERSONNEL],
    ['etudiants', 'Étudiants', PERSONNEL],
    ['notes', 'Saisie des notes', PERSONNEL],
    ['resultats', 'Résultats', PERSONNEL],
    ['reclamations', 'Réclamations', Object.keys(ROLES)],
    ['users', 'Utilisateurs', ['admin']],
    ['journal', 'Journal', ['admin', 'scolarite']],
  ];
  const navItems = () => NAV.filter((n) => n[2].includes(role()));

  function renderShell() {
    const u = state.user;
    $('#app').innerHTML = `<div class="shell"><aside class="side"><div class="brand"><span class="mark"></span>Nova</div>
      <nav>${navItems().map((n) => `<a href="#${n[0]}" data-nav="${n[0]}">${esc(n[1])}</a>`).join('')}</nav>
      <div class="me"><strong>${esc(u.prenom)} ${esc(u.nom)}</strong><span>${esc(ROLES[u.role])}</span>
      <button class="btn ghost sm" id="pwd">Changer le mot de passe</button><button class="btn ghost sm" id="out">Se déconnecter</button></div></aside>
      <main id="main"></main></div>`;
    $('#out').onclick = logout;
    $('#pwd').onclick = run(async () => {
      const v = await formDialog('Changer le mot de passe', [
        { name: 'ancien', label: 'Mot de passe actuel', type: 'password', required: true, full: true },
        { name: 'nouveau', label: 'Nouveau mot de passe (8 caractères minimum)', type: 'password', required: true, full: true },
      ]);
      if (v) { await api('/auth/password', { method: 'POST', json: v }); toast('Mot de passe modifié'); }
    });
  }

  const PAGES = {};
  const go = (id) => { if (location.hash.slice(1) === id) route(); else location.hash = id; };

  async function route() {
    if (!state.user) return;
    const allowed = navItems();
    let id = location.hash.slice(1);
    if (!allowed.find((n) => n[0] === id)) id = allowed[0][0];
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === id));
    const main = $('#main');
    main.innerHTML = '<p class="muted">Chargement…</p>';
    try { await PAGES[id](main); } catch (e) { main.innerHTML = empty('Impossible d’afficher cette page', e.message); }
  }

  /* ---------- Rendu partagé : relevé de notes ---------- */
  function releveHTML(rel, { reclamer = false } = {}) {
    if (!rel.semestres.length) return empty('Aucun résultat publié pour le moment', 'Vos notes apparaîtront ici dès que le jury aura publié les résultats du semestre.');
    return rel.semestres.map((s) => {
      const seuil = s.semestre.seuil;
      const [k, lab] = DECISION[s.decision];
      const lignes = s.ues.map((u) => `<tr class="ue"><td>${esc(u.code)} — ${esc(u.nom)}</td><td></td><td class="num">${u.coefficient}</td><td class="num">${u.credits}</td>
        <td class="num">${chip(u.moyenne, seuil)}</td><td>${u.acquise === 'compensation' ? badge('warn', 'Compensée') : u.acquise === 'directe' ? badge('ok', 'Acquise') : u.acquise === 'non' ? badge('ko', 'Non acquise') : ''}</td></tr>`
        + u.modules.map((m) => `<tr><td class="ind">${esc(m.code)} — ${esc(m.nom)}</td>
          <td class="muted">${Object.entries(m.notes || {}).map(([t, v]) => `${TYPES[t]} ${fmt(v)}`).join(' · ') || '—'}</td>
          <td class="num">${m.coefficient}</td><td class="num">${m.credits}</td><td class="num">${chip(m.moyenne, seuil)}</td>
          <td>${reclamer ? `<button class="btn sm ghost" data-reclam="${m.id}" data-nom="${esc(m.code)}">Réclamer</button>` : ''}</td></tr>`).join('')).join('');
      return `<section class="sheet"><h3>Semestre ${s.semestre.numero} — ${esc(s.semestre.niveau)} — ${esc(s.semestre.annee)}</h3>
        <div class="tablewrap"><table class="tbl"><thead><tr><th>Unité / module</th><th>Notes</th><th class="num">Coef.</th><th class="num">Crédits</th><th class="num">Moyenne</th><th></th></tr></thead><tbody>${lignes}</tbody></table></div>
        <p class="sum">Moyenne du semestre ${chip(s.moyenne, seuil)} · Crédits <b>${s.creditsAcquis} / ${s.creditsTotal}</b> · ${badge(k, lab)}</p></section>`;
    }).join('') + rel.annees.filter((a) => a.moyenne != null).map((a) =>
      `<p class="sum">Année ${esc(a.annee)} (${esc(a.niveau)}) : moyenne annuelle ${chip(a.moyenne)} · ${badge(a.decision === 'admis' ? 'ok' : 'ko', a.decision === 'admis' ? 'Admis(e)' : 'Ajourné(e)')}</p>`).join('');
  }

  async function telechargerReleve(etudiantId, matricule) {
    saveFile(await api(`/releve/${etudiantId}/pdf`, { blob: true }), `releve-${matricule}.pdf`);
  }

  /* ---------- Tableau de bord ---------- */
  function statsHTML(r, seuil) {
    const s = r.stats;
    const max = Math.max(...s.distribution, 1);
    const strip = `<div class="strip"><div><b>${s.effectif}</b><span>étudiants avec moyenne</span></div><div><b>${fmt(s.moyenne)}</b><span>moyenne générale</span></div>
      <div><b>${fmt(s.mediane)}</b><span>médiane</span></div><div><b>${s.tauxReussite == null ? '—' : fmt(s.tauxReussite) + ' %'}</b><span>taux de réussite</span></div>
      <div><b>${s.valides} / ${s.ajournes} / ${s.incomplets}</b><span>validés / ajournés / incomplets</span></div></div>`;
    const hist = `<div class="card"><h2>Distribution des moyennes</h2><div class="hist">${s.distribution.map((n, i) =>
      `<div class="hb"><em>${n || ''}</em><i class="${i * 2 >= seuil ? 'ok' : ''}" style="height:${(n / max) * 100}%"></i><span>${i * 2}–${i * 2 + 2}</span></div>`).join('')}</div></div>`;
    const mods = `<h2>Comparaison par module</h2><div class="tablewrap"><table class="tbl"><thead><tr><th>Module</th><th class="num">Effectif</th><th class="num">Moyenne</th><th class="num">Min</th><th class="num">Max</th><th>Taux de validation</th><th>Notes</th></tr></thead><tbody>${r.statsModules.map((m) =>
      `<tr><td>${esc(m.code)} — ${esc(m.nom)}</td><td class="num">${m.effectif}</td><td class="num">${chip(m.moyenne, seuil)}</td><td class="num">${fmt(m.min)}</td><td class="num">${fmt(m.max)}</td>
       <td>${m.tauxReussite == null ? '—' : `<span class="rate ${m.tauxReussite < 50 ? 'low' : ''}" style="width:${m.tauxReussite * 0.6}px"></span>${fmt(m.tauxReussite)} %`}</td>
       <td>${m.verrouille ? badge('ok', 'Verrouillées') : badge('warn', 'Ouvertes')}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Aucun module</td></tr>'}</tbody></table></div>`;
    return strip + hist + mods;
  }

  PAGES.dashboard = async (el) => {
    if (role() === 'etudiant') return go('mes-notes');
    const d = await api('/stats/dashboard');
    el.innerHTML = head('Tableau de bord') + `<div class="strip"><div><b>${d.etudiants}</b><span>étudiants</span></div><div><b>${d.modules}</b><span>${role() === 'enseignant' ? 'mes modules' : 'modules'}</span></div>
      <div><b>${d.notes}</b><span>notes saisies</span></div><div><b>${d.reclamations}</b><span>réclamations à traiter</span></div></div>`
      + (d.semestres.length ? `<div class="bar"><label>Semestre <select id="sem">${d.semestres.map((s) => `<option value="${s.id}">${esc(semLabel(s))}${s.publie ? ' (publié)' : ''}</option>`).join('')}</select></label></div><div id="stats"></div>` : empty('Aucun semestre', 'Créez la structure pédagogique pour commencer.'));
    if (!d.semestres.length) return;
    if (!d.semestres.find((s) => s.id === state.semestreId)) state.semestreId = d.semestres[0].id;
    $('#sem').value = state.semestreId;
    const show = run(async () => {
      const r = await api('/resultats/semestre/' + state.semestreId);
      $('#stats').innerHTML = statsHTML(r, r.semestre.seuil);
    });
    $('#sem').onchange = (e) => { state.semestreId = Number(e.target.value); show(); };
    show();
  };

  /* ---------- Structure pédagogique ---------- */
  const F_FIL = [{ name: 'code', label: 'Code', required: true }, { name: 'nom', label: 'Intitulé', required: true }];
  const F_SEM = [
    { name: 'niveau', label: 'Niveau', type: 'select', options: ['L1', 'L2', 'L3', 'M1', 'M2'], required: true },
    { name: 'numero', label: 'Semestre n°', type: 'number', min: 1, max: 10, required: true },
    { name: 'annee', label: 'Année universitaire', placeholder: '2026-2027', required: true },
    { name: 'seuil', label: 'Seuil de validation', type: 'number', step: '0.25', min: 0, max: 20 },
    { name: 'rattrapage_mode', label: 'Rattrapage', type: 'select', options: [['remplace', 'Remplace la note d’examen'], ['max', 'Meilleure des deux notes']] },
    { name: 'compensation', label: 'Compensation entre UE', type: 'checkbox' },
  ];
  const F_UE = [{ name: 'code', label: 'Code', required: true }, { name: 'nom', label: 'Intitulé', required: true },
    { name: 'coefficient', label: 'Coefficient', type: 'number', step: '0.5', required: true }, { name: 'credits', label: 'Crédits', type: 'number', required: true }];
  const motifField = [{ name: 'motif', label: 'Motif (conservé dans le journal)', type: 'textarea', required: true }];

  PAGES.structure = async (el) => {
    const canEdit = GESTION.includes(role());
    const canLock = CONSULTATION.includes(role());
    const filieres = await api('/filieres');
    if (!filieres.find((f) => f.id === state.filiereId)) state.filiereId = filieres[0] ? filieres[0].id : null;
    const [sems, ues, mods, users] = await Promise.all([
      state.filiereId ? api('/semestres?filiere_id=' + state.filiereId) : [], api('/ues'), api('/modules'), canEdit ? api('/users').catch(() => []) : [],
    ]);
    const profs = users.filter((u) => !u.role || u.role === 'enseignant').map((u) => [u.id, `${u.prenom} ${u.nom}`]);
    const F_MOD = [{ name: 'code', label: 'Code', required: true }, { name: 'nom', label: 'Intitulé', required: true },
      { name: 'coefficient', label: 'Coefficient', type: 'number', step: '0.5', required: true }, { name: 'credits', label: 'Crédits', type: 'number', required: true },
      { name: 'poids_cc', label: 'Poids CC (%)', type: 'number' }, { name: 'poids_td', label: 'Poids TD (%)', type: 'number' },
      { name: 'poids_tp', label: 'Poids TP (%)', type: 'number' }, { name: 'poids_exam', label: 'Poids examen (%)', type: 'number' },
      { name: 'enseignant_id', label: 'Enseignant', type: 'select', options: profs, nullable: true }];
    const by = (arr, key, id) => arr.filter((x) => x[key] === id);
    const btn = (act, id, label, extra = '', cls = '') => `<button class="btn sm ${cls}" data-act="${act}" data-id="${id}" ${extra}>${label}</button>`;

    el.innerHTML = head('Structure pédagogique', `${filieres.length ? `<select id="fil" aria-label="Filière">${filieres.map((f) => `<option value="${f.id}">${esc(f.code)} — ${esc(f.nom)}</option>`).join('')}</select>` : ''}
      ${canEdit ? `<button class="btn" data-act="fil-add">+ Filière</button>${state.filiereId ? '<button class="btn primary" data-act="sem-add">+ Semestre</button>' : ''}` : ''}`)
      + (!filieres.length ? empty('Aucune filière', canEdit ? 'Ajoutez une filière pour commencer.' : 'La structure n’est pas encore définie.') : '')
      + sems.map((s) => {
        const modif = canEdit && !s.publie;
        return `<section class="card sem"><h2>${esc(s.niveau)} — Semestre ${s.numero} — ${esc(s.annee)} ${s.publie ? badge('ok', 'Résultats publiés') : badge('', 'Non publié')}</h2>
          <p class="params">Seuil de validation ${fmt(s.seuil)} · compensation ${s.compensation ? 'activée' : 'désactivée'} · rattrapage : ${s.rattrapage_mode === 'max' ? 'meilleure note' : 'remplace l’examen'}</p>
          <div class="acts">${modif ? btn('sem-edit', s.id, 'Modifier') + btn('sem-del', s.id, 'Supprimer', '', 'danger') + btn('ue-add', s.id, '+ UE', '', 'primary') : ''}
          ${canLock ? btn('sem-lock', s.id, 'Verrouiller les notes') + btn('sem-unlock', s.id, 'Déverrouiller') + (s.publie ? btn('sem-unpub', s.id, 'Dépublier') : btn('sem-pub', s.id, 'Publier les résultats', '', 'primary')) : ''}</div>
          ${canEdit && s.publie ? '<p class="note info">Dépubliez le semestre pour modifier sa structure.</p>' : ''}
          ${by(ues, 'semestre_id', s.id).map((u) => `<div class="uehead"><h3>${esc(u.code)} — ${esc(u.nom)} <span class="muted">· coef. ${u.coefficient} · ${u.credits} crédits</span></h3>
            <div class="acts">${modif ? btn('ue-edit', u.id, 'Modifier') + btn('ue-del', u.id, 'Supprimer', '', 'danger') + btn('mod-add', u.id, '+ Module') : ''}</div></div>
            <div class="tablewrap"><table class="tbl"><thead><tr><th>Module</th><th class="num">Coef.</th><th class="num">Crédits</th><th>Composantes</th><th>Enseignant</th><th>Notes</th><th></th></tr></thead><tbody>
            ${by(mods, 'ue_id', u.id).map((m) => `<tr><td>${esc(m.code)} — ${esc(m.nom)}</td><td class="num">${m.coefficient}</td><td class="num">${m.credits}</td>
              <td>${[['CC', m.poids_cc], ['TD', m.poids_td], ['TP', m.poids_tp], ['Examen', m.poids_exam]].filter((x) => x[1] > 0).map((x) => x.join(' ')).join(' · ')}</td>
              <td>${esc(m.enseignant_nom || '—')}</td><td>${m.verrouille ? badge('ok', 'Verrouillées') : badge('warn', 'Ouvertes')}</td>
              <td class="rowacts">${canLock ? (m.verrouille ? btn('mod-unlock', m.id, 'Déverrouiller') : btn('mod-lock', m.id, 'Verrouiller')) : ''}${modif ? btn('mod-edit', m.id, 'Modifier') + btn('mod-del', m.id, 'Supprimer', '', 'danger') : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Aucun module dans cette UE</td></tr>'}
            </tbody></table></div>`).join('') || '<p class="muted">Aucune unité d’enseignement.</p>'}</section>`;
      }).join('');

    if ($('#fil')) { $('#fil').value = state.filiereId; $('#fil').onchange = (e) => { state.filiereId = Number(e.target.value); PAGES.structure(el); }; }
    const reload = () => PAGES.structure(el);
    const post = (path, json, msg) => api(path, { method: 'POST', json }).then(() => { toast(msg); return reload(); });
    const find = (arr, id) => arr.find((x) => x.id === Number(id));
    const del = async (path, what) => { if (confirm(`Supprimer ${what} ? Cette action est définitive.`)) { await api(path, { method: 'DELETE' }); toast('Supprimé'); reload(); } };
    const save = async (path, id, titre, fields, base, parent) => {
      const v = await formDialog(titre, fields, base || {});
      if (!v) return;
      if (fields.some((f) => f.type === 'checkbox') && v.compensation === undefined) v.compensation = false;
      await api(id ? `${path}/${id}` : path, { method: id ? 'PUT' : 'POST', json: { ...v, ...parent } });
      toast('Enregistré');
      reload();
    };
    const motif = async (titre) => formDialog(titre, motifField, {}, 'Confirmer');

    el.onclick = run(async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const id = b.dataset.id;
      const A = {
        'fil-add': () => save('/filieres', null, 'Nouvelle filière', F_FIL),
        'sem-add': () => save('/semestres', null, 'Nouveau semestre', F_SEM, { seuil: 10, compensation: true }, { filiere_id: state.filiereId }),
        'sem-edit': () => save('/semestres', id, 'Modifier le semestre', F_SEM, find(sems, id)),
        'sem-del': () => del('/semestres/' + id, 'ce semestre et tout son contenu'),
        'sem-lock': () => post(`/semestres/${id}/verrou`, { verrouille: true }, 'Notes verrouillées'),
        'sem-unlock': async () => { const v = await motif('Déverrouiller toutes les notes du semestre'); if (v) await post(`/semestres/${id}/verrou`, { verrouille: false, motif: v.motif }, 'Notes déverrouillées'); },
        'sem-pub': () => post(`/semestres/${id}/publication`, { publie: true }, 'Résultats publiés'),
        'sem-unpub': async () => { const v = await motif('Dépublier les résultats'); if (v) await post(`/semestres/${id}/publication`, { publie: false, motif: v.motif }, 'Résultats dépubliés'); },
        'ue-add': () => save('/ues', null, 'Nouvelle UE', F_UE, {}, { semestre_id: Number(id) }),
        'ue-edit': () => save('/ues', id, 'Modifier l’UE', F_UE, find(ues, id)),
        'ue-del': () => del('/ues/' + id, 'cette UE et ses modules'),
        'mod-add': () => save('/modules', null, 'Nouveau module', F_MOD, { poids_exam: 60, poids_cc: 40 }, { ue_id: Number(id) }),
        'mod-edit': () => save('/modules', id, 'Modifier le module', F_MOD, find(mods, id)),
        'mod-del': () => del('/modules/' + id, 'ce module et ses notes'),
        'mod-lock': () => post(`/modules/${id}/verrou`, { verrouille: true }, 'Notes verrouillées'),
        'mod-unlock': async () => { const v = await motif('Déverrouiller les notes du module'); if (v) await post(`/modules/${id}/verrou`, { verrouille: false, motif: v.motif }, 'Notes déverrouillées'); },
      };
      await A[b.dataset.act]();
    });
  };

  /* ---------- Étudiants ---------- */
  PAGES.etudiants = async (el) => {
    const canEdit = ['admin', 'scolarite'].includes(role());
    const filieres = await api('/filieres');
    el.innerHTML = head('Étudiants', canEdit ? '<button class="btn" id="imp">Importer un CSV</button><input type="file" id="file" accept=".csv,text/csv" hidden><button class="btn primary" id="add">Ajouter un étudiant</button>' : '')
      + `<div class="bar"><input type="search" id="q" placeholder="Rechercher par nom ou matricule" aria-label="Rechercher"><select id="niv" aria-label="Niveau"><option value="">Tous les niveaux</option>${['L1', 'L2', 'L3', 'M1', 'M2'].map((n) => `<option>${n}</option>`).join('')}</select></div><div id="list"></div>`;
    const load = run(async () => {
      const p = new URLSearchParams();
      if ($('#q').value.trim()) p.set('q', $('#q').value.trim());
      if ($('#niv').value) p.set('niveau', $('#niv').value);
      const rows = await api('/etudiants?' + p);
      $('#list').innerHTML = rows.length ? `<div class="tablewrap"><table class="tbl"><thead><tr><th>Matricule</th><th>Nom</th><th>Prénom</th><th>Filière</th><th>Niveau</th><th>Groupe</th><th></th></tr></thead><tbody>${rows.map((e) =>
        `<tr><td>${esc(e.matricule)}</td><td>${esc(e.nom)}</td><td>${esc(e.prenom)}</td><td>${esc(e.filiere_code)}</td><td>${esc(e.niveau)}</td><td>${esc(e.groupe || '—')}</td>
        <td class="rowacts"><button class="btn sm ghost" data-releve="${e.id}" data-mat="${esc(e.matricule)}">Relevé PDF</button>${canEdit ? `<button class="btn sm danger" data-del="${e.id}">Supprimer</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : empty('Aucun étudiant trouvé', canEdit ? 'Ajoutez un étudiant ou importez un fichier CSV.' : '');
    });
    let t;
    $('#q').oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
    $('#niv').onchange = load;
    $('#list').onclick = run(async (e) => {
      const r = e.target.closest('[data-releve]');
      const d = e.target.closest('[data-del]');
      if (r) await telechargerReleve(r.dataset.releve, r.dataset.mat);
      if (d && confirm('Supprimer cet étudiant et toutes ses notes ?')) { await api('/etudiants/' + d.dataset.del, { method: 'DELETE' }); toast('Étudiant supprimé'); load(); }
    });
    if (canEdit) {
      $('#add').onclick = run(async () => {
        const v = await formDialog('Nouvel étudiant', [
          { name: 'matricule', label: 'Matricule', required: true }, { name: 'groupe', label: 'Groupe' },
          { name: 'nom', label: 'Nom', required: true }, { name: 'prenom', label: 'Prénom', required: true },
          { name: 'email', label: 'E-mail', type: 'email', full: true },
          { name: 'filiere_id', label: 'Filière', type: 'select', options: filieres.map((f) => [f.id, `${f.code} — ${f.nom}`]), required: true },
          { name: 'niveau', label: 'Niveau', type: 'select', options: ['L1', 'L2', 'L3', 'M1', 'M2'], required: true },
        ]);
        if (v) { await api('/etudiants', { method: 'POST', json: v }); toast('Étudiant ajouté'); load(); }
      });
      $('#imp').onclick = () => $('#file').click();
      $('#file').onchange = run(async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        const r = await api('/etudiants/import', { method: 'POST', csv: await f.text() });
        e.target.value = '';
        await infoDialog('Import terminé', `<p><b>${r.importes}</b> étudiant(s) importé(s), <b>${r.erreurs.length}</b> ligne(s) refusée(s).</p>${rapportErreurs(r.erreurs)}
          <p class="muted">Colonnes attendues : matricule, nom, prenom, email, filiere (code), niveau, groupe.</p>`);
        load();
      });
    }
    load();
  };

  /* ---------- Saisie des notes ---------- */
  PAGES.notes = async (el) => {
    const mods = await api('/mes-modules');
    if (!mods.length) { el.innerHTML = head('Saisie des notes') + empty('Aucun module', role() === 'enseignant' ? 'Aucun module ne vous est attribué pour le moment.' : 'Créez des modules dans la structure pédagogique.'); return; }
    if (!mods.find((m) => m.id === state.moduleId)) state.moduleId = mods[0].id;
    el.innerHTML = head('Saisie des notes') + `<div class="bar"><label>Module <select id="mod">${mods.map((m) => `<option value="${m.id}">${esc(m.code)} — ${esc(m.nom)} (${esc(m.niveau)} S${m.numero}, ${esc(m.annee)})</option>`).join('')}</select></label></div><div id="grid"></div>`;
    $('#mod').value = state.moduleId;
    $('#mod').onchange = (e) => { state.moduleId = Number(e.target.value); grid(); };

    const grid = run(async () => {
      const g = await api('/notes?module_id=' + state.moduleId);
      const m = g.module;
      const canWrite = ['admin', 'scolarite', 'enseignant'].includes(role()) && !m.verrouille;
      const canLock = CONSULTATION.includes(role());
      $('#grid').innerHTML = `${m.verrouille ? '<p class="note">Les notes de ce module sont verrouillées : elles ne peuvent plus être modifiées sans déverrouillage motivé.</p>' : ''}
        <div class="bar">${canWrite ? '<button class="btn primary" id="save">Enregistrer les notes</button><button class="btn" id="imp">Importer un CSV</button><input type="file" id="file" accept=".csv,text/csv" hidden>' : ''}
        <button class="btn ghost" id="tpl">Télécharger le modèle CSV</button>
        ${canLock ? `<button class="btn" id="lock">${m.verrouille ? 'Déverrouiller' : 'Verrouiller les notes'}</button>` : ''}</div>
        <div class="tablewrap"><table class="tbl"><thead><tr><th>Matricule</th><th>Étudiant</th><th>Groupe</th>${g.composantes.map((c) => `<th class="num">${TYPES[c]}${c === 'rattrapage' ? '' : ` (${m['poids_' + c]} %)`}</th>`).join('')}</tr></thead><tbody>
        ${g.etudiants.map((e) => `<tr><td>${esc(e.matricule)}</td><td>${esc(e.nom)} ${esc(e.prenom)}</td><td>${esc(e.groupe || '')}</td>${g.composantes.map((c) =>
          `<td class="num"><input class="gi" inputmode="decimal" data-e="${e.id}" data-t="${c}" data-v="${e.notes[c] ?? ''}" value="${e.notes[c] ?? ''}" ${canWrite ? '' : 'disabled'} aria-label="${esc(e.nom)} ${TYPES[c]}"></td>`).join('')}</tr>`).join('') || `<tr><td colspan="9" class="muted">Aucun étudiant en ${esc(m.niveau)} pour cette filière.</td></tr>`}</tbody></table></div>
        <p class="muted" style="margin-top:8px">Notes sur 20, au centième. Une case vide supprime la note. Entrée passe à l’étudiant suivant.</p>`;

      const inputs = () => [...document.querySelectorAll('.gi')];
      inputs().forEach((i) => {
        i.oninput = () => { const v = i.value.replace(',', '.').trim(); i.classList.toggle('bad', v !== '' && (isNaN(v) || v < 0 || v > 20)); };
        i.onkeydown = (ev) => {
          if (ev.key !== 'Enter') return;
          ev.preventDefault();
          const col = inputs().filter((x) => x.dataset.t === i.dataset.t);
          const nxt = col[col.indexOf(i) + 1];
          if (nxt) nxt.focus();
        };
      });
      $('#tpl').onclick = () => saveFile(new Blob(['\ufeff' + ['matricule;module;type;valeur', ...g.etudiants.flatMap((e) => g.composantes.filter((c) => c !== 'rattrapage').map((c) => `${e.matricule};${m.code};${c};`))].join('\r\n')], { type: 'text/csv' }), `modele-${m.code}.csv`);
      if (canLock) {
        $('#lock').onclick = run(async () => {
          let json = { verrouille: !m.verrouille };
          if (m.verrouille) { const v = await formDialog('Déverrouiller les notes du module', motifField, {}, 'Confirmer'); if (!v) return; json.motif = v.motif; }
          await api(`/modules/${m.id}/verrou`, { method: 'POST', json });
          toast(m.verrouille ? 'Notes déverrouillées' : 'Notes verrouillées');
          grid();
        });
      }
      if (canWrite) {
        $('#save').onclick = run(async () => {
          if (document.querySelector('.gi.bad')) throw new Error('Corrigez les notes en rouge (entre 0 et 20)');
          const notes = inputs().filter((i) => i.value.trim() !== i.dataset.v).map((i) => ({ etudiant_id: Number(i.dataset.e), type: i.dataset.t, valeur: i.value.trim() }));
          if (!notes.length) return toast('Aucune modification à enregistrer');
          try {
            const r = await api('/notes', { method: 'PUT', json: { module_id: m.id, notes } });
            toast(`${r.enregistrees} note(s) enregistrée(s)`);
            if (r.erreurs.length) await infoDialog('Certaines notes ont été refusées', rapportErreurs(r.erreurs));
          } catch (err) { toast(err.message, 'ko'); }
          grid();
        });
        $('#imp').onclick = () => $('#file').click();
        $('#file').onchange = run(async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          const csv = await f.text();
          e.target.value = '';
          const p = await api('/notes/import?apercu=1', { method: 'POST', csv });
          const go_ = await infoDialog('Vérification du fichier', `<p><b>${p.valides}</b> ligne(s) valide(s), <b>${p.erreurs.length}</b> erreur(s).</p>${rapportErreurs(p.erreurs)}`, p.valides ? 'Importer les lignes valides' : '');
          if (!go_) return;
          const r = await api('/notes/import', { method: 'POST', csv });
          toast(`${r.enregistrees} note(s) importée(s)`);
          grid();
        });
      }
    });
    grid();
  };

  /* ---------- Résultats du semestre ---------- */
  PAGES.resultats = async (el) => {
    const d = await api('/stats/dashboard');
    if (!d.semestres.length) { el.innerHTML = head('Résultats') + empty('Aucun semestre'); return; }
    if (!d.semestres.find((s) => s.id === state.semestreId)) state.semestreId = d.semestres[0].id;
    const canLock = CONSULTATION.includes(role());
    el.innerHTML = head('Résultats') + `<div class="bar"><label>Semestre <select id="sem">${d.semestres.map((s) => `<option value="${s.id}">${esc(semLabel(s))}</option>`).join('')}</select></label>
      <label><input type="checkbox" id="rank"> Classer par moyenne</label><span id="pub"></span></div><div id="res"></div>`;
    $('#sem').value = state.semestreId;
    let data;
    const draw = () => {
      const r = data;
      const seuil = r.semestre.seuil;
      $('#pub').innerHTML = r.semestre.publie ? badge('ok', 'Résultats publiés') : badge('', 'Non publié');
      const lignes = [...r.lignes];
      if ($('#rank').checked) lignes.sort((a, b) => (b.moyenne ?? -1) - (a.moyenne ?? -1));
      const actions = canLock ? `<div class="bar"><button class="btn" id="exp">Exporter en CSV</button></div>` : '';
      const table = role() === 'enseignant' ? '<p class="note info">Vous consultez les statistiques de vos modules. Les résultats nominatifs sont réservés à la scolarité et au jury.</p>'
        : `${actions}<div class="tablewrap"><table class="tbl"><thead><tr><th>Étudiant</th>${r.ues.map((u) => `<th class="num" title="${esc(u.nom)}">${esc(u.code)}</th>`).join('')}<th class="num">Moyenne</th><th class="num">Crédits</th><th>Décision</th><th></th></tr></thead><tbody>
        ${lignes.map((l) => { const [k, lab] = DECISION[l.decision]; return `<tr><td>${esc(l.etudiant.nom)} ${esc(l.etudiant.prenom)} <span class="muted">${esc(l.etudiant.matricule)}</span></td>
          ${l.ues.map((u) => `<td class="num">${chip(u.moyenne, seuil)}${u.acquise === 'compensation' ? ' <span title="Acquise par compensation">*</span>' : ''}</td>`).join('')}
          <td class="num">${chip(l.moyenne, seuil)}</td><td class="num">${l.creditsAcquis}/${l.creditsTotal}</td><td>${badge(k, lab)}</td>
          <td class="rowacts"><button class="btn sm ghost" data-detail="${l.etudiant.id}">Détail</button><button class="btn sm ghost" data-pdf="${l.etudiant.id}" data-mat="${esc(l.etudiant.matricule)}">PDF</button></td></tr>`; }).join('') || `<tr><td colspan="${r.ues.length + 5}" class="muted">Aucun étudiant dans ce niveau.</td></tr>`}</tbody></table></div>
        <p class="muted" style="margin-top:6px">* UE acquise par compensation entre UE.</p>`;
      $('#res').innerHTML = table + '<div style="height:18px"></div>' + statsHTML(r, seuil);
      if ($('#exp')) $('#exp').onclick = run(async () => saveFile(await api(`/resultats/semestre/${state.semestreId}/export`, { blob: true }), `resultats-${state.semestreId}.csv`));
    };
    const load = run(async () => { data = await api('/resultats/semestre/' + state.semestreId); draw(); });
    $('#sem').onchange = (e) => { state.semestreId = Number(e.target.value); load(); };
    $('#rank').onchange = () => data && draw();
    $('#res').onclick = run(async (e) => {
      const de = e.target.closest('[data-detail]');
      const pd = e.target.closest('[data-pdf]');
      if (de) { const rel = await api('/releve/' + de.dataset.detail); await infoDialog(`${rel.etudiant.prenom} ${rel.etudiant.nom}`, releveHTML(rel), '', true); }
      if (pd) await telechargerReleve(pd.dataset.pdf, pd.dataset.mat);
    });
    load();
  };

  /* ---------- Espace étudiant ---------- */
  PAGES['mes-notes'] = async (el) => {
    const id = state.user.etudiantId;
    if (!id) { el.innerHTML = head('Mes résultats') + empty('Compte non lié à un étudiant', 'Contactez la scolarité.'); return; }
    const rel = await api('/releve/' + id);
    el.innerHTML = head(`${rel.etudiant.prenom} ${rel.etudiant.nom}`, rel.semestres.length ? '<button class="btn primary" id="pdf">Télécharger mon relevé (PDF)</button>' : '')
      + `<p class="muted">Matricule ${esc(rel.etudiant.matricule)} · ${esc(rel.etudiant.filiere_nom)} · ${esc(rel.etudiant.niveau)}</p>` + releveHTML(rel, { reclamer: true });
    if ($('#pdf')) $('#pdf').onclick = run(() => telechargerReleve(id, rel.etudiant.matricule));
    el.onclick = run(async (e) => {
      const b = e.target.closest('[data-reclam]');
      if (!b) return;
      const v = await formDialog(`Réclamation — ${b.dataset.nom}`, [{ name: 'motif', label: 'Expliquez votre demande (10 caractères minimum)', type: 'textarea', required: true }], {}, 'Envoyer la réclamation');
      if (v) { await api('/reclamations', { method: 'POST', json: { module_id: Number(b.dataset.reclam), motif: v.motif } }); toast('Réclamation envoyée'); }
    });
  };

  /* ---------- Réclamations ---------- */
  PAGES.reclamations = async (el) => {
    const etu = role() === 'etudiant';
    const canTreat = ['admin', 'scolarite', 'responsable', 'enseignant'].includes(role());
    el.innerHTML = head('Réclamations') + `<div class="bar"><select id="st" aria-label="Statut"><option value="">Tous les statuts</option>${Object.entries(STATUT).map(([k, v]) => `<option value="${k}">${v[1]}</option>`).join('')}</select></div><div id="list"></div>`;
    let rows = [];
    const draw = () => {
      $('#list').innerHTML = rows.length ? `<div class="tablewrap"><table class="tbl"><thead><tr><th>Date</th>${etu ? '' : '<th>Étudiant</th>'}<th>Module</th><th>Demande</th><th>Statut</th><th>Réponse</th><th></th></tr></thead><tbody>${rows.map((r) =>
        `<tr><td>${dateFr(r.created_at)}</td>${etu ? '' : `<td>${esc(r.nom)} ${esc(r.prenom)}</td>`}<td>${esc(r.module_code)}</td><td>${esc(r.motif)}</td><td>${badge(...STATUT[r.statut])}</td><td>${esc(r.reponse || '—')}</td>
        <td class="rowacts">${canTreat ? `<button class="btn sm" data-id="${r.id}">Traiter</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : empty('Aucune réclamation', etu ? 'Vous pouvez réclamer depuis la page « Mes résultats ».' : '');
    };
    const load = run(async () => { rows = await api('/reclamations' + ($('#st').value ? '?statut=' + $('#st').value : '')); draw(); });
    $('#st').onchange = load;
    $('#list').onclick = run(async (e) => {
      const b = e.target.closest('[data-id]');
      if (!b) return;
      const r = rows.find((x) => x.id === Number(b.dataset.id));
      const v = await formDialog(`Traiter la réclamation de ${r.nom} ${r.prenom}`, [
        { name: 'statut', label: 'Décision', type: 'select', options: [['en_cours', 'Prise en charge'], ['acceptee', 'Acceptée (note révisée)'], ['rejetee', 'Rejetée']], required: true },
        { name: 'reponse', label: 'Réponse à l’étudiant (obligatoire pour accepter ou rejeter)', type: 'textarea' },
      ], { statut: r.statut === 'ouverte' ? 'en_cours' : r.statut, reponse: r.reponse }, 'Enregistrer', `Demande : ${r.motif}`);
      if (v) { await api('/reclamations/' + r.id, { method: 'PATCH', json: v }); toast('Réclamation mise à jour'); load(); }
    });
    load();
  };

  /* ---------- Utilisateurs ---------- */
  PAGES.users = async (el) => {
    el.innerHTML = head('Utilisateurs', '<button class="btn primary" id="add">Créer un compte</button>') + '<div id="list"></div>';
    const load = run(async () => {
      const rows = await api('/users');
      $('#list').innerHTML = `<div class="tablewrap"><table class="tbl"><thead><tr><th>Nom</th><th>E-mail</th><th>Rôle</th><th>État</th><th></th></tr></thead><tbody>${rows.map((u) =>
        `<tr><td>${esc(u.prenom)} ${esc(u.nom)}</td><td>${esc(u.email)}</td><td>${esc(ROLES[u.role])}</td><td>${u.actif ? badge('ok', 'Actif') : badge('ko', 'Désactivé')}</td>
        <td class="rowacts"><button class="btn sm" data-act="toggle" data-id="${u.id}" data-actif="${u.actif}">${u.actif ? 'Désactiver' : 'Réactiver'}</button>
        <button class="btn sm" data-act="pwd" data-id="${u.id}">Nouveau mot de passe</button><button class="btn sm danger" data-act="del" data-id="${u.id}">Supprimer</button></td></tr>`).join('')}</tbody></table></div>`;
    });
    $('#list').onclick = run(async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.act === 'toggle') { await api('/users/' + id, { method: 'PUT', json: { actif: b.dataset.actif !== '1' } }); load(); }
      if (b.dataset.act === 'del' && confirm('Supprimer ce compte ?')) { await api('/users/' + id, { method: 'DELETE' }); toast('Compte supprimé'); load(); }
      if (b.dataset.act === 'pwd') {
        const v = await formDialog('Nouveau mot de passe', [{ name: 'password', label: '8 caractères minimum', type: 'password', required: true, full: true }]);
        if (v) { await api('/users/' + id, { method: 'PUT', json: v }); toast('Mot de passe modifié'); }
      }
    });
    $('#add').onclick = run(async () => {
      const etus = await api('/etudiants');
      const v = await formDialog('Créer un compte', [
        { name: 'prenom', label: 'Prénom', required: true }, { name: 'nom', label: 'Nom', required: true },
        { name: 'email', label: 'E-mail', type: 'email', required: true, full: true },
        { name: 'role', label: 'Rôle', type: 'select', options: Object.entries(ROLES), required: true },
        { name: 'password', label: 'Mot de passe (8 min.)', type: 'password', required: true },
        { name: 'etudiant_id', label: 'Étudiant lié (rôle Étudiant uniquement)', type: 'select', options: etus.map((e) => [e.id, `${e.matricule} — ${e.nom} ${e.prenom}`]), nullable: true },
      ]);
      if (v) { await api('/users', { method: 'POST', json: v }); toast('Compte créé'); load(); }
    });
    load();
  };

  /* ---------- Journal ---------- */
  PAGES.journal = async (el) => {
    const rows = await api('/historique?limit=300');
    el.innerHTML = head('Journal des actions') + `<div class="tablewrap"><table class="tbl"><thead><tr><th>Date</th><th>Utilisateur</th><th>Action</th><th>Élément</th><th>Détails</th></tr></thead><tbody>${rows.map((h) =>
      `<tr><td>${dateFr(h.created_at)}</td><td>${esc(h.utilisateur || '—')}</td><td>${esc(h.action.replace(/_/g, ' '))}</td><td>${esc(h.entite)}${h.entite_id ? ' #' + h.entite_id : ''}</td>
      <td class="muted" title="${esc(h.details || '')}">${esc((h.details || '').slice(0, 90))}</td></tr>`).join('')}</tbody></table></div>`;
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
