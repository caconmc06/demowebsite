const navItems = [
  ['dashboard','Dashboard','D'], ['html','HTML Composer','H'], ['amp','AMP Composer','A'],
  ['smtp','SMTP Accounts','S'], ['templates','Templates','T'], ['history','Email History','E'],
  ['queue','Queue Manager','Q'], ['settings','Settings','G'], ['about','About','?']
];

const defaultHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body>
  <table role="presentation" width="100%" style="max-width:600px;margin:auto">
    <tr><td style="padding:32px;font-family:Arial,sans-serif">
      <h1 style="color:#0f172a">MAILFORGE STUDIO</h1>
      <p>Compose and deliver email from the HTML engine.</p>
      <a href="https://example.com" style="display:inline-block;padding:12px 18px;background:#38bdf8;color:#07111f;text-decoration:none;border-radius:6px">Open website</a>
    </td></tr>
  </table>
</body>
</html>`;
const defaultCss = 'body { margin: 0; background: #f1f5f9; }';
const defaultAmp = `<!doctype html>
<html amp4email>
<head>
  <meta charset="utf-8">
  <script async src="https://cdn.ampproject.org/v0.js"></script>
  <style amp4email-boilerplate>body{visibility:hidden}</style>
  <style amp-custom>
  body { font-family: Arial, sans-serif; }
  </style>
