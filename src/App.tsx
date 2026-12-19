import { useEffect, useMemo, useState } from 'react'
import Editor from '@monaco-editor/react'
import {
  Activity, Archive, Box, Braces, ChevronRight, CircleHelp, Code2,
  History, LayoutDashboard, Mail, Play, Plus, Send, Server, Settings, Trash2,
  Upload, Download, Monitor, Smartphone, Moon, Sun, Paperclip
} from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'

type Page = 'dashboard'|'html'|'amp'|'smtp'|'templates'|'history'|'queue'|'settings'|'about'
type Engine = 'html'|'amp'

const nav: Array<{id:Page; label:string; icon: typeof LayoutDashboard}> = [
  {id:'dashboard',label:'Dashboard',icon:LayoutDashboard},
  {id:'html',label:'HTML Composer',icon:Code2},
  {id:'amp',label:'AMP Composer',icon:Braces},
  {id:'smtp',label:'SMTP Accounts',icon:Server},
  {id:'templates',label:'Templates',icon:Archive},
  {id:'history',label:'Email History',icon:History},
  {id:'queue',label:'Queue Manager',icon:Activity},
  {id:'settings',label:'Settings',icon:Settings},
  {id:'about',label:'About',icon:CircleHelp},
]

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
</html>`
const defaultCss = `body { margin: 0; background: #f1f5f9; }`

function isTauri() {
  return '__TAURI_INTERNALS__' in window
}

async function tauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw new Error('Desktop runtime required for SMTP, encrypted storage, and queue operations')
  return invoke<T>(command, args)
}

