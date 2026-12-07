// Maizer social planner – team page.
// Data: Supabase project maizer-social (config/supabase.toml). The publishable key below is public by design:
// without a login it can read nothing (row level security, see supabase/001_team_page.sql).
const CFG = {
  url: 'https://gnccjmcxrcajauruthtx.supabase.co',
  key: 'sb_publishable_6oKziiPm9kNA9dBN9X6vAA_q3cMekPt',
};
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname) || location.protocol === 'file:';
const DEMO = LOCAL && !!window.DEMO_DATA;   // web/demo.html on this Mac only (scripts/sync.py demo)
const TZ = 'Europe/Paris';
const BUCKET = 'post-images';

const S = { me: null, posts: [], schedule: [], comments: [], competitors: [], team: [], publisher: null,
            month: null, view: 'calendar', open: null, capTab: 'facebook', urls: {} };
let sb = null;

const $ = (sel) => document.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const STATUS = { draft: 'Draft', ready: 'Ready for review', changes_requested: 'Changes asked', approved: 'Approved', posted: 'Posted' };
const DIV = { agri: 'Agriculture', vet: 'Veterinary', both: 'Both' };
const ROLE_CAN_COMMENT = ['admin', 'editor'];

function parisToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function ymd(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function fmtDay(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtTime(iso) {
  return iso ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '';
}
function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), err ? 7000 : 3500);
}

// ------------------------------------------------------------------ data
async function loadAll() {
  if (DEMO) {
    if (!S.me) Object.assign(S, structuredClone(window.DEMO_DATA));
    return;
  }
  const q = await Promise.all([
    sb.from('posts').select('*').order('date'),
    sb.from('schedule').select('*').order('publish_at'),
    sb.from('comments').select('*').order('created_at'),
    sb.from('competitors').select('*'),
    sb.from('team').select('*').order('created_at'),
    sb.from('publisher').select('*').maybeSingle(),
  ]);
  const bad = q.find((r) => r.error);
  if (bad) throw bad.error;
  [S.posts, S.schedule, S.comments, S.competitors, S.team] = q.slice(0, 5).map((r) => r.data || []);
  S.publisher = q[5].data;
  const uid = (await sb.auth.getUser()).data.user?.id;
  const row = S.team.find((t) => t.user_id === uid);
  S.me = row ? { id: uid, email: row.email, role: row.role } : null;
  await signImages();
}

async function signImages() {
  const paths = S.posts.flatMap((p) => [p.image_path]).filter((p) => p && !S.urls[p]);
  if (!paths.length) return;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
  if (error) return;
  for (const r of data || []) if (r.signedUrl) S.urls[r.path] = r.signedUrl;
}

// ------------------------------------------------------------------ render: shell
function renderShell() {
  $('#me').textContent = S.me ? `${S.me.email} · ${S.me.role}` : '';
  const pill = $('#job-pill');
  const last = S.publisher?.last_run;
  if (!last) { pill.textContent = 'Mac job: no news yet'; pill.className = 'pill'; }
  else {
    const min = Math.round((Date.now() - new Date(last).getTime()) / 60000);
    pill.textContent = `Mac job: ${min < 1 ? 'just now' : min + ' min ago'}`;
    pill.className = 'pill ' + (min <= 20 ? 'ok' : 'bad');
    pill.title = (min <= 20 ? 'The Mac publisher is running. ' : 'The Mac seems off or asleep: Instagram posts wait. ') + (S.publisher.note || '');
  }
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === S.view));
  for (const v of ['calendar', 'list', 'competitors', 'team']) $(`#view-${v}`).hidden = v !== S.view;
  ({ calendar: renderCalendar, list: renderList, competitors: renderCompetitors, team: renderTeam })[S.view]();
}

function chip(p) {
  return `<button class="chip ${esc(p.division)}" data-post="${esc(p.id)}">
    <span class="t">${esc(p.headline || p.topic || p.id)}</span>
    <span class="m">${esc(p.time || '')} <span class="status ${esc(p.status)}">${esc(STATUS[p.status] || p.status)}</span></span>
  </button>`;
}

// ------------------------------------------------------------------ calendar
function renderCalendar() {
  const first = S.month;
  $('#month-title').textContent = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));     // Monday before the 1st
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const end = new Date(last); end.setDate(last.getDate() + (7 - ((last.getDay() + 6) % 7) - 1));
  const byDay = {};
  for (const p of S.posts) (byDay[p.date] ||= []).push(p);
  const today = parisToday();
  let html = '';
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const key = ymd(d);
    const posts = (byDay[key] || []).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const cls = ['day', d.getMonth() !== first.getMonth() ? 'other' : '', key === today ? 'today' : '', posts.length ? '' : 'empty'].join(' ');
    html += `<div class="${cls}"><span class="day-num">${d.getDate()}</span>${posts.map(chip).join('')}</div>`;
  }
  $('#month-grid').innerHTML = html;
}