</head>
<body><h1>MAILFORGE STUDIO</h1></body>
</html>`;

const state = {
  page: 'dashboard',
  engine: 'html',
  html: defaultHtml,
  css: defaultCss,
  amp: defaultAmp,
  ampCss: '',
  composer: { senderName:'', senderEmail:'', recipients:'', cc:'', bcc:'', replyTo:'', subject:'' },
  attachments: [],
  preview: 'desktop',
  darkPreview: false,
  tab: 'html',
  profiles: [],
  history: [],
  templates: [],
  queue: [],
  settings: {},
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[char]));
}

function notify(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => { toast.hidden = true; }, 5000);
}

async function api(action, data = {}) {
  const url = `api.php?action=${encodeURIComponent(action)}`;
  const response = await fetch(url, {
    method: data && Object.keys(data).length ? 'POST' : 'GET',
    headers: data && Object.keys(data).length ? {'Content-Type':'application/json','X-CSRF-Token':window.MAILFORGE_CSRF} : {},
    body: data && Object.keys(data).length ? JSON.stringify({...data,csrf:window.MAILFORGE_CSRF}) : undefined,
  });
  const result = await response.json();
  if (!response.ok || result.ok === false) throw new Error(result.error || 'Request failed');
  return result;
}

async function loadState() {
  try {
    const result = await api('state');
    state.profiles = result.profiles || [];
    state.history = result.history || [];
    state.templates = result.templates || [];
    state.queue = result.queue || [];
    state.settings = result.settings || {};
  } catch (error) {
    notify(error.message);
  }
}

function renderNavigation() {
  document.getElementById('navigation').innerHTML = navItems.map(([id,label,initial]) =>
    `<button class="nav-item ${state.page===id?'active':''}" data-page="${id}" title="${escapeHtml(label)}"><span class="brand-mark" style="width:28px;height:28px;font-size:12px">${initial}</span><span>${escapeHtml(label)}</span></button>`
  ).join('');
  document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => {
    state.page = button.dataset.page;
    history.pushState({page:state.page},'',state.page==='dashboard'?'./':'?page='+encodeURIComponent(state.page));
    render();
  }));
}

function badgeStatus(status) {
  const safe = escapeHtml(status);
  if (status === 'accepted' || status === 'success') return `<span class="badge success">${safe}</span>`;
  if (status === 'rejected' || status === 'failed') return `<span class="badge failed">${safe}</span>`;
  return `<span class="badge">${safe}</span>`;
}

function composerCard() {
  const c = state.composer;
  return `<div class="card" style="margin-bottom:14px">
    <div class="tabs"><button class="tab ${state.engine==='html'?'active':''}" data-engine="html">HTML Engine</button><button class="tab ${state.engine==='amp'?'active':''}" data-engine="amp">AMP Engine</button></div>
    <div class="grid grid-2">
      ${field('Sender name','senderName',c.senderName,'text')}
      ${field('Sender email','senderEmail',c.senderEmail,'email')}
      ${field('Recipients (comma separated)','recipients',c.recipients,'text')}
      ${field('Subject','subject',c.subject,'text')}
      ${field('CC','cc',c.cc,'text')}
      ${field('BCC','bcc',c.bcc,'text')}
      <div style="grid-column:1/-1">${field('Reply-To','replyTo',c.replyTo,'text')}</div>
    </div>
    <div class="composer-actions">
      <label class="btn"><input id="attachments" type="file" multiple hidden> Attach</label>
      ${state.attachments.map(a => `<span class="attachment">${escapeHtml(a.filename)}</span>`).join('')}
      <span style="flex:1"></span>
      <button class="btn" id="load-draft">Load draft</button>
      <button class="btn" id="save-draft">Save draft</button>
      <button class="btn-primary btn" id="send-test">Send / Test</button>
    </div>
  </div>`;
}

function field(label, key, value, type='text') {
  return `<div class="field"><label>${escapeHtml(label)}</label><input class="input" type="${type}" name="${escapeHtml(key)}" data-composer="${key}" value="${escapeHtml(value)}"></div>`;
}

function bindComposer() {
  document.querySelectorAll('[data-composer]').forEach(input => input.addEventListener('input', () => { state.composer[input.dataset.composer] = input.value; }));
  document.querySelectorAll('[data-engine]').forEach(button => button.addEventListener('click', () => { state.engine = button.dataset.engine; render(); }));
  document.getElementById('attachments')?.addEventListener('change', async event => {
    state.attachments = [];
    for (const file of event.target.files) {
      const base64 = await new Promise((resolve,reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      state.attachments.push({filename:file.name,mime_type:file.type || 'application/octet-stream',base64_data:base64});
    }
    render();
  });
  document.getElementById('save-draft')?.addEventListener('click', saveDraft);
  document.getElementById('load-draft')?.addEventListener('click', loadDraft);
  document.getElementById('send-test')?.addEventListener('click', sendTest);
}

async function saveDraft() {
  try {
    await api('draft_save',{engine:state.engine,...state.composer,html:state.html,css:state.css,amp:state.amp,ampCss:state.ampCss,attachments:state.attachments});
    notify('Draft saved');
  } catch (error) { notify(error.message); }
}

async function loadDraft() {
  try {
    const result = await api('draft_load',{engine:state.engine});
    if (!result.draft) return notify(`No ${state.engine.toUpperCase()} draft saved`);
    const draft = result.draft;
    state.composer = {senderName:draft.senderName||'',senderEmail:draft.senderEmail||'',recipients:draft.recipients||'',cc:draft.cc||'',bcc:draft.bcc||'',replyTo:draft.replyTo||'',subject:draft.subject||''};
    if (draft.html != null) state.html = draft.html;
    if (draft.css != null) state.css = draft.css;
    if (draft.amp != null) state.amp = draft.amp;
    if (draft.ampCss != null) state.ampCss = draft.ampCss;
    state.attachments = draft.attachments || [];
    render();
    notify('Draft loaded');
  } catch (error) { notify(error.message); }
}

async function sendTest() {
  if (!state.composer.senderEmail || !state.composer.recipients) return notify('Sender email and at least one recipient are required');
  const payload = {
    engine:state.engine,
    smtp_profile_id:(state.profiles.find(p=>p.is_default)||state.profiles[0]||{}).id || '',
    sender_name:state.composer.senderName || 'MAILFORGE STUDIO',
    sender_email:state.composer.senderEmail,
    recipients:state.composer.recipients,
    cc:state.composer.cc,
    bcc:state.composer.bcc,
    reply_to:state.composer.replyTo,
    subject:state.composer.subject || 'MAILFORGE test',
    plain_text:'This message was sent by MAILFORGE STUDIO.',
    html:state.html,
    amp_html:state.engine==='amp'?state.amp:null,
    attachments:state.attachments,
  };
  try {
    if (!payload.smtp_profile_id) {
      await api('history_preview',payload);
      await loadState();
      return notify('Preview recorded. Configure an SMTP profile to deliver email.');
    }
    const result = await api('send',payload);
    await loadState();
    notify(result.accepted ? `SMTP accepted submission: ${result.response}` : `SMTP rejected submission: ${result.response}`);
  } catch (error) { notify(error.message); }
}

function editorPage(ampMode=false) {
  state.engine = ampMode ? 'amp' : 'html';
  const amp = state.engine === 'amp';
  const tabHtml = state.tab === 'html';
  const tabCss = state.tab === 'css';
  const tabSource = state.tab === 'source';
  let source = amp ? (tabCss ? state.ampCss : state.amp) : (tabCss ? state.css : tabSource ? state.html : state.html);
  let preview = amp ? state.amp : state.html;
  if (!amp && state.css.trim()) preview = preview.includes('</head>') ? preview.replace('</head>',`<style>${state.css}</style></head>`) : `<style>${state.css}</style>${preview}`;
  if (state.darkPreview) preview = preview.replace('<body','<body style="background:#111827;color:#e5e7eb"');
  return `${composerCard()}
    <div class="editor-grid">
      <div class="editor-pane">
        <div class="preview-toolbar">
          <div class="tabs" style="border:0;margin:0">
            <button class="tab ${tabHtml?'active':''}" data-tab="${amp?'html':'html'}">${amp?'AMPHTML':'HTML'}</button>
            <button class="tab ${tabCss?'active':''}" data-tab="css">${amp?'AMP CSS':'CSS'}</button>
            <button class="tab ${tabSource?'active':''}" data-tab="source">Source</button>
          </div>
          <div style="display:flex;gap:6">
            <button class="btn" id="import-file">Import</button>
            <button class="btn" id="export-file">Export</button>
            <button class="btn" id="validate-source">Validate</button>
          </div>
        </div>
        <textarea class="source-editor" id="source-editor" spellcheck="false">${escapeHtml(source)}</textarea>
      </div>
      <div class="editor-pane">
        <div class="preview-toolbar">
          <div style="display:flex"><button class="tab ${state.preview==='desktop'?'active':''}" data-preview="desktop">Desktop</button><button class="tab ${state.preview==='mobile'?'active':''}" data-preview="mobile">Mobile</button></div>
          <button class="btn" id="toggle-dark">${state.darkPreview?'Light preview':'Dark preview'}</button>
        </div>
        <div class="preview-stage"><iframe class="preview-frame ${state.preview==='mobile'?'mobile':''}" sandbox="" srcdoc="${escapeHtml(preview)}" title="Email preview"></iframe></div>
      </div>
    </div>`;
}

function bindEditor() {
  bindComposer();
  document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => { state.tab = button.dataset.tab; render(); }));
  document.getElementById('source-editor')?.addEventListener('input', event => {
    const value = event.target.value;
    if (state.tab === 'css') state.engine === 'amp' ? state.ampCss=value : state.css=value;
    else state.engine === 'amp' ? state.amp=value : state.html=value;
    updatePreview();
  });
  document.querySelectorAll('[data-preview]').forEach(button => button.addEventListener('click', () => { state.preview=button.dataset.preview; render(); }));
  document.getElementById('toggle-dark')?.addEventListener('click', () => { state.darkPreview=!state.darkPreview; render(); });
  document.getElementById('import-file')?.addEventListener('click', () => {
    const input=document.createElement('input');input.type='file';input.accept=state.tab==='css'?'.css,text/css':'.html,.htm,text/html';
    input.onchange=async()=>{const file=input.files?.[0];if(!file)return;const text=await file.text();if(state.tab==='css')state.engine==='amp'?state.ampCss=text:state.css=text;else state.engine==='amp'?state.amp=text:state.html=text;render();notify(`${file.name} imported`);};
    input.click();
  });
  document.getElementById('export-file')?.addEventListener('click', () => {
    const content=state.engine==='html'?state.html:state.amp;
    const url=URL.createObjectURL(new Blob([content],{type:'text/html'}));
    const link=document.createElement('a');link.href=url;link.download=state.engine==='html'?'email.html':'email-amp.html';link.click();URL.revokeObjectURL(url);
  });
  document.getElementById('validate-source')?.addEventListener('click', validateSource);
}

function updatePreview() {
  let preview = state.engine === 'amp' ? state.amp : state.html;
  if (state.engine === 'html' && state.css.trim()) {
    preview = preview.includes('</head>')
      ? preview.replace('</head>', `<style>${state.css}</style></head>`)
      : `<style>${state.css}</style>${preview}`;
  }
  if (state.darkPreview) {
    preview = preview.replace('<body', '<body style="background:#111827;color:#e5e7eb"');
  }
  const frame = document.querySelector('.preview-frame');
  if (frame) frame.srcdoc = preview;
}

function validateSource() {
  let errors=[];
  if (state.engine==='amp') {
    if (!/<html[^>]*amp4email/i.test(state.amp)) errors.push('Missing <html amp4email> attribute');
    if (!state.amp.includes('cdn.ampproject.org/v0.js')) errors.push('Missing AMP runtime script');
    if (!/<head[\s>]/i.test(state.amp)||!/<\/head>/i.test(state.amp)) errors.push('AMP document needs a head section');
    if (!/<body[\s>]/i.test(state.amp)||!/<\/body>/i.test(state.amp)) errors.push('AMP document needs a body section');
  } else {
    if (!/<html[\s>]/i.test(state.html)||!/<\/html>/i.test(state.html)) errors.push('Missing html document wrapper');
    if (!/<body[\s>]/i.test(state.html)||!/<\/body>/i.test(state.html)) errors.push('Missing body section');
  }
  notify(errors.length?'Validation failed: '+errors.join(' | '):(state.engine==='amp'?'AMP source passed validation':'HTML/CSS passed validation'));
}

function dashboardPage() {
  const success=state.history.filter(h=>h.status==='accepted').length;
  const failed=state.history.filter(h=>h.status==='rejected'||h.status==='failed').length;
  return `<h1 class="title">Dashboard</h1><p class="subtitle">Mail delivery overview</p>
    <div class="grid grid-4">
      ${metric('Total submissions',state.history.length)}${metric('Successful',success)}${metric('Failed',failed)}${metric('Pending',state.queue.length)}
    </div>
    <div class="grid grid-2" style="margin-top:14px">
      <div class="card"><h3 style="margin-top:0">Quick actions</h3><button class="btn-primary btn" data-go="html">HTML email</button> <button class="btn" data-go="amp">AMP email</button> <button class="btn" data-go="smtp">SMTP</button></div>
      <div class="card"><h3 style="margin-top:0">SMTP connection</h3><div style="display:flex;align-items:center;gap:8"><span class="status-dot"></span><span>${state.profiles.length?'Profiles configured':'No profile configured'}</span></div></div>
    </div>
    <div class="card" style="margin-top:14px"><h3 style="margin-top:0">Recent activity</h3>${historyTable(state.history.slice(0,8),false)}</div>`;
}

function metric(label,value) { return `<div class="card metric"><div><div class="metric-label">${escapeHtml(label)}</div><div class="metric-value">${value}</div></div></div>`; }

function historyTable(rows,full=true) {
  if (!rows.length) return '<div class="empty">No submission history</div>';
  return `<div class="table-wrap"><table class="table"><thead><tr>${full?'<th>ID</th>':''}<th>Engine</th><th>Subject</th><th>Recipients</th><th>Status</th>${full?'<th>SMTP response</th>':''}<th>Time</th></tr></thead><tbody>${rows.map(h=>`<tr>${full?`<td class="mono">${escapeHtml(h.id.slice(0,8))}</td>`:''}<td><span class="badge">${escapeHtml((h.engine||'').toUpperCase())}</span></td><td>${escapeHtml(h.subject)}</td><td>${escapeHtml(h.recipients)}</td><td>${badgeStatus(h.status)}</td>${full?`<td>${escapeHtml(h.smtp_response||'—')}</td>`:''}<td>${escapeHtml(h.created_at?new Date(h.created_at).toLocaleString(): '')}</td></tr>`).join('')}</tbody></table></div>`;
}

function smtpPage() {
  return `<h1 class="title">SMTP Accounts</h1><p class="subtitle">Encrypted profiles with TLS transport modes</p>
    <div class="grid grid-2">
      <div class="card"><h3 style="margin-top:0">Add / edit profile</h3><form id="smtp-form">
        ${field('Profile name','name','','text')}
        <div class="grid grid-2">${field('SMTP host','host','','text')}${field('Port','port','587','number')}</div>
        <div class="grid grid-2">${field('Username','username','','text')}${field('Password','password','','password')}</div>
        <div class="grid grid-2"><div class="field"><label>Encryption</label><select class="input" name="encryption"><option>SSL</option><option>STARTTLS</option><option>None</option></select></div><div class="field"><label>Authentication</label><select class="input" name="auth_method"><option>PLAIN</option><option>LOGIN</option><option>CRAM-MD5</option></select></div></div>
        <div class="grid grid-2">${field('Connection timeout (ms)','connect_timeout_ms','30000','number')}${field('Read timeout (ms)','read_timeout_ms','30000','number')}</div>
        <label style="display:flex;gap:8;color:#b9c5d3;font-size:13px"><input type="checkbox" name="verify_tls" checked> Verify TLS certificate</label>
        <label style="display:flex;gap:8;margin-top:10px;color:#b9c5d3;font-size:13px"><input type="checkbox" name="is_default" checked> Default profile</label>
        <input type="hidden" name="id" value=""><button class="btn-primary btn" style="margin-top:16px" type="submit">Save profile</button>
      </form></div>
      <div class="card"><h3 style="margin-top:0">Profiles</h3>${smtpProfiles()}</div>
    </div>`;
}

function smtpProfiles() {
  if (!state.profiles.length) return '<p class="subtitle">No SMTP profiles configured.</p>';
  return `<div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Server</th><th>Status</th><th></th></tr></thead><tbody>${state.profiles.map(p=>`<tr><td>${escapeHtml(p.name)}${p.is_default?' · Default':''}</td><td class="mono">${escapeHtml(p.host)}:${escapeHtml(p.port)}</td><td><span class="badge success">Configured</span></td><td><div class="actions"><button class="btn" data-edit-profile="${escapeHtml(p.id)}">Edit</button><button class="btn" data-test-profile="${escapeHtml(p.id)}">Test</button><button class="btn btn-danger" data-delete-profile="${escapeHtml(p.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>`;
}

function bindSmtp() {
  document.getElementById('smtp-form')?.addEventListener('submit', async event=>{
    event.preventDefault();
    const form=new FormData(event.target);
    const data=Object.fromEntries(form.entries());
    data.port=Number(data.port);data.connect_timeout_ms=Number(data.connect_timeout_ms);data.read_timeout_ms=Number(data.read_timeout_ms);
    data.verify_tls=form.has('verify_tls');data.is_default=form.has('is_default');
    try{await api('profile_save',data);await loadState();render();notify('SMTP profile saved');}catch(error){notify(error.message);}
  });
  document.querySelectorAll('[data-test-profile]').forEach(button=>button.addEventListener('click',async()=>{
    try{const result=await api('profile_test',{id:button.dataset.testProfile});notify(result.message);}catch(error){notify(error.message);}
  }));
  document.querySelectorAll('[data-edit-profile]').forEach(button=>button.addEventListener('click',()=>{
    const profile=state.profiles.find(p=>p.id===button.dataset.editProfile);
    if(!profile)return;
    const form=document.getElementById('smtp-form');
    const values={
      id:profile.id,name:profile.name,host:profile.host,port:profile.port,username:profile.username||'',
      connect_timeout_ms:profile.connect_timeout_ms||30000,read_timeout_ms:profile.read_timeout_ms||30000
    };
    Object.entries(values).forEach(([key,value])=>{const input=form.elements.namedItem(key);if(input)input.value=value;});
    form.elements.namedItem('password').value='';
    form.elements.namedItem('encryption').value=profile.encryption||'STARTTLS';
    form.elements.namedItem('auth_method').value=profile.auth_method||'PLAIN';
    form.elements.namedItem('verify_tls').checked=profile.verify_tls!==false;
    form.elements.namedItem('is_default').checked=!!profile.is_default;
    form.scrollIntoView({behavior:'smooth',block:'start'});
  }));
  document.querySelectorAll('[data-delete-profile]').forEach(button=>button.addEventListener('click',async()=>{
    try{await api('profile_delete',{id:button.dataset.deleteProfile});await loadState();render();notify('SMTP profile deleted');}catch(error){notify(error.message);}
  }));
}

function templatesPage() {
  return `<h1 class="title">Templates</h1><p class="subtitle">Reusable email sources</p>
    <div class="card" style="margin-bottom:14px"><button class="btn-primary btn" id="save-template">Save current email</button></div>
    <div class="card"><div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Engine</th><th>Updated</th><th></th></tr></thead><tbody>${state.templates.map(t=>`<tr><td>${escapeHtml(t.name)}</td><td><span class="badge">${escapeHtml(t.engine.toUpperCase())}</span></td><td>${escapeHtml(new Date(t.updated_at).toLocaleString())}</td><td><div class="actions"><button class="btn" data-load-template="${escapeHtml(t.id)}">Load</button><button class="btn btn-danger" data-delete-template="${escapeHtml(t.id)}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>${state.templates.length?'':'<div class="empty">No saved templates</div>'}</div>`;
}

function bindTemplates() {
  document.getElementById('save-template')?.addEventListener('click',async()=>{
    const name=prompt('Template name',`${state.engine.toUpperCase()} email template`);
    if(!name?.trim())return;
    try{await api('template_save',{name:name.trim(),engine:state.engine,html:state.html,css:state.css,amp:state.amp,ampCss:state.ampCss});await loadState();render();notify('Template saved');}catch(error){notify(error.message);}
  });
  document.querySelectorAll('[data-load-template]').forEach(button=>button.addEventListener('click',()=>{
    const template=state.templates.find(t=>t.id===button.dataset.loadTemplate);if(!template)return;
    state.engine=template.engine;state.html=template.html;state.css=template.css;state.amp=template.amp;state.ampCss=template.amp_css||'';state.page=template.engine==='amp'?'amp':'html';render();notify(`Loaded template: ${template.name}`);
  }));
  document.querySelectorAll('[data-delete-template]').forEach(button=>button.addEventListener('click',async()=>{
    try{await api('template_delete',{id:button.dataset.deleteTemplate});await loadState();render();notify('Template deleted');}catch(error){notify(error.message);}
  }));
}

function settingsPage() {
  return `<h1 class="title">Settings</h1><p class="subtitle">Application, editor, and security preferences</p>
    <div class="grid grid-2"><div class="card"><h3 style="margin-top:0">General</h3>
      <div class="field"><label>Theme</label><select class="input" id="theme-setting"><option>Dark</option><option>Light</option></select></div>
      <div class="field"><label>Default editor</label><select class="input" id="default-editor"><option value="html">HTML</option><option value="amp">AMP</option></select></div>
      <button class="btn-primary btn" id="save-settings">Save settings</button>
    </div><div class="card"><h3 style="margin-top:0">Security & storage</h3><p class="subtitle">Passwords are encrypted with AES-256-GCM. Data is stored in SQLite in the PHP data directory.</p><button class="btn" id="export-settings">Export settings</button></div></div>`;
}

function bindSettings() {
  const theme=document.getElementById('theme-setting');
  const defaultEditor=document.getElementById('default-editor');
  if(theme&&state.settings.theme)theme.value=state.settings.theme;
  if(defaultEditor&&state.settings.defaultEditor)defaultEditor.value=state.settings.defaultEditor;
  document.getElementById('save-settings')?.addEventListener('click',async()=>{
    const theme=document.getElementById('theme-setting').value;
    const defaultEditor=document.getElementById('default-editor').value;
    document.body.dataset.theme=theme;
    try{await api('settings_save',{theme,defaultEditor});notify('Settings saved');}catch(error){notify(error.message);}
  });
  document.getElementById('export-settings')?.addEventListener('click',()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({html:state.html,css:state.css,amp:state.amp,ampCss:state.ampCss},null,2)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='mailforge-settings.json';link.click();URL.revokeObjectURL(url);
  });
}

