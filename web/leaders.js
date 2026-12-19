// Facilities Leadership app (/leadership): a private library for sensitive things.
// Only the people in leadership_people (Maxwell, Kenny Holt) can open it; the database checks every read and write.
//   #/lhome        topics (Plumbing issues, ...)
//   #/ltopic/<id>  one topic: notes, plus videos, pictures, PDFs, 3D models, other files and links
// Kept out of the Claude connector and the Claude artifacts on purpose.

const MODEL_VIEWER = 'https://cdn.jsdelivr.net/npm/@google/model-viewer@3.5.0/dist/model-viewer.min.js';
const BUCKET = 'leadership';

export function leaderPages(ctx) {
  const { sb, q, esc, toast, errMsg, askConfirm, askText, pageHead, supabaseUrl, supabaseKey } = ctx;
  const app = document.getElementById('app');

  const ext = (name) => (String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const MODEL_EXT = ['glb', 'gltf'];
  const OTHER_3D = ['obj', 'fbx', 'stl', 'skp', 'dwg', 'dxf', 'usdz', '3ds', 'rvt', 'ifc', '3mf', 'ply'];
  const kindOf = (f) => {
    if (f.kind === 'link') return 'link';
    const e = ext(f.path); const m = f.mime || '';
    if (MODEL_EXT.includes(e)) return 'model';
    if (m.startsWith('video/') || ['mp4', 'mov', 'm4v', 'webm'].includes(e)) return 'video';
    if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].includes(e)) return 'image';
    if (m === 'application/pdf' || e === 'pdf') return 'pdf';
    if (OTHER_3D.includes(e)) return '3d';
    return 'file';
  };
  const ICON = { video: '🎬', image: '🖼️', pdf: '📄', model: '🧊', '3d': '🧊', file: '📎', link: '🔗' };
  const LABEL = { video: 'Video', image: 'Picture', pdf: 'PDF', model: '3D model', '3d': '3D file', file: 'File', link: 'Link' };
  const size = (n) => (!n ? '' : n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
  const when = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  const isOneDrive = (u) => /^https:\/\/([\w-]+\.sharepoint\.com|1drv\.ms|onedrive\.live\.com)\//i.test(u || '');
  const host = (u) => { if (isOneDrive(u)) return 'OneDrive'; try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : '');
  const multiline = (s) => esc(s).replace(/\n/g, '<br>');
  // The free plan takes files up to 50 MB. Bigger videos go on OneDrive and are added as a link.
  const MAX_UPLOAD = 50 * 1024 * 1024;
  // OneDrive embed links, Google Drive and YouTube play right on the page.
  const embedOf = (u) => {
    if (/^https:\/\/[\w-]+\.sharepoint\.com\/[^\s]*\/_layouts\/15\/embed\.aspx\?/i.test(u) || /^https:\/\/onedrive\.live\.com\/embed\?/i.test(u)) return u;
    let m = u.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]{10,})/);
    if (m) return `https://drive.google.com/file/d/${m[1]}/preview`;
    m = u.match(/^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([\w-]{6,})/);
    if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
    return '';
  };

  // ---- Topics ----
  async function renderHome() {
    const [topics, files] = await Promise.all([
      q(sb.from('lead_topics').select('*').order('sort').order('title')),
      q(sb.from('lead_files').select('id, topic_id, kind, path, mime')),
    ]);
    const count = (id) => files.filter((f) => f.topic_id === id);
    const summary = (id) => {
      const fs = count(id); if (!fs.length) return 'Empty';
      const by = {}; fs.forEach((f) => { const k = kindOf(f) === '3d' ? 'model' : kindOf(f); by[k] = (by[k] || 0) + 1; });
      return Object.entries(by).map(([k, n]) => `${ICON[k]} ${n}`).join(' · ');
    };
    app.innerHTML = `${pageHead('Facilities leadership', 'Leadership <span class="accent">library</span>', 'Private: only Maxwell and Kenny can see this. A home for sensitive things like videos, 3D renderings, files and notes.')}
      <div class="ld-grid">${topics.map((t) => `<a class="card ld-topic" href="#/ltopic/${t.id}"><span class="ld-icon">${esc(t.icon || '📁')}</span><span><b>${esc(t.title)}</b><small>${summary(t.id)}</small></span></a>`).join('')}
        <button type="button" class="card ld-topic ld-new" id="ld-new"><span class="ld-icon">＋</span><span><b>New topic</b><small>Like “Roof”, “HVAC” or “Parking lot”</small></span></button></div>`;
    app.querySelector('#ld-new').addEventListener('click', async () => {
      const title = (await askText('New topic', { placeholder: 'What is it about?', required: true, ok: 'Add' }))?.trim();
      if (!title) return;
      try {
        const [row] = await q(sb.from('lead_topics').insert({ title: title.slice(0, 120), sort: (topics.at(-1)?.sort || 0) + 10 }).select('id'));
        location.hash = `#/ltopic/${row.id}`;
      } catch (e) { toast(errMsg(e), true); }
    });
  }

  // ---- One topic ----
  async function renderTopic(id) {
    const [topic] = await q(sb.from('lead_topics').select('*').eq('id', id));
    if (!topic) { app.innerHTML = `${pageHead('Facilities leadership', 'Not found')}<div class="card"><p class="muted">That topic is gone. <a href="#/lhome">Back to the library</a></p></div>`; return; }
    const files = await q(sb.from('lead_files').select('*').eq('topic_id', id).order('created_at', { ascending: false }));
    const paths = files.filter((f) => f.kind === 'file').map((f) => f.path);
    const signed = {};
    if (paths.length) {
      const { data } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3 * 3600);
      (data || []).forEach((d) => { if (d.signedUrl) signed[d.path] = d.signedUrl; });
    }
    const url = (f) => (f.kind === 'link' ? safeUrl(f.url) : signed[f.path] || '');
    const preview = (f) => {
      const k = kindOf(f); const u = url(f);
      if (!u) return `<div class="ld-prev ld-blank">${ICON[k]}</div>`;
      if (k === 'image') return `<button type="button" class="ld-prev" data-open="${f.id}"><img src="${esc(u)}" alt="" loading="lazy"></button>`;
      if (k === 'video') return `<video class="ld-prev" src="${esc(u)}#t=0.1" controls playsinline preload="metadata"></video>`;
      if (k === 'link' && embedOf(u)) return `<iframe class="ld-prev" src="${esc(embedOf(u))}" allow="autoplay; fullscreen" allowfullscreen loading="lazy" referrerpolicy="no-referrer" title="${esc(f.title)}"></iframe>`;
      if (k === 'model') return `<button type="button" class="ld-prev ld-blank" data-open="${f.id}">🧊<small>Tap to spin it</small></button>`;
      return `<a class="ld-prev ld-blank" href="${esc(u)}" target="_blank" rel="noopener">${ICON[k]}${k === 'link' ? `<small>${esc(host(u))}</small>` : ''}</a>`;
    };
    const fileCard = (f) => {
      const k = kindOf(f); const u = url(f);
      return `<li class="card ld-file">${preview(f)}
        <div class="ld-file-txt"><b>${esc(f.title)}</b>${f.note ? `<small>${multiline(f.note)}</small>` : ''}
          <small class="muted">${LABEL[k]}${f.size ? ` · ${size(f.size)}` : ''} · ${esc((f.added_by || '').split(' ')[0])} · ${when(f.created_at)}</small></div>
        <div class="ld-file-btns">${u ? (k === 'link' ? `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">Open</a>`
          : `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener" download="${esc(f.title)}">${k === 'video' || k === 'image' || k === 'pdf' ? 'Open' : 'Download'}</a>`) : ''}
          <button type="button" class="btn small" data-rename="${f.id}">Edit</button>
          <button type="button" class="btn small bad" data-rm="${f.id}" aria-label="Delete ${esc(f.title)}" title="Delete">✕</button></div></li>`;
    };
    app.innerHTML = `<p><a href="#/lhome">← Library</a></p>
      ${pageHead('Facilities leadership', `${esc(topic.icon || '📁')} ${esc(topic.title)}`)}
      <div class="row ld-actions">
        <label class="btn primary ld-upload">⬆ Add videos, pictures or files<input type="file" id="ld-files" multiple hidden></label>
        <button type="button" class="btn" id="ld-link">🔗 Add a link</button>
      </div>
      <p class="muted ld-limit">Files up to 50 MB each. For a bigger video, put it on OneDrive, then tap <b>Add a link</b>.</p>
      <ul class="ld-queue" id="ld-queue"></ul>
      <div class="card ld-notes"><div class="row ld-notes-head"><h3>Notes</h3><button type="button" class="btn small" id="ld-notes-edit">${topic.notes ? 'Edit' : 'Add notes'}</button></div>
        <div id="ld-notes-body">${topic.notes ? `<p>${multiline(topic.notes)}</p>` : '<p class="muted">What’s going on, what was tried, who to call.</p>'}</div></div>
      ${files.length ? `<ul class="ld-files">${files.map(fileCard).join('')}</ul>` : '<div class="card"><p class="muted">Nothing here yet. Add a video, a 3D model, pictures or a link.</p></div>'}
      <p class="ld-foot"><button type="button" class="btn small" id="ld-rename">Rename topic</button> <button type="button" class="btn small bad" id="ld-del">Delete topic</button></p>`;

    // Notes: edit in place.
    app.querySelector('#ld-notes-edit').addEventListener('click', () => {
      const body = app.querySelector('#ld-notes-body');
      body.innerHTML = `<form class="sun-editing" id="ld-notes-form"><textarea name="notes" rows="8" maxlength="20000">${esc(topic.notes || '')}</textarea>
        <div class="row"><button class="btn primary small">Save</button><button type="button" class="btn small" data-cancel>Cancel</button></div></form>`;
      const f = body.querySelector('form'); f.notes.focus();
      f.querySelector('[data-cancel]').addEventListener('click', () => renderTopic(id));
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        try { await q(sb.from('lead_topics').update({ notes: f.notes.value.trim() || null }).eq('id', id)); toast('Saved'); renderTopic(id); } catch (err) { toast(errMsg(err), true); }
      });
    });

    // Upload with a progress bar per file (phones: pick from camera roll or record).
    app.querySelector('#ld-files').addEventListener('change', async (e) => {
      const list = [...e.target.files]; e.target.value = '';
      if (!list.length) return;
      const queue = app.querySelector('#ld-queue');
      let ok = 0;
      for (const file of list) {
        const li = document.createElement('li'); li.className = 'card ld-up';
        li.innerHTML = `<b>${esc(file.name)}</b><small>${size(file.size)}</small><progress max="100" value="0"></progress><small class="ld-up-msg">Uploading…</small>`;
        queue.appendChild(li);
        if (file.size > MAX_UPLOAD) {
          li.classList.add('bad'); li.querySelector('progress').remove();
          li.querySelector('.ld-up-msg').textContent = 'Over 50 MB, too big for the app. Put it on OneDrive, then tap Add a link.';
          continue;
        }
        try {
          const path = `${id}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_').slice(-120)}`;
          await upload(path, file, (p) => { li.querySelector('progress').value = p; });
          await q(sb.from('lead_files').insert({ topic_id: id, kind: 'file', title: file.name.slice(0, 200), path, mime: (file.type || '').slice(0, 120) || null, size: file.size }));
          li.querySelector('.ld-up-msg').textContent = 'Done'; ok++;
        } catch (err) {
          li.classList.add('bad');
          li.querySelector('.ld-up-msg').textContent = errMsg(err);
        }
      }
      if (ok === list.length) renderTopic(id);
      else if (ok) toast(`${ok} of ${list.length} added`, true);
    });

    app.querySelector('#ld-link').addEventListener('click', async () => {
      let u = (await askText('Add a link', { placeholder: 'Paste a link or embed code', required: true, ok: 'Next', message: 'OneDrive: open the video, tap Share, then Copy link. To make it play right here, use ⋯ › Embed and paste that code instead.' }))?.trim();
      // A pasted OneDrive embed code: keep only its address.
      const src = (u || '').match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
      if (src) u = src[1].replace(/&amp;/g, '&');
      if (!u) return;
      if (!/^https:\/\/\S+$/i.test(u)) return toast('Paste a full link that starts with https://', true);
      const title = (await askText('What is it?', { value: host(u), required: true, ok: 'Add' }))?.trim();
      if (!title) return;
      try { await q(sb.from('lead_files').insert({ topic_id: id, kind: 'link', title: title.slice(0, 200), url: u.slice(0, 2000) })); renderTopic(id); } catch (err) { toast(errMsg(err), true); }
    });

    app.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
      const f = files.find((x) => String(x.id) === b.dataset.open);
      openViewer(f, url(f));
    }));
    app.querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', async () => {
      const f = files.find((x) => String(x.id) === b.dataset.rename);
      const title = (await askText('Name', { value: f.title, required: true }))?.trim();
      if (!title) return;
      const note = await askText('Note (optional)', { value: f.note || '', placeholder: 'Where, when, what it shows' });
      if (note === null || note === undefined) return;
      try { await q(sb.from('lead_files').update({ title: title.slice(0, 200), note: String(note).trim().slice(0, 2000) || null }).eq('id', f.id)); renderTopic(id); } catch (err) { toast(errMsg(err), true); }
    }));
    app.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
      const f = files.find((x) => String(x.id) === b.dataset.rm);
      if (!(await askConfirm(`Delete “${f.title}”?`, { message: f.kind === 'file' ? 'The file is deleted for good.' : 'The link is taken off.', ok: 'Delete', danger: true }))) return;
      try {
        if (f.kind === 'file') { const { error } = await sb.storage.from(BUCKET).remove([f.path]); if (error) throw error; }
        await q(sb.from('lead_files').delete().eq('id', f.id));
        renderTopic(id);
      } catch (err) { toast(errMsg(err), true); }
    }));
    app.querySelector('#ld-rename').addEventListener('click', async () => {
      const title = (await askText('Rename topic', { value: topic.title, required: true }))?.trim();
      if (!title) return;
      try { await q(sb.from('lead_topics').update({ title: title.slice(0, 120) }).eq('id', id)); renderTopic(id); } catch (err) { toast(errMsg(err), true); }
    });
    app.querySelector('#ld-del').addEventListener('click', async () => {
      if (!(await askConfirm(`Delete “${topic.title}”?`, { message: files.length ? `Everything in it (${files.length}) is deleted for good.` : 'It’s empty.', ok: 'Delete', danger: true }))) return;
      try {
        if (paths.length) { const { error } = await sb.storage.from(BUCKET).remove(paths); if (error) throw error; }
        await q(sb.from('lead_topics').delete().eq('id', id));
        location.hash = '#/lhome';
      } catch (err) { toast(errMsg(err), true); }
    });
  }

  // Straight to Storage with progress (the regular client call has no progress).
  async function upload(path, file, onProgress) {
    const { data } = await sb.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) throw new Error('Sign in again, then try.');
    await new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('POST', `${supabaseUrl}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`);
      x.setRequestHeader('Authorization', `Bearer ${token}`);
      x.setRequestHeader('apikey', supabaseKey);
      x.setRequestHeader('x-upsert', 'false');
      x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
      x.onload = () => {
        if (x.status < 300) return resolve();
        let msg = ''; try { msg = JSON.parse(x.responseText).message || ''; } catch { /* plain text */ }
        reject(new Error(x.status === 413 || /size|large/i.test(msg) ? 'Too big to upload here. Put it on OneDrive and add it as a link.' : msg || `Upload failed (${x.status})`));
      };
      x.onerror = () => reject(new Error('Lost connection. Try again.'));
      x.send(file);
    });
  }

  // Full-screen look: pictures, and 3D models you can spin.
  let mvLoad = null;
  function openViewer(f, u) {
    const back = document.createElement('div');
    back.className = 'ld-viewer';
    const k = kindOf(f);
    back.innerHTML = `<div class="ld-viewer-bar"><b>${esc(f.title)}</b><a class="btn small" href="${esc(u)}" target="_blank" rel="noopener" download="${esc(f.title)}">Download</a><button type="button" class="btn small" data-x>Close</button></div>
      <div class="ld-viewer-body">${k === 'image' ? `<img src="${esc(u)}" alt="">` : '<p class="muted">Loading the 3D viewer…</p>'}</div>`;
    document.body.appendChild(back);
    const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    back.querySelector('[data-x]').addEventListener('click', close);
    if (k === 'model') {
      mvLoad = mvLoad || new Promise((res, rej) => { const s = document.createElement('script'); s.type = 'module'; s.src = MODEL_VIEWER; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
      mvLoad.then(() => {
        const body = back.querySelector('.ld-viewer-body');
        body.innerHTML = '<model-viewer camera-controls touch-action="pan-y" auto-rotate shadow-intensity="1" ar></model-viewer><p class="ld-viewer-help">Drag to spin. Pinch or scroll to zoom.</p>';
        const mv = body.querySelector('model-viewer');
        mv.addEventListener('error', () => { body.innerHTML = '<p class="muted">This 3D file wouldn’t open here. Use Download instead.</p>'; });
        mv.src = u;
      }).catch(() => { back.querySelector('.ld-viewer-body').innerHTML = '<p class="muted">The 3D viewer didn’t load. Use Download instead.</p>'; mvLoad = null; });
    }
  }

  return { renderHome, renderTopic };
}