// ------------------------------------------------------------------ list
function renderList() {
  const only = $('#list-upcoming').checked;
  const today = parisToday();
  const rows = S.posts.filter((p) => !only || p.date >= today);
  $('#list-body').innerHTML = rows.length ? rows.map((p) => `
    <tr class="click" data-post="${esc(p.id)}">
      <td>${esc(fmtDay(p.date))}</td><td>${esc(p.time || '')}</td><td>${esc(DIV[p.division] || p.division)}</td>
      <td><b>${esc(p.headline || p.topic)}</b><div class="muted">${esc(p.world_day || p.topic || '')}</div></td>
      <td>${p.image_path ? 'yes' : '<span class="muted">not yet</span>'}</td>
      <td><span class="status ${esc(p.status)}">${esc(STATUS[p.status] || p.status)}</span></td>
    </tr>`).join('') : `<tr><td colspan="6" class="muted">No posts${only ? ' from today on' : ''} yet.</td></tr>`;
}

// ------------------------------------------------------------------ competitors
function renderCompetitors() {
  const rows = [...S.competitors].sort((a, b) => (b.followers || 0) - (a.followers || 0) || a.name.localeCompare(b.name));
  const checked = rows.map((r) => r.checked).filter(Boolean).sort().pop();
  $('#comp-note').textContent = checked ? `Instagram numbers from ${checked} (official Meta API)` : '';
  const link = (u, t) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>` : '');
  $('#comp-body').innerHTML = rows.map((c) => `
    <tr><td><b>${esc(c.name)}</b><div class="muted">${esc(c.why || '')}</div></td>
      <td>${esc(DIV[c.division] || c.division || '')}</td><td>${esc(c.country || '')}</td><td>${esc(c.size || '')}</td>
      <td class="num">${c.followers != null ? Number(c.followers).toLocaleString('en-GB') : '<span class="muted">–</span>'}</td>
      <td class="num">${c.posts_per_week ?? '<span class="muted">–</span>'}</td>
      <td class="num">${c.avg_likes ?? '<span class="muted">–</span>'}</td>
      <td>${[link(c.website, 'Web'), link(c.facebook, 'Facebook'), link(c.instagram, 'Instagram')].filter(Boolean).join(' · ')}</td></tr>`).join('');
}

// ------------------------------------------------------------------ team
function renderTeam() {
  const admin = S.me?.role === 'admin';
  $('#team-body').innerHTML = S.team.map((t) => `
    <tr><td>${esc(t.email)}${t.user_id === S.me?.id ? ' <span class="badge">you</span>' : ''}</td>
      <td>${admin ? `<select data-role="${esc(t.user_id)}">${['admin', 'editor', 'viewer'].map((r) =>
        `<option ${r === t.role ? 'selected' : ''}>${r}</option>`).join('')}</select>` : esc(t.role)}</td>
      <td>${esc(fmtTime(t.created_at))}</td></tr>`).join('');
}

// ------------------------------------------------------------------ post drawer
function openPost(id, tab = 'facebook') {
  S.open = id; S.capTab = tab;
  history.replaceState(null, '', `#post=${encodeURIComponent(id)}`);   // a link to this post can be shared
  renderDrawer();
  $('#drawer').hidden = false;
}
function closeDrawer() {
  $('#drawer').hidden = true; S.open = null;
  history.replaceState(null, '', `#view=${S.view}&month=${ymd(S.month).slice(0, 7)}`);
}

// links: #post=<id>[&tab=instagram]  |  #view=list|calendar|competitors|team  |  #month=2026-11
function applyHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('view')) S.view = h.get('view');
  if (h.get('month')) { const [y, m] = h.get('month').split('-').map(Number); if (y && m) S.month = new Date(y, m - 1, 1); }
  const id = h.get('post');
  const p = id && S.posts.find((x) => x.id === id);
  if (p) {
    const [y, m] = p.date.split('-').map(Number);
    S.month = new Date(y, m - 1, 1); S.view = 'calendar';
    renderShell(); openPost(id, h.get('tab') || 'facebook');
  } else renderShell();
}