function queuePage() {
  return `<h1 class="title">Queue Manager</h1><p class="subtitle">Delivery jobs stored on the PHP server</p>
    <div class="card" style="margin-bottom:14px"><button class="btn-primary btn" id="queue-current">Queue current email</button></div>
    <div class="card"><div class="table-wrap"><table class="table"><thead><tr><th>Job ID</th><th>Subject</th><th>Recipients</th><th>Status</th><th>Attempts</th></tr></thead><tbody>${state.queue.map(j=>`<tr><td class="mono">${escapeHtml(j.id.slice(0,8))}</td><td>${escapeHtml(j.subject)}</td><td>${escapeHtml(j.recipients)}</td><td>${badgeStatus(j.status)}</td><td>${j.attempts}</td></tr>`).join('')}</tbody></table></div>${state.queue.length?'':'<div class="empty">No queued jobs</div>'}</div>`;
}

function bindQueue() {
  document.getElementById('queue-current')?.addEventListener('click',async()=>{
    if(!state.composer.recipients&&!state.composer.subject)return notify('Add a subject and recipient before queueing');
    try{await api('queue_add',{subject:state.composer.subject||'Untitled email',recipients:state.composer.recipients,...state.composer,html:state.html,css:state.css,amp:state.amp,ampCss:state.ampCss});await loadState();render();notify('Email queued');}catch(error){notify(error.message);}
  });
}

