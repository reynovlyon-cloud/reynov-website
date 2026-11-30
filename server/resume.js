// Résumé du matin : un e-mail envoyé à REYNOV (GMAIL_USER) et à personne d'autre, du lundi au samedi à 7 h 30, heure de Paris.
// Il reprend le « programme du jour » du CRM (mêmes calculs, rien d'inventé) et ajoute les demandes reçues depuis le dernier résumé
// (le lundi : depuis le samedi) et, jusqu'à la fin de l'offre, le compteur de demandes Black Friday.
// Rien n'est envoyé en mode test. Désactivable avec la variable RESUME_MATIN=0.
const fs = require('fs');
const path = require('path');

const TZ = 'Europe/Paris';
const HEURE = '07:30', HEURE_MAX = '12:00';          // envoi à 7 h 30 ; rattrapage jusqu'à midi si le serveur redémarrait à ce moment-là
const BF_DEBUT = Date.parse('2026-11-24T00:00:00+01:00'), BF_FIN = Date.parse('2026-12-05T19:00:00+01:00');

function create({ db, dailyProgram, sendEmail, gmailUser, host, testMode, dataDir, enabled }) {
  const fichier = path.join(dataDir, 'resume-matin.json');      // { last_day, last_sent_at } : un seul résumé par jour, même après un redémarrage
  const lire = () => { try { return JSON.parse(fs.readFileSync(fichier, 'utf8')); } catch (e) { return {}; } };
  const ecrire = (o) => { try { fs.writeFileSync(fichier, JSON.stringify(o)); } catch (e) { console.error('Résumé du matin : écriture impossible', e.message); } };
  const jourParis = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: TZ });
  const heureParis = (d) => new Date(d).toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  const jourSemaine = (d) => new Date(d).toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short' });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const nom = (l) => [l.prenom, l.nom].filter(Boolean).join(' ') || l.email || 'Client';
  const crm = 'https://' + host + '/admin/crm.html';
  const pl = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);

  function donnees(now) {
    const prog = dailyProgram(null);
    const dernier = lire().last_sent_at ? Date.parse(lire().last_sent_at) : now - 24 * 3600e3;
    const depuis = Math.min(dernier, now - 24 * 3600e3);
    const nouvelles = db.allLeads().filter((l) => Date.parse(l.created_at) >= depuis)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((l) => ({ id: l.id, nom: nom(l), tel: l.tel || '', resume: (l.triage && l.triage.summary) || (l.form && l.form.prestation) || l.sujet || '',
        canal: (l.attr && (l.attr.first_canal || l.attr.visit_canal)) || '', bf: /black friday/i.test((l.form && l.form.prestation) || '') }));
    const bf = now < BF_FIN ? db.allLeads().filter((l) => Date.parse(l.created_at) >= BF_DEBUT && /black friday/i.test((l.form && l.form.prestation) || '')).length : null;
    return { prog, nouvelles, depuis, bf };
  }

  function sujet(d) {
    const p = d.prog, morceaux = [];
    morceaux.push(d.nouvelles.length ? pl(d.nouvelles.length, 'nouvelle demande', 'nouvelles demandes') : 'aucune nouvelle demande');
    if (p.events.length) morceaux.push(pl(p.events.length, 'rendez-vous', 'rendez-vous'));
    if (p.relances_total) morceaux.push(pl(p.relances_total, 'relance', 'relances'));
    const jour = new Date().toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
    return 'Résumé du ' + jour + ' : ' + morceaux.join(', ');
  }

  function html(now) {
    now = now || Date.now();
    const d = donnees(now), p = d.prog;
    const T = (s) => '<h2 style="margin:28px 0 10px;font:700 17px/1.3 Arial,Helvetica,sans-serif;color:#0b0d10">' + s + '</h2>';
    const ligne = (titre, detail, droite) => '<tr><td style="padding:10px 0;border-top:1px solid #e3e7ee;font:15px/1.45 Arial,Helvetica,sans-serif;color:#0b0d10"><b>' + titre + '</b>' +
      (detail ? '<br><span style="color:#5b6470">' + detail + '</span>' : '') + '</td><td style="padding:10px 0 10px 12px;border-top:1px solid #e3e7ee;text-align:right;white-space:nowrap;font:14px Arial,Helvetica,sans-serif;color:#0b0d10">' + (droite || '') + '</td></tr>';
    const tableau = (lignes) => '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">' + lignes.join('') + '</table>';
    const tel = (t) => t ? '<a href="tel:' + esc(t.replace(/[^\d+]/g, '')) + '" style="color:#0a66e0;text-decoration:none">' + esc(t) + '</a>' : '';
    const vide = (s) => '<p style="margin:0;font:15px/1.5 Arial,Helvetica,sans-serif;color:#5b6470">' + s + '</p>';
    const parts = [];
    const jour = new Date(now).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
    parts.push('<p style="margin:0 0 6px;font:15px/1.5 Arial,Helvetica,sans-serif;color:#5b6470">Bonjour, nous sommes ' + esc(jour) + '.</p>');

    parts.push(T('Au planning aujourd’hui'));
    parts.push(p.events.length ? tableau(p.events.map((e) => ligne(esc(e.title), [e.client && esc(e.client), e.location && esc(e.location)].filter(Boolean).join(' · '), e.time ? esc(e.time) : 'journée')))
      : vide('Aucun rendez-vous aujourd’hui.' + (p.tomorrow ? ' Demain : ' + pl(p.tomorrow, 'rendez-vous', 'rendez-vous') + '.' : '')));
    if (p.events.length && p.tomorrow) parts.push(vide('Demain : ' + pl(p.tomorrow, 'rendez-vous', 'rendez-vous') + '.'));

    const depuisTxt = new Date(d.depuis).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }) + ' à ' + heureParis(d.depuis).replace(':', ' h ');
    parts.push(T('Nouvelles demandes'));
    parts.push(d.nouvelles.length ? tableau(d.nouvelles.map((n) => ligne(esc(n.nom) + (n.bf ? ' · Black Friday' : ''), [esc(n.resume), n.canal && 'venu par : ' + esc(n.canal)].filter(Boolean).join(' · '), tel(n.tel))))
      : vide('Aucune nouvelle demande depuis ' + esc(depuisTxt) + '.'));

    const dejaVues = new Set(d.nouvelles.map((n) => n.id));                     // une nouvelle demande n'apparaît qu'une fois, dans « Nouvelles demandes »
    const aRappeler = p.to_call.filter((c) => !dejaVues.has(c.id));
    if (aRappeler.length) { parts.push(T('À rappeler en priorité')); parts.push(tableau(aRappeler.map((c) => ligne(esc(c.name) + (c.urgent ? ' · urgent' : ''), esc(c.summary), tel(c.tel))))); }
    if (p.waiting_total) { parts.push(T('Clients qui attendent votre réponse')); parts.push(tableau(p.waiting.map((w) => ligne(esc(w.name), esc(w.summary), 'depuis ' + pl(w.days, 'jour', 'jours'))))); }
    if (p.relances_total) { parts.push(T('Relances à faire')); parts.push(tableau(p.relances.map((r) => ligne(esc(r.name), (r.quote ? 'devis n° ' + esc(r.quote) + ' · ' : '') + 'relance n° ' + r.level, tel(r.tel))))); parts.push(vide('Les messages sont prêts dans le CRM : rien ne part sans votre clic.')); }
    if (p.quotes_follow.length) { parts.push(T('Devis envoyés sans réponse')); parts.push(tableau(p.quotes_follow.slice(0, 8).map((q) => ligne('Devis n° ' + esc(q.number) + ' · ' + esc(q.client), 'envoyé il y a ' + pl(q.days, 'jour', 'jours'), q.ttc != null ? esc(Number(q.ttc).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + ' € TTC' : '')))); }
    if (p.prospects_total) { parts.push(T('Prospects à rappeler')); parts.push(tableau(p.prospects.map((x) => ligne(esc(x.name), [x.city && esc(x.city), x.action && esc(x.action)].filter(Boolean).join(' · '), tel(x.tel))))); }
    const divers = [];
    if (p.quotes_draft) divers.push(pl(p.quotes_draft, 'devis en brouillon à terminer', 'devis en brouillon à terminer') + '.');
    if (p.posts_today.length) divers.push(pl(p.posts_today.length, 'publication à mettre en ligne', 'publications à mettre en ligne') + ' aujourd’hui.');
    if (p.posts_to_validate) divers.push(pl(p.posts_to_validate, 'publication à valider', 'publications à valider') + '.');
    if (d.bf != null) divers.push('Offre Black Friday : ' + pl(d.bf, 'demande reçue', 'demandes reçues') + ' depuis le 24 novembre. Fin le samedi 5 décembre à 19 h.');
    if (divers.length) { parts.push(T('À noter')); parts.push(divers.map((x) => vide(esc(x))).join('')); }

    parts.push('<p style="margin:32px 0 0"><a href="' + crm + '" style="display:inline-block;background:#0a66e0;color:#ffffff;text-decoration:none;font:700 15px Arial,Helvetica,sans-serif;padding:13px 22px;border-radius:10px">Ouvrir le CRM</a></p>');
    parts.push('<p style="margin:24px 0 0;font:12px/1.5 Arial,Helvetica,sans-serif;color:#8a929c">Résumé automatique du CRM REYNOV, du lundi au samedi à 7 h 30. Il n’est envoyé qu’à cette adresse.</p>');
    return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + esc(sujet(d)) + '</title></head>' +
      '<body style="margin:0;background:#f5f7fa"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f7fa"><tr><td align="center" style="padding:20px 12px">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#ffffff;border-radius:14px"><tr><td style="background:#0b0d10;border-radius:14px 14px 0 0;padding:18px 24px;font:800 18px Arial,Helvetica,sans-serif;letter-spacing:.06em;color:#ffffff">REYNOV · Résumé du matin</td></tr>' +
      '<tr><td style="padding:22px 24px 28px">' + parts.join('') + '</td></tr></table></td></tr></table></body></html>';
  }

  async function envoyer({ force = false } = {}) {
    const now = Date.now();
    if (!gmailUser) throw new Error('Gmail non configuré sur le serveur');
    const d = donnees(now), page = html(now);
    if (testMode) { console.log('Résumé du matin (mode test, non envoyé) :', sujet(d)); return { sent: false, test: true, subject: sujet(d) }; }
    await sendEmail({ from: `"REYNOV" <${gmailUser}>`, to: gmailUser, subject: sujet(d), html: page, origin: 'resume' });
    if (!force) ecrire({ last_day: jourParis(now), last_sent_at: new Date(now).toISOString() });
    console.log('Résumé du matin envoyé :', sujet(d));
    return { sent: true, subject: sujet(d) };
  }

  let enCours = false;
  async function tick() {
    if (enCours || !enabled || testMode || !gmailUser) return;
    const now = Date.now(), hm = heureParis(now);
    const s = lire();
    if (jourSemaine(now) === 'Sun' || hm < HEURE || hm >= HEURE_MAX || s.last_day === jourParis(now)) return;
    if (s.last_error_at && now - Date.parse(s.last_error_at) < 15 * 60000) return;      // après un échec, nouvel essai 15 minutes plus tard
    enCours = true;
    try { await envoyer(); } catch (e) { console.error('Résumé du matin non envoyé :', e.message); ecrire({ ...lire(), last_error: e.message, last_error_at: new Date().toISOString() }); }
    finally { enCours = false; }
  }
  function start() { if (!enabled || testMode) return; setTimeout(tick, 20000).unref(); setInterval(tick, 60000).unref(); }
  function statut() { const s = lire(); return { enabled: !!enabled && !testMode && !!gmailUser, heure: HEURE, jours: 'du lundi au samedi', to: gmailUser || null, last_day: s.last_day || null, last_sent_at: s.last_sent_at || null, last_error: s.last_error || null }; }
  return { start, html, envoyer, statut };
}

module.exports = { create };