function renderDrawer() {
  const p = S.posts.find((x) => x.id === S.open);
  if (!p) return closeDrawer();
  const role = S.me?.role;
  const sched = S.schedule.filter((r) => r.post_id === p.id);
  const comments = S.comments.filter((c) => c.post_id === p.id);
  const url = p.image_path && S.urls[p.image_path];
  const cap = S.capTab === 'facebook' ? p.caption_facebook : p.caption_instagram;
  const fbStill = p.status !== 'approved' && sched.some((r) => r.platform === 'facebook' && r.status === 'scheduled');
  const can = {
    approve: role === 'admin' && ['ready', 'changes_requested'].includes(p.status),
    changes: role === 'admin' && ['ready', 'approved'].includes(p.status),
    undo: role === 'admin' && p.status === 'approved',
    comment: ROLE_CAN_COMMENT.includes(role),
  };
  $('#drawer-body').innerHTML = `
    <div class="d-meta">
      <span>${esc(fmtDay(p.date))} · ${esc(p.time || '')} French time</span>
      <span class="badge">${esc(DIV[p.division] || p.division)}</span>
      <span class="badge">${esc(p.type || '')}</span>
      <span class="status ${esc(p.status)}">${esc(STATUS[p.status] || p.status)}</span>
    </div>
    <h2 class="d-title">${esc(p.headline || p.topic)}</h2>
    <p class="d-topic">${esc([p.world_day, p.topic].filter(Boolean).join(' · '))}</p>
    <div class="d-grid">
      <div>
        ${url ? `<img class="d-pic" src="${esc(url)}" alt="${esc(p.alt_text || '')}">`
              : `<div class="d-pic">No picture yet.<br>Idea: ${esc(p.picture_idea || '–')}</div>`}
      </div>
      <div>
        <div class="seg" role="tablist">
          <button data-cap="facebook" class="${S.capTab === 'facebook' ? 'on' : ''}">Facebook</button>
          <button data-cap="instagram" class="${S.capTab === 'instagram' ? 'on' : ''}">Instagram</button>
        </div>
        <div class="caption">${esc(cap || '(no text yet)')}</div>
      </div>
    </div>
    ${p.approved_by ? `<p class="muted">Approved by ${esc(p.approved_by)}${p.approved_at ? ' · ' + esc(fmtTime(p.approved_at)) : ''}</p>` : ''}
    ${fbStill ? `<div class="warn">Approval was taken back, but Facebook still has this post scheduled. Ask Claude to cancel it.</div>` : ''}
    <div class="d-section"><h3>Details</h3><dl class="kv">
      <dt>Link</dt><dd>${safeUrl(p.link) ? `<a href="${esc(p.link)}" target="_blank" rel="noopener">${esc(p.link)}</a>` : '–'}</dd>
      <dt>Alt text</dt><dd>${esc(p.alt_text || '–')}</dd>
      <dt>Sources</dt><dd>${(p.sources || []).map((s) => safeUrl(s) ? `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(s)}</a>` : esc(s)).join('<br>') || '–'}</dd>
      ${p.notes ? `<dt>Notes</dt><dd>${esc(p.notes)}</dd>` : ''}
    </dl></div>
    <div class="d-section"><h3>Schedule</h3>${sched.length ? `<table class="table"><thead><tr><th>Platform</th><th>Account</th><th>Time</th><th>Status</th></tr></thead><tbody>
      ${sched.map((r) => `<tr><td>${esc(r.platform)}</td><td>${esc(r.account)}</td><td>${esc(fmtTime(r.publish_at))}</td>
        <td>${esc(r.status)}${safeUrl(r.permalink) ? ` · <a href="${esc(r.permalink)}" target="_blank" rel="noopener">open</a>` : ''}${r.error ? `<div class="error">${esc(r.error)}</div>` : ''}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">Not scheduled yet. After approval, Claude schedules it (Facebook at Meta, Instagram by the Mac job).</p>'}</div>
    <div class="d-section"><h3>Comments</h3><div class="comments">
      ${comments.map((c) => `<div class="comment"><div class="by">${esc(c.author_email || '?')} · ${esc(fmtTime(c.created_at))}</div>${esc(c.body)}</div>`).join('') || '<p class="muted">No comments yet.</p>'}
    </div>
    ${can.comment ? `<form class="comment-form" id="comment-form"><textarea id="comment-text" placeholder="Write a comment for the team or for Claude (for example what to change)"></textarea>
      <div><button class="btn" type="submit">Add comment</button></div></form>` : ''}</div>
    ${can.approve || can.changes || can.undo ? `<div class="actions">
      ${can.approve ? `<button class="btn btn-approve" data-act="approved">Approve</button>` : ''}
      ${can.changes ? `<button class="btn btn-changes" data-act="changes_requested">Ask for changes</button>` : ''}
      ${can.undo ? `<button class="btn" data-act="ready">Undo approval</button>` : ''}
      <span class="note">${!p.image_path && can.approve ? 'No picture yet: scheduling waits for it. ' : ''}${can.changes ? '“Ask for changes” needs a comment.' : ''}</span>
    </div>` : ''}`;
}

async function setStatus(status) {
  const p = S.posts.find((x) => x.id === S.open);
  const text = $('#comment-text')?.value.trim();
  if (status === 'changes_requested' && !text) return toast('Write in the comment box what should change, then click again.', true);
  if (DEMO) {
    if (text) S.comments.push({ post_id: p.id, author_email: S.me.email, body: text, created_at: new Date().toISOString() });
    Object.assign(p, { status, approved_by: status === 'approved' ? `${S.me.email} (team page)` : null,
                       approved_at: status === 'approved' ? new Date().toISOString() : null });
    renderDrawer(); renderShell();
    return toast(`Demo: “${STATUS[status]}” shown, nothing saved.`);
  }
  if (text) {
    const c = await sb.from('comments').insert({ post_id: p.id, body: text });
    if (c.error) return toast(c.error.message, true);
  }
  const { data, error } = await sb.from('posts').update({ status }).eq('id', p.id).select('id,status');
  if (error || !data?.length) return toast(error?.message || 'Not saved (only an admin can do this).', true);
  toast(status === 'approved' ? 'Approved. The Mac takes it within 5 minutes.' : `Saved: ${STATUS[status]}.`);
  await refresh();
}

async function addComment(e) {
  e.preventDefault();
  const text = $('#comment-text').value.trim();
  if (!text) return;
  if (DEMO) {
    S.comments.push({ post_id: S.open, author_email: S.me.email, body: text, created_at: new Date().toISOString() });
    renderDrawer(); return toast('Demo: comment shown, nothing saved.');
  }
  const { error } = await sb.from('comments').insert({ post_id: S.open, body: text });
  if (error) return toast(error.message, true);
  toast('Comment added.');
  await refresh();
}

async function setRole(userId, role) {
  if (DEMO) { S.team.find((t) => t.user_id === userId).role = role; return toast('Demo: role shown, nothing saved.'); }
  const { data, error } = await sb.from('team').update({ role }).eq('user_id', userId).select('user_id');
  if (error || !data?.length) { toast(error?.message || 'Not saved.', true); }
  else toast('Role saved.');
  await refresh();
}

// ------------------------------------------------------------------ start
async function refresh() {
  try {
    await loadAll();
    if (!S.me) {
      $('#app').hidden = true; $('#login').hidden = false;
      $('#login-error').textContent = 'This login is not in the team list. Ask the admin.'; $('#login-error').hidden = false;
      return;
    }
    renderShell();
    if (S.open) renderDrawer();
  } catch (err) {
    toast('Could not load: ' + (err.message || err), true);
  }
}

async function showApp() {
  $('#login').hidden = true; $('#app').hidden = false;
  await refresh();
  if (S.me) applyHash();
}

function wire() {
  $('#tabs').addEventListener('click', (e) => {
    const v = e.target.dataset.view;
    if (v) { S.view = v; history.replaceState(null, '', `#view=${v}`); renderShell(); }
  });
  $('#prev-month').onclick = () => { S.month = new Date(S.month.getFullYear(), S.month.getMonth() - 1, 1); renderCalendar(); };
  $('#next-month').onclick = () => { S.month = new Date(S.month.getFullYear(), S.month.getMonth() + 1, 1); renderCalendar(); };
  $('#today').onclick = () => { const t = new Date(); S.month = new Date(t.getFullYear(), t.getMonth(), 1); renderCalendar(); };
  $('#list-upcoming').onchange = renderList;
  document.body.addEventListener('click', (e) => {
    const post = e.target.closest('[data-post]');
    if (post) return openPost(post.dataset.post);
    const cap = e.target.closest('[data-cap]');
    if (cap) { S.capTab = cap.dataset.cap; return renderDrawer(); }
    const act = e.target.closest('[data-act]');
    if (act) return setStatus(act.dataset.act);
  });
  document.body.addEventListener('submit', (e) => { if (e.target.id === 'comment-form') addComment(e); });
  document.body.addEventListener('change', (e) => { if (e.target.dataset.role) setRole(e.target.dataset.role, e.target.value); });
  $('#drawer').addEventListener('click', (e) => { if (e.target.id === 'drawer') closeDrawer(); });
  $('#drawer-close').onclick = closeDrawer;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#login-error').hidden = true;
    const { error } = await sb.auth.signInWithPassword({ email: $('#login-email').value.trim(), password: $('#login-password').value });
    if (error) { $('#login-error').textContent = error.message; $('#login-error').hidden = false; return; }
    $('#login-password').value = '';
    showApp();
  });
  $('#signout').onclick = async () => { if (!DEMO) await sb.auth.signOut(); location.reload(); };
  setInterval(() => { if (!$('#app').hidden && !document.hidden) refresh(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden) refresh(); });
}

async function main() {
  const t = new Date(); S.month = new Date(t.getFullYear(), t.getMonth(), 1);
  wire();
  if (DEMO) { $('#demo-banner').hidden = false; return showApp(); }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  sb = createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  if (data.session) showApp(); else $('#login').hidden = false;
}

main().catch((e) => { document.body.insertAdjacentHTML('afterbegin', `<p class="error" style="padding:20px">Page error: ${esc(e.message)}</p>`); });