function render() {
  renderNavigation();
  const labels=Object.fromEntries(navItems.map(([id,label])=>[id,label]));
  document.getElementById('breadcrumb-label').textContent=labels[state.page]||'';
  const app=document.getElementById('app');
  if(state.page==='dashboard') app.innerHTML=dashboardPage();
  else if(state.page==='html') app.innerHTML=`<h1 class="title">HTML Composer</h1><p class="subtitle">Independent HTML email engine</p>`+editorPage(false);
  else if(state.page==='amp') app.innerHTML=`<h1 class="title">AMP Composer</h1><p class="subtitle">Independent AMP for Email engine</p>`+editorPage(true);
  else if(state.page==='smtp'){app.innerHTML=smtpPage();bindSmtp();}
  else if(state.page==='templates'){app.innerHTML=templatesPage();bindTemplates();}
  else if(state.page==='history') app.innerHTML=`<h1 class="title">Email History</h1><p class="subtitle">Persisted submission history</p><div class="card">${historyTable(state.history,true)}</div>`;
  else if(state.page==='queue'){app.innerHTML=queuePage();bindQueue();}
  else if(state.page==='settings'){app.innerHTML=settingsPage();bindSettings();}
  else app.innerHTML=`<h1 class="title">MAILFORGE STUDIO</h1><p class="subtitle">Advanced HTML & AMP Email Composer and SMTP Delivery Platform</p><div class="card"><p>Web application built with PHP, SQLite, HTML, CSS and JavaScript.</p><p class="subtitle">SMTP submission reports acceptance only. Delivery into a recipient inbox cannot be inferred from an SMTP 2xx response.</p></div>`;

  if(state.page==='html'||state.page==='amp')bindEditor();
  document.querySelectorAll('[data-go]').forEach(button=>button.addEventListener('click',()=>{state.page=button.dataset.go;render();}));
}

(async function init(){
  const validPages=new Set(navItems.map(([id])=>id));
  if(validPages.has(window.MAILFORGE_PAGE||'') ) state.page=window.MAILFORGE_PAGE;
  await loadState();
  if(state.settings.theme)document.body.dataset.theme=state.settings.theme;
  render();

  window.addEventListener('popstate',event=>{
    const page=event.state?.page||window.MAILFORGE_PAGE||'dashboard';
    state.page=page;
    render();
  });
})();