export default function App() {
  const [page,setPage] = useState<Page>('dashboard')
  const [engine,setEngine] = useState<Engine>('html')
  const [html,setHtml] = useState(defaultHtml)
  const [css,setCss] = useState(defaultCss)
  const [amp,setAmp] = useState('')
  const [ampCss,setAmpCss] = useState('')
  const [preview,setPreview] = useState('desktop')
  const [darkPreview,setDarkPreview] = useState(false)
  const [history,setHistory] = useState<any[]>([])
  const [profiles,setProfiles] = useState<any[]>([])
  const [toast,setToast] = useState('')
  const [composer,setComposer] = useState({senderName:'',senderEmail:'',recipients:'',cc:'',bcc:'',replyTo:'',subject:''})
  const [attachments,setAttachments] = useState<any[]>([])

  useEffect(() => {
    refreshProfiles()
    refreshHistory()
  },[])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 5000)
    return () => window.clearTimeout(timer)
  },[toast])

  async function refreshProfiles() {
    try { setProfiles(await tauri<any[]>('smtp_profiles')) } catch { setProfiles([]) }
  }
  async function refreshHistory() {
    try { setHistory(await tauri<any[]>('email_history')) } catch { setHistory([]) }
  }

  const previewHtml = useMemo(() => {
    if (engine === 'html') {
      let source = html
      if (css.trim()) {
        source = source.includes('</head>')
          ? source.replace('</head>', `<style>${css}</style></head>`)
          : `<style>${css}</style>${source}`
      }
      if (darkPreview) source = source.replace('<body', '<body style="background:#111827;color:#e5e7eb"')
      return source
    }
    return amp || '<body style="font-family:sans-serif;padding:24px">AMP source is empty</body>'
  },[engine,html,css,amp,darkPreview])

  function notify(message:string) { setToast(message) }

  async function saveDraft() {
    const key = `mailforge:draft:${engine}`
    localStorage.setItem(key, JSON.stringify({composer,html,css,amp,ampCss,attachments:attachments.map(a=>({filename:a.filename,mime_type:a.mime_type}))}))
    notify('Draft saved locally')
  }

  async function sendTest() {
    try {
      if (!composer.senderEmail || !composer.recipients) throw new Error('Sender email and at least one recipient are required')
      const result = await tauri<{accepted:boolean;response:string}>('send_email',{input:{
        engine,
        smtp_profile_id: profiles.find(p=>p.is_default)?.id || profiles[0]?.id || '',
        sender_name: composer.senderName || 'MAILFORGE STUDIO',
        sender_email: composer.senderEmail,
        recipients: composer.recipients.split(',').map(v=>v.trim()).filter(Boolean),
        cc: composer.cc.split(',').map(v=>v.trim()).filter(Boolean),
        bcc: composer.bcc.split(',').map(v=>v.trim()).filter(Boolean),
        reply_to: composer.replyTo || null,
        subject: composer.subject || 'MAILFORGE test',
        plain_text: 'This message was sent by MAILFORGE STUDIO.',
        html: engine === 'html' ? html : html,
        amp_html: engine === 'amp' ? amp : null,
        attachments,
        custom_headers: {},
      }})
      notify(result.accepted ? `SMTP accepted submission: ${result.response}` : `SMTP rejected submission: ${result.response}`)
      await refreshHistory()
    } catch (error) { notify(error instanceof Error ? error.message : String(error)) }
  }

  async function importFile(kind:'html'|'css'|'amp') {
    const input=document.createElement('input'); input.type='file'
    input.accept=kind==='css'?'.css,text/css':kind==='amp'?'.html,.htm,text/html':'.html,.htm,text/html'
    input.onchange=async()=> {
      const file=input.files?.[0]; if(!file)return
      const text=await file.text()
      if(kind==='html')setHtml(text); if(kind==='css')setCss(text); if(kind==='amp')setAmp(text)
      notify(`${file.name} imported`)
    }
    input.click()
  }

  function exportFile() {
    const content=engine==='html'?html:amp
    const blob=new Blob([content],{type:'text/html'})
    const url=URL.createObjectURL(blob); const a=document.createElement('a')
    a.href=url;a.download=engine==='html'?'email.html':'email-amp.html';a.click();URL.revokeObjectURL(url)
  }

  async function addAttachments(files:FileList|null) {
    if(!files)return
    const items=await Promise.all(Array.from(files).map(file=>new Promise<any>((resolve,reject)=>{
      const reader=new FileReader()
      reader.onload=()=>resolve({filename:file.name,mime_type:file.type||'application/octet-stream',base64_data:String(reader.result).split(',')[1]})
      reader.onerror=()=>reject(reader.error)
      reader.readAsDataURL(file)
    })))
    setAttachments(prev=>[...prev,...items])
  }

  function renderComposer() {
    return <div className="card" style={{marginBottom:14}}>
      <div className="tabs">
        <button className={`tab ${engine==='html'?'active':''}`} onClick={()=>setEngine('html')}>HTML Engine</button>
        <button className={`tab ${engine==='amp'?'active':''}`} onClick={()=>setEngine('amp')}>AMP Engine</button>
      </div>
      <div className="grid grid-2">
        <div className="field"><label>Sender name</label><input className="input" value={composer.senderName} onChange={e=>setComposer({...composer,senderName:e.target.value})}/></div>
        <div className="field"><label>Sender email</label><input className="input" type="email" value={composer.senderEmail} onChange={e=>setComposer({...composer,senderEmail:e.target.value})}/></div>
        <div className="field"><label>Recipients (comma separated)</label><input className="input" value={composer.recipients} onChange={e=>setComposer({...composer,recipients:e.target.value})}/></div>
        <div className="field"><label>Subject</label><input className="input" value={composer.subject} onChange={e=>setComposer({...composer,subject:e.target.value})}/></div>
        <div className="field"><label>CC</label><input className="input" value={composer.cc} onChange={e=>setComposer({...composer,cc:e.target.value})}/></div>
        <div className="field"><label>BCC</label><input className="input" value={composer.bcc} onChange={e=>setComposer({...composer,bcc:e.target.value})}/></div>
        <div className="field" style={{gridColumn:'1/-1'}}><label>Reply-To</label><input className="input" value={composer.replyTo} onChange={e=>setComposer({...composer,replyTo:e.target.value})}/></div>
      </div>
      <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
        <label className="btn"><Paperclip size={14}/> Attach <input hidden type="file" multiple onChange={e=>addAttachments(e.target.files)}/></label>
        {attachments.map((a,i)=><span className="badge" key={i}>{a.filename}</span>)}
        <span style={{flex:1}}/>
        <button className="btn" onClick={saveDraft}>Save draft</button>
        <button className="btn-primary btn" onClick={sendTest}><Send size={14}/> Send / Test</button>
      </div>
    </div>
  }

  function EditorPage({ampMode=false}:{ampMode?:boolean}) {
    const modeEngine=ampMode?'amp':'html'
    useEffect(()=>setEngine(modeEngine),[modeEngine])
    const [tab,setTab]=useState<'html'|'css'|'source'>('html')
    async function validate() {
      try {
        if(modeEngine==='amp') {
          const r=await tauri<any>('validate_amp',{source:amp})
          notify(r.valid?'AMP source passed structural validation':r.errors.join(' | '))
        } else {
          const r=await tauri<any>('validate_html',{html,css})
          notify(r.valid?'HTML/CSS passed structural validation':r.errors.join(' | '))
        }
      } catch(e){notify(String(e))}
    }
    return <>
      <h1 className="title">{ampMode?'AMP Composer':'HTML Composer'}</h1>
      <p className="subtitle">{ampMode?'Independent AMP for Email engine':'Independent HTML email engine'}</p>
      {renderComposer()}
      <div className="editor-grid">
        <div className="editor-pane">
          <div className="preview-toolbar">
            <div className="tabs" style={{border:0,margin:0}}>
              {modeEngine==='html'?<>
                <button className={`tab ${tab==='html'?'active':''}`} onClick={()=>setTab('html')}>HTML</button>
                <button className={`tab ${tab==='css'?'active':''}`} onClick={()=>setTab('css')}>CSS</button>
              </>:<>
                <button className={`tab ${tab==='html'?'active':''}`} onClick={()=>setTab('html')}>AMPHTML</button>
                <button className={`tab ${tab==='css'?'active':''}`} onClick={()=>setTab('css')}>AMP CSS</button>
              </>}
              <button className={`tab ${tab==='source'?'active':''}`} onClick={()=>setTab('source')}>Source</button>
            </div>
            <div style={{display:'flex',gap:6}}>
              <button className="btn" title="Import" onClick={()=>importFile(modeEngine==='amp'?'amp':tab==='css'?'css':'html')}><Upload size={14}/></button>
              <button className="btn" title="Export" onClick={exportFile}><Download size={14}/></button>
              <button className="btn" onClick={validate}><Play size={14}/> Validate</button>
            </div>
          </div>
          <Editor
            height="calc(100% - 44px)"
            language={tab==='css'?'css':modeEngine==='amp'?'html':'html'}
            theme="vs-dark"
            value={modeEngine==='amp'?(tab==='css'?ampCss:tab==='source'?amp:amp):(tab==='css'?css:tab==='source'?html:html)}
            onChange={value=>{
              if(tab==='css'){modeEngine==='amp'?setAmpCss(value||''):setCss(value||'')}
              else if(tab==='source'||tab==='html'){modeEngine==='amp'?setAmp(value||''):setHtml(value||'')}
            }}
            options={{fontSize:13,minimap:{enabled:true},wordWrap:'on',automaticLayout:true,formatOnPaste:true}}
          />
        </div>
        <div className="editor-pane">
          <div className="preview-toolbar">
            <div style={{display:'flex',gap:4}}>
              <button className={`tab ${preview==='desktop'?'active':''}`} onClick={()=>setPreview('desktop')}><Monitor size={14}/></button>
              <button className={`tab ${preview==='mobile'?'active':''}`} onClick={()=>setPreview('mobile')}><Smartphone size={14}/></button>
            </div>
            <button className="btn" onClick={()=>setDarkPreview(v=>!v)}>{darkPreview?<Moon size={14}/>:<Sun size={14}/>} Dark</button>
          </div>
          <div className="preview-stage">
            <iframe className={`preview-frame ${preview==='mobile'?'mobile':''}`} sandbox="" srcDoc={previewHtml} title="Email preview"/>
          </div>
        </div>
      </div>
    </>
  }

  function SmtpPage() {
    const [form,setForm]=useState({id:'',name:'',host:'',port:587,username:'',password:'',encryption:'STARTTLS',auth_method:'PLAIN',connect_timeout_ms:30000,read_timeout_ms:30000,verify_tls:true,is_default:true})
    async function save() {
      try {
        await tauri('smtp_profile_save',{input:form})
        await refreshProfiles(); notify('SMTP profile saved')
      } catch(e){notify(String(e))}
    }
    async function test(id:string) {
      try { notify(await tauri<string>('smtp_test',{profileId:id})) } catch(e){notify(String(e))}
    }
    async function remove(id:string) {
      try { await tauri('smtp_profile_delete',{id}); await refreshProfiles(); notify('SMTP profile deleted') } catch(e){notify(String(e))}
    }
    return <>
      <h1 className="title">SMTP Accounts</h1><p className="subtitle">Encrypted profiles with explicit TLS transport modes</p>
      <div className="grid grid-2">
        <div className="card">
          <h3 style={{marginTop:0}}>Add / edit profile</h3>
          <div className="field"><label>Profile name</label><input className="input" value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></div>
          <div className="grid grid-2">
            <div className="field"><label>SMTP host</label><input className="input" value={form.host} onChange={e=>setForm({...form,host:e.target.value})}/></div>
            <div className="field"><label>Port</label><input className="input" type="number" value={form.port} onChange={e=>setForm({...form,port:Number(e.target.value)})}/></div>
          </div>
          <div className="grid grid-2">
            <div className="field"><label>Username</label><input className="input" value={form.username} onChange={e=>setForm({...form,username:e.target.value})}/></div>
            <div className="field"><label>Password</label><input className="input" type="password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></div>
          </div>
          <div className="grid grid-2">
            <div className="field"><label>Encryption</label><select className="input" value={form.encryption} onChange={e=>setForm({...form,encryption:e.target.value})}><option>SSL</option><option>STARTTLS</option><option>None</option></select></div>
            <div className="field"><label>Authentication</label><select className="input" value={form.auth_method} onChange={e=>setForm({...form,auth_method:e.target.value})}><option>PLAIN</option><option>LOGIN</option><option>CRAM-MD5</option></select></div>
          </div>
          <div className="grid grid-2">
            <div className="field"><label>Connection timeout (ms)</label><input className="input" type="number" value={form.connect_timeout_ms} onChange={e=>setForm({...form,connect_timeout_ms:Number(e.target.value)})}/></div>
            <div className="field"><label>Read timeout (ms)</label><input className="input" type="number" value={form.read_timeout_ms} onChange={e=>setForm({...form,read_timeout_ms:Number(e.target.value)})}/></div>
          </div>
          <label style={{display:'flex',gap:8,color:'#b9c5d3',fontSize:13}}><input type="checkbox" checked={form.verify_tls} onChange={e=>setForm({...form,verify_tls:e.target.checked})}/> Verify TLS certificate</label>
          <div style={{display:'flex',gap:8,marginTop:16}}><button className="btn-primary btn" onClick={save}>Save profile</button></div>
        </div>
        <div className="card">
          <h3 style={{marginTop:0}}>Profiles</h3>
          <table className="table"><thead><tr><th>Name</th><th>Server</th><th>Status</th><th></th></tr></thead><tbody>
            {profiles.map(p=><tr key={p.id}><td>{p.name}{p.is_default?' · Default':''}</td><td className="mono">{p.host}:{p.port}</td><td><span className="badge success">Configured</span></td><td style={{textAlign:'right',display:'flex',gap:6,justifyContent:'flex-end'}}>
              <button className="btn" onClick={()=>test(p.id)}>Test</button><button className="btn btn-danger" onClick={()=>remove(p.id)}><Trash2 size={14}/></button>
            </td></tr>)}
          </tbody></table>
          {profiles.length===0&&<p className="subtitle" style={{marginTop:16}}>No SMTP profiles configured.</p>}
        </div>
      </div>
    </>
  }

  function Dashboard() {
    const success=history.filter(h=>h.status==='accepted').length
    const failed=history.filter(h=>h.status==='rejected'||h.status==='failed').length
    return <>
      <h1 className="title">Dashboard</h1><p className="subtitle">Mail delivery overview</p>
      <div className="grid grid-4">
        {[['Total submissions',history.length,Mail],['Successful',success,Send],['Failed',failed,Activity],['Pending',0,Box]].map(([label,value,Icon]:any)=><div className="card metric" key={label}><div><div className="metric-label">{label}</div><div className="metric-value">{value}</div></div><Icon size={18} color="#38bdf8"/></div>)}
      </div>
      <div className="grid grid-2" style={{marginTop:14}}>
        <div className="card"><h3 style={{marginTop:0}}>Quick actions</h3><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="btn-primary btn" onClick={()=>setPage('html')}><Plus size={14}/> HTML email</button><button className="btn" onClick={()=>setPage('amp')}><Plus size={14}/> AMP email</button><button className="btn" onClick={()=>setPage('smtp')}><Server size={14}/> SMTP</button></div></div>
        <div className="card"><h3 style={{marginTop:0}}>SMTP connection</h3><div style={{display:'flex',alignItems:'center',gap:8}}><span className="status-dot"/><span>{profiles.length?'Profiles configured':'No profile configured'}</span></div></div>
      </div>
      <div className="card" style={{marginTop:14}}><h3 style={{marginTop:0}}>Recent activity</h3><table className="table"><thead><tr><th>Engine</th><th>Subject</th><th>Recipients</th><th>Status</th><th>Time</th></tr></thead><tbody>{history.slice(0,8).map(h=><tr key={h.id}><td><span className="badge">{h.engine.toUpperCase()}</span></td><td>{h.subject}</td><td>{h.recipients}</td><td><span className={`badge ${h.status==='accepted'?'success':'failed'}`}>{h.status}</span></td><td>{new Date(h.created_at).toLocaleString()}</td></tr>)}</tbody></table></div>
    </>
  }

  function SimpleTablePage({kind}:{kind:'history'|'queue'|'templates'}) {
    if(kind==='history') return <><h1 className="title">Email History</h1><p className="subtitle">Persisted submission history</p><div className="card"><table className="table"><thead><tr><th>ID</th><th>Engine</th><th>Subject</th><th>Recipients</th><th>Status</th><th>SMTP response</th><th>Time</th></tr></thead><tbody>{history.map(h=><tr key={h.id}><td className="mono">{h.id.slice(0,8)}</td><td>{h.engine}</td><td>{h.subject}</td><td>{h.recipients}</td><td><span className={`badge ${h.status==='accepted'?'success':'failed'}`}>{h.status}</span></td><td>{h.smtp_response||'—'}</td><td>{new Date(h.created_at).toLocaleString()}</td></tr>)}</tbody></table></div></>
    if(kind==='queue') return <><h1 className="title">Queue Manager</h1><p className="subtitle">Asynchronous delivery jobs are controlled through the Rust/Tokio worker</p><div className="card"><table className="table"><thead><tr><th>Job ID</th><th>Status</th><th>Attempts</th><th>Action</th></tr></thead><tbody><tr><td colSpan={4} style={{color:'#94a3b8'}}>No queued jobs</td></tr></tbody></table></div></>
    return <><h1 className="title">Templates</h1><p className="subtitle">Reusable email sources saved on this device</p><div className="card" style={{display:'flex',gap:8}}><button className="btn-primary btn" onClick={()=>{setPage('html');notify('Current HTML source ready to save as a template')}}><Plus size={14}/> Save current HTML</button><button className="btn" onClick={()=>{setPage('amp');notify('Current AMP source ready to save as a template')}}><Plus size={14}/> Save current AMP</button></div></>
  }

  function SettingsPage() {
    const [fontSize,setFontSize]=useState(13)
    return <><h1 className="title">Settings</h1><p className="subtitle">Application, editor, SMTP, security, and storage preferences</p><div className="grid grid-2">
      <div className="card"><h3 style={{marginTop:0}}>General</h3><div className="field"><label>Theme</label><select className="input"><option>Dark</option><option>Light</option></select></div><div className="field"><label>Default editor</label><select className="input"><option>HTML</option><option>AMP</option></select></div></div>
      <div className="card"><h3 style={{marginTop:0}}>Editor</h3><div className="field"><label>Font size</label><input className="input" type="number" value={fontSize} onChange={e=>setFontSize(Number(e.target.value))}/></div><label style={{display:'flex',gap:8,fontSize:13}}><input type="checkbox" defaultChecked/> Enable minimap</label></div>
      <div className="card"><h3 style={{marginTop:0}}>SMTP</h3><div className="field"><label>Retry attempts</label><input className="input" type="number" defaultValue={3}/></div><div className="field"><label>Concurrent connections</label><input className="input" type="number" defaultValue={2}/></div></div>
      <div className="card"><h3 style={{marginTop:0}}>Security & storage</h3><p style={{color:'#94a3b8',fontSize:13}}>Passwords use AES-256-GCM credential encryption. Database is stored in the Tauri application data directory.</p><button className="btn" onClick={()=>{const b=new Blob([JSON.stringify({html,css,amp,ampCss})],{type:'application/json'});const u=URL.createObjectURL(b);const a=document.createElement('a');a.href=u;a.download='mailforge-settings.json';a.click();URL.revokeObjectURL(u)}}>Export settings</button></div>
    </div></>
  }

  const content = page==='dashboard'?<Dashboard/>:
    page==='html'?<EditorPage/>:
    page==='amp'?<EditorPage ampMode/>:
    page==='smtp'?<SmtpPage/>:
    page==='settings'?<SettingsPage/>:
    page==='about'?<><h1 className="title">MAILFORGE STUDIO</h1><p className="subtitle">Advanced HTML & AMP Email Composer and SMTP Delivery Platform</p><div className="card"><p>Desktop application built with Tauri 2, Rust, Tokio, Lettre, SQLite, React, TypeScript and Monaco.</p><p style={{color:'#94a3b8'}}>SMTP submission reports acceptance only. Delivery into a recipient inbox cannot be inferred from an SMTP 2xx response.</p></div></>:
    <SimpleTablePage kind={page as 'history'|'queue'|'templates'}/>

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Mail size={17}/></div><span>MAILFORGE</span></div>
      <nav>{nav.map(item=><button key={item.id} className={`nav-item ${page===item.id?'active':''}`} onClick={()=>setPage(item.id)}><item.icon size={17}/><span>{item.label}</span></button>)}</nav>
    </aside>
    <main className="main">
      <header className="topbar"><div style={{display:'flex',alignItems:'center',gap:8,color:'#94a3b8',fontSize:12}}><span>Workspace</span><ChevronRight size={14}/><span style={{color:'#e5edf7'}}>{nav.find(n=>n.id===page)?.label}</span></div><span className="badge">Desktop</span></header>
      <div className="page">{content}</div>
    </main>
    {toast&&<div className="toast">{toast}</div>}
  </div>
}
