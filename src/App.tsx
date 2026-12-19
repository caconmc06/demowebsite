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
type TemplateRecord = {
  id:string
  name:string
  engine:Engine
  html:string
  css:string
  amp:string
  ampCss:string
  updatedAt:string
}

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
<body>
  <h1>MAILFORGE STUDIO</h1>
</body>
</html>`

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
  const [amp,setAmp] = useState(defaultAmp)
  const [ampCss,setAmpCss] = useState('')
  const [preview,setPreview] = useState('desktop')
  const [darkPreview,setDarkPreview] = useState(false)
  const [history,setHistory] = useState<any[]>([])
  const [profiles,setProfiles] = useState<any[]>([])
  const [toast,setToast] = useState('')
  const [composer,setComposer] = useState({senderName:'',senderEmail:'',recipients:'',cc:'',bcc:'',replyTo:'',subject:''})
  const [attachments,setAttachments] = useState<any[]>([])
  const [templates,setTemplates] = useState<TemplateRecord[]>([])
  const [editorFontSize,setEditorFontSize]=useState(()=>Number(localStorage.getItem('mailforge:font-size')||13))
  const [minimapEnabled,setMinimapEnabled]=useState(()=>localStorage.getItem('mailforge:minimap')!== 'false')
  const [theme,setTheme]=useState<'Dark'|'Light'>((localStorage.getItem('mailforge:theme') as 'Dark'|'Light')||'Dark')
  const [defaultEditor,setDefaultEditor]=useState<Engine>((localStorage.getItem('mailforge:default-editor') as Engine)||'html')
  const [tab,setTab]=useState<'html'|'css'|'source'>('html')
  const [form,setForm]=useState({id:'',name:'',host:'',port:587,username:'',password:'',encryption:'STARTTLS',auth_method:'PLAIN',connect_timeout_ms:30000,read_timeout_ms:30000,verify_tls:true,is_default:true})
  const [fontSize,setFontSize]=useState(editorFontSize)
  const [minimap,setMinimap]=useState(minimapEnabled)
  const [themeChoice,setThemeChoice]=useState(theme)
  const [defaultChoice,setDefaultChoice]=useState(defaultEditor)

  function navigateTo(next:Page) {
    setPage(next)
    if (next === 'html' || next === 'amp') setEngine(next)
  }

  useEffect(() => {
    refreshProfiles()
    refreshHistory()
    loadTemplates()
  },[])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 5000)
    return () => window.clearTimeout(timer)
  },[toast])

  useEffect(() => {
    document.documentElement.dataset.theme=theme.toLowerCase()
  },[theme])

  async function refreshProfiles() {
    if (isTauri()) {
      try { setProfiles(await tauri<any[]>('smtp_profiles')) } catch { setProfiles([]) }
    } else {
      try { setProfiles(JSON.parse(localStorage.getItem('mailforge:web-profiles')||'[]')) } catch { setProfiles([]) }
    }
  }
  async function refreshHistory() {
    if (isTauri()) {
      try { setHistory(await tauri<any[]>('email_history')) } catch { setHistory([]) }
    } else {
      try { setHistory(JSON.parse(localStorage.getItem('mailforge:web-history')||'[]')) } catch { setHistory([]) }
    }
  }
  function loadTemplates() {
    try { setTemplates(JSON.parse(localStorage.getItem('mailforge:templates')||'[]')) } catch { setTemplates([]) }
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
    return (amp || '<body style="font-family:sans-serif;padding:24px">AMP source is empty</body>')
      .replace(/<script\b[^>]*src=["']https:\/\/cdn\.ampproject\.org\/v0\.js["'][^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*amp4email-boilerplate[^>]*>[\s\S]*?<\/style>/gi, '')
  },[engine,html,css,amp,darkPreview])

  function notify(message:string) { setToast(message) }

  async function saveDraft() {
    const key = `mailforge:draft:${engine}`
    localStorage.setItem(key, JSON.stringify({composer,html,css,amp,ampCss,attachments:attachments.map(a=>({filename:a.filename,mime_type:a.mime_type}))}))
    notify('Draft saved locally')
  }

  function loadDraft() {
    try {
      const saved=JSON.parse(localStorage.getItem(`mailforge:draft:${engine}`)||'null')
      if(!saved){notify(`No ${engine.toUpperCase()} draft saved`);return}
      setComposer(saved.composer||composer)
      if(saved.html)setHtml(saved.html)
      if(saved.css)setCss(saved.css)
      if(saved.amp)setAmp(saved.amp)
      if(saved.ampCss)setAmpCss(saved.ampCss)
      setAttachments(saved.attachments||[])
      notify('Draft loaded')
    } catch { notify('Could not load draft') }
  }

  async function sendTest() {
    try {
      if (!composer.senderEmail || !composer.recipients) throw new Error('Sender email and at least one recipient are required')
      if (!isTauri()) {
        const record = {
          id: crypto.randomUUID(),
          engine,
          subject: composer.subject || 'MAILFORGE test',
          recipients: composer.recipients,
          status: 'preview',
          smtp_response: 'Browser mode: SMTP delivery requires the desktop app',
          created_at: new Date().toISOString(),
        }
        const next=[record,...history].slice(0,500)
        localStorage.setItem('mailforge:web-history',JSON.stringify(next))
        setHistory(next)
        notify('Preview recorded. SMTP delivery is available in the desktop app.')
        return
      }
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
        <button className={`tab ${engine==='html'?'active':''}`} onClick={()=>navigateTo('html')}>HTML Engine</button>
        <button className={`tab ${engine==='amp'?'active':''}`} onClick={()=>navigateTo('amp')}>AMP Engine</button>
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
        <button className="btn" onClick={loadDraft}>Load draft</button>
        <button className="btn" onClick={saveDraft}>Save draft</button>
        <button className="btn-primary btn" onClick={sendTest}><Send size={14}/> Send / Test</button>
      </div>
    </div>
  }

  function EditorPage({ampMode=false}:{ampMode?:boolean} = {}) {
    const modeEngine=ampMode?'amp':'html'
    async function validate() {
      try {
        if (!isTauri()) {
          if(modeEngine==='amp') {
            const errors:string[]=[]
            if(!/<html[^>]*amp4email/i.test(amp)) errors.push('Missing <html amp4email> attribute')
            if(!amp.includes('cdn.ampproject.org/v0.js')) errors.push('Missing AMP runtime script')
            if(!/<head[\s>]/i.test(amp)||!/<\/head>/i.test(amp)) errors.push('AMP document needs a head section')
            if(!/<body[\s>]/i.test(amp)||!/<\/body>/i.test(amp)) errors.push('AMP document needs a body section')
            notify(errors.length?'AMP validation failed: '+errors.join(' | '):'AMP source passed browser structural validation')
          } else {
            const errors:string[]=[]
            if(!/<html[\s>]/i.test(html)||!/<\/html>/i.test(html)) errors.push('Missing html document wrapper')
            if(!/<body[\s>]/i.test(html)||!/<\/body>/i.test(html)) errors.push('Missing body section')
            notify(errors.length?'HTML validation failed: '+errors.join(' | '):'HTML/CSS passed browser structural validation')
          }
          return
        }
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
              if(tab==='css'){
                if(modeEngine==='amp')setAmpCss(value||'')
                else setCss(value||'')
              } else if(tab==='source'||tab==='html'){
                if(modeEngine==='amp')setAmp(value||'')
                else setHtml(value||'')
              }
            }}
            options={{fontSize:editorFontSize,minimap:{enabled:minimapEnabled},wordWrap:'on',automaticLayout:true,formatOnPaste:true}}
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
    async function save() {
      try {
        if (!isTauri()) {
          if(!form.name.trim()||!form.host.trim()) throw new Error('Profile name and SMTP host are required')
          const profile={
            ...form,
            id:form.id||crypto.randomUUID(),
            password:undefined,
            is_default:form.is_default,
          }
          const next=(JSON.parse(localStorage.getItem('mailforge:web-profiles')||'[]') as any[])
            .map(p=>profile.is_default?{...p,is_default:false}:p)
            .filter(p=>p.id!==profile.id)
          localStorage.setItem('mailforge:web-profiles',JSON.stringify([profile,...next]))
          await refreshProfiles()
          setForm({...form,id:'',name:'',host:'',username:'',password:''})
          notify('SMTP profile settings saved locally; password is never stored in browser mode')
          return
        }
        await tauri('smtp_profile_save',{input:form})
        await refreshProfiles(); notify('SMTP profile saved')
      } catch(e){notify(String(e))}
    }
    async function test(id:string) {
      if (!isTauri()) { notify('SMTP testing requires the desktop app. The browser cannot establish direct SMTP connections.'); return }
      try { notify(await tauri<string>('smtp_test',{profileId:id})) } catch(e){notify(String(e))}
    }
    async function remove(id:string) {
      if (!isTauri()) {
        const next=profiles.filter(p=>p.id!==id)
        localStorage.setItem('mailforge:web-profiles',JSON.stringify(next))
        await refreshProfiles()
        notify('SMTP profile removed')
        return
      }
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
              <button className="btn" onClick={()=>{setForm({...form,id:p.id,name:p.name,host:p.host,port:p.port,username:p.username||'',password:'',encryption:p.encryption||'STARTTLS',auth_method:p.auth_method||'PLAIN',connect_timeout_ms:p.connect_timeout_ms||30000,read_timeout_ms:p.read_timeout_ms||30000,verify_tls:p.verify_tls!==false,is_default:!!p.is_default})}}>Edit</button>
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
        <div className="card"><h3 style={{marginTop:0}}>Quick actions</h3><div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="btn-primary btn" onClick={()=>navigateTo('html')}><Plus size={14}/> HTML email</button><button className="btn" onClick={()=>navigateTo('amp')}><Plus size={14}/> AMP email</button><button className="btn" onClick={()=>navigateTo('smtp')}><Server size={14}/> SMTP</button></div></div>
        <div className="card"><h3 style={{marginTop:0}}>SMTP connection</h3><div style={{display:'flex',alignItems:'center',gap:8}}><span className="status-dot"/><span>{profiles.length?'Profiles configured':'No profile configured'}</span></div></div>
      </div>
      <div className="card" style={{marginTop:14}}><h3 style={{marginTop:0}}>Recent activity</h3><table className="table"><thead><tr><th>Engine</th><th>Subject</th><th>Recipients</th><th>Status</th><th>Time</th></tr></thead><tbody>{history.slice(0,8).map(h=><tr key={h.id}><td><span className="badge">{h.engine.toUpperCase()}</span></td><td>{h.subject}</td><td>{h.recipients}</td><td><span className={`badge ${h.status==='accepted'?'success':'failed'}`}>{h.status}</span></td><td>{new Date(h.created_at).toLocaleString()}</td></tr>)}</tbody></table></div>
    </>
  }

  function SimpleTablePage({kind}:{kind:'history'|'queue'|'templates'}) {
    if(kind==='history') return <><h1 className="title">Email History</h1><p className="subtitle">Persisted submission history</p><div className="card"><table className="table"><thead><tr><th>ID</th><th>Engine</th><th>Subject</th><th>Recipients</th><th>Status</th><th>SMTP response</th><th>Time</th></tr></thead><tbody>{history.map(h=><tr key={h.id}><td className="mono">{h.id.slice(0,8)}</td><td>{h.engine}</td><td>{h.subject}</td><td>{h.recipients}</td><td><span className={`badge ${h.status==='accepted'?'success':h.status==='preview'?'':'failed'}`}>{h.status}</span></td><td>{h.smtp_response||'—'}</td><td>{new Date(h.created_at).toLocaleString()}</td></tr>)}</tbody></table></div></>
    if(kind==='queue') {
      let queue:any[]=[]
      try { queue=JSON.parse(localStorage.getItem('mailforge:web-queue')||'[]') } catch { queue=[] }
      function queuePreview() {
        if(!composer.subject&&!composer.recipients){notify('Add a subject and recipient before queueing a preview');return}
        const next=[{id:crypto.randomUUID(),subject:composer.subject||'Untitled email',recipients:composer.recipients,status:isTauri()?'Ready for desktop worker':'Browser preview only',attempts:0,createdAt:new Date().toISOString()},...queue]
        localStorage.setItem('mailforge:web-queue',JSON.stringify(next))
        notify('Preview queued locally')
        setPage('queue')
      }
      return <><h1 className="title">Queue Manager</h1><p className="subtitle">{isTauri()?'Asynchronous delivery jobs are controlled through the desktop runtime':'Browser mode stores preview jobs locally; real SMTP delivery requires the desktop app'}</p><div className="card" style={{marginBottom:14}}><button className="btn-primary btn" onClick={queuePreview}><Plus size={14}/> Queue current email</button></div><div className="card"><table className="table"><thead><tr><th>Job ID</th><th>Subject</th><th>Recipients</th><th>Status</th><th>Attempts</th></tr></thead><tbody>{queue.map(job=><tr key={job.id}><td className="mono">{job.id.slice(0,8)}</td><td>{job.subject}</td><td>{job.recipients}</td><td><span className="badge">{job.status}</span></td><td>{job.attempts}</td></tr>)}</tbody></table>{queue.length===0&&<p className="subtitle" style={{marginTop:16}}>No queued jobs</p>}</div></>
    }
    function saveTemplate() {
      const name=window.prompt('Template name',`${engine.toUpperCase()} email template`)
      if(!name?.trim())return
      const record:TemplateRecord={id:crypto.randomUUID(),name:name.trim(),engine,html,css,amp,ampCss,updatedAt:new Date().toISOString()}
      const next=[record,...templates]
      localStorage.setItem('mailforge:templates',JSON.stringify(next))
      setTemplates(next)
      notify('Template saved')
    }
    function loadTemplate(record:TemplateRecord) {
      setEngine(record.engine); setHtml(record.html); setCss(record.css); setAmp(record.amp); setAmpCss(record.ampCss)
      navigateTo(record.engine==='amp'?'amp':'html')
      notify(`Loaded template: ${record.name}`)
    }
    function deleteTemplate(id:string) {
      const next=templates.filter(template=>template.id!==id)
      localStorage.setItem('mailforge:templates',JSON.stringify(next))
      setTemplates(next)
      notify('Template deleted')
    }
    return <><h1 className="title">Templates</h1><p className="subtitle">Reusable email sources saved on this browser or device</p><div className="card" style={{display:'flex',gap:8,marginBottom:14}}><button className="btn-primary btn" onClick={saveTemplate}><Plus size={14}/> Save current email</button></div><div className="card"><table className="table"><thead><tr><th>Name</th><th>Engine</th><th>Updated</th><th></th></tr></thead><tbody>{templates.map(template=><tr key={template.id}><td>{template.name}</td><td><span className="badge">{template.engine.toUpperCase()}</span></td><td>{new Date(template.updatedAt).toLocaleString()}</td><td style={{textAlign:'right',display:'flex',gap:6,justifyContent:'flex-end'}}><button className="btn" onClick={()=>loadTemplate(template)}>Load</button><button className="btn btn-danger" onClick={()=>deleteTemplate(template.id)}><Trash2 size={14}/></button></td></tr>)}</tbody></table>{templates.length===0&&<p className="subtitle" style={{marginTop:16}}>No saved templates</p>}</div></>
  }

  function SettingsPage() {
    function saveSettings() {
      localStorage.setItem('mailforge:font-size',String(fontSize))
      localStorage.setItem('mailforge:minimap',String(minimap))
      localStorage.setItem('mailforge:theme',themeChoice)
      localStorage.setItem('mailforge:default-editor',defaultChoice)
      setEditorFontSize(fontSize)
      setMinimapEnabled(minimap)
      setTheme(themeChoice)
      setDefaultEditor(defaultChoice)
      notify('Settings saved')
    }
    return <><h1 className="title">Settings</h1><p className="subtitle">Application, editor, SMTP, security, and storage preferences</p><div className="grid grid-2">
      <div className="card"><h3 style={{marginTop:0}}>General</h3><div className="field"><label>Theme</label><select className="input" value={themeChoice} onChange={e=>setThemeChoice(e.target.value as 'Dark'|'Light')}><option>Dark</option><option>Light</option></select></div><div className="field"><label>Default editor</label><select className="input" value={defaultChoice} onChange={e=>setDefaultChoice(e.target.value as Engine)}><option value="html">HTML</option><option value="amp">AMP</option></select></div><button className="btn-primary btn" onClick={saveSettings}>Save settings</button></div>
      <div className="card"><h3 style={{marginTop:0}}>Editor</h3><div className="field"><label>Font size</label><input className="input" type="number" min={10} max={24} value={fontSize} onChange={e=>setFontSize(Number(e.target.value))}/></div><label style={{display:'flex',gap:8,fontSize:13}}><input type="checkbox" checked={minimap} onChange={e=>setMinimap(e.target.checked)}/> Enable minimap</label><button className="btn-primary btn" style={{marginTop:16}} onClick={saveSettings}>Save settings</button></div>
      <div className="card"><h3 style={{marginTop:0}}>SMTP</h3><div className="field"><label>Retry attempts</label><input className="input" type="number" defaultValue={3}/></div><div className="field"><label>Concurrent connections</label><input className="input" type="number" defaultValue={2}/></div></div>
      <div className="card"><h3 style={{marginTop:0}}>Security & storage</h3><p style={{color:'#94a3b8',fontSize:13}}>Passwords use AES-256-GCM credential encryption. Database is stored in the Tauri application data directory.</p><button className="btn" onClick={()=>{const b=new Blob([JSON.stringify({html,css,amp,ampCss})],{type:'application/json'});const u=URL.createObjectURL(b);const a=document.createElement('a');a.href=u;a.download='mailforge-settings.json';a.click();URL.revokeObjectURL(u)}}>Export settings</button></div>
    </div></>
  }

  const content = page==='dashboard'?Dashboard():
    page==='html'?EditorPage():
    page==='amp'?EditorPage({ampMode:true}):
    page==='smtp'?SmtpPage():
    page==='settings'?SettingsPage():
    page==='about'?<><h1 className="title">MAILFORGE STUDIO</h1><p className="subtitle">Advanced HTML & AMP Email Composer and SMTP Delivery Platform</p><div className="card"><p>Desktop application built with Tauri 2, Rust, Tokio, Lettre, SQLite, React, TypeScript and Monaco.</p><p style={{color:'#94a3b8'}}>SMTP submission reports acceptance only. Delivery into a recipient inbox cannot be inferred from an SMTP 2xx response.</p></div></>:
    SimpleTablePage({kind:page as 'history'|'queue'|'templates'})

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Mail size={17}/></div><span>MAILFORGE</span></div>
      <nav>{nav.map(item=><button key={item.id} className={`nav-item ${page===item.id?'active':''}`} onClick={()=>navigateTo(item.id)}><item.icon size={17}/><span>{item.label}</span></button>)}</nav>
    </aside>
    <main className="main">
      <header className="topbar"><div style={{display:'flex',alignItems:'center',gap:8,color:'#94a3b8',fontSize:12}}><span>Workspace</span><ChevronRight size={14}/><span style={{color:'#e5edf7'}}>{nav.find(n=>n.id===page)?.label}</span></div><span className="badge">{isTauri()?'Desktop':'Browser preview'}</span></header>
      <div className="page">{content}</div>
    </main>
    {toast&&<div className="toast">{toast}</div>}
  </div>
}
