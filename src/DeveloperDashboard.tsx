import { useEffect, useRef, useState } from "react";
import { createUserWithEmailAndPassword, onAuthStateChanged, sendEmailVerification, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { upload } from "@vercel/blob/client";
import { ArrowLeft, Boxes, CloudUpload, LogOut, Package, RefreshCw, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { auth } from "./firebase";
import { inspectNappArchive } from "./napp/archive";
type AppPackage={id:string;name:string;version:string;description?:string;developer?:string;size?:number;publishedAt?:string};
type Props={onBack:()=>void;onNotice:(kind:"success"|"error",message:string)=>void};
const API="/api/napp/developer";
export default function DeveloperDashboard({onBack,onNotice}:Props){
 const [user,setUser]=useState<User|null>(auth.currentUser),[checking,setChecking]=useState(true),[mode,setMode]=useState<"login"|"register">("login");
 const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[busy,setBusy]=useState(false),[apps,setApps]=useState<AppPackage[]>([]),[file,setFile]=useState<File|null>(null),[loading,setLoading]=useState(false);
 const fileRef=useRef<HTMLInputElement>(null);
 useEffect(()=>onAuthStateChanged(auth,next=>{setUser(next);setChecking(false);}),[]);
 async function api(method:"GET"|"DELETE",body?:unknown){
  if(!auth.currentUser)throw new Error("Silakan login kembali.");
  const token=await auth.currentUser.getIdToken(true);
  const response=await fetch(API,{method,headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},...(body?{body:JSON.stringify(body)}:{})});
  const raw=await response.text();let result:any={};try{result=raw?JSON.parse(raw):{};}catch{result={};}if(!response.ok){const detail=typeof result.error==="string"?result.error:raw.trim().slice(0,500);const log={time:new Date().toISOString(),endpoint:API,method,status:response.status,statusText:response.statusText,requestId:response.headers.get("X-NexOS-Request-Id"),response:result.diagnostic||raw.slice(0,4000)};const formatted=JSON.stringify(log,null,2);console.error("[NEXOS_DEVELOPER_DASHBOARD_DIAGNOSTIC]",log);setDiagnostic(formatted);throw new Error("API HTTP "+response.status+(detail?": "+detail:" — "+response.statusText));}setDiagnostic("");return result;
 }
 async function refresh(){if(!auth.currentUser)return;setLoading(true);try{const result=await api("GET");setApps(Array.isArray(result.apps)?result.apps:[]);}catch(e){onNotice("error",e instanceof Error?e.message:"Gagal memuat package.");}finally{setLoading(false);}}
 useEffect(()=>{if(user?.emailVerified)void refresh();else setApps([]);},[user?.uid,user?.emailVerified]);
 async function authenticate(){
  if(!email.trim()||!password){onNotice("error","Masukkan email dan password.");return;}setBusy(true);
  try{if(mode==="register"){const c=await createUserWithEmailAndPassword(auth,email.trim(),password);await sendEmailVerification(c.user);await signOut(auth);setMode("login");onNotice("success","Akun dibuat. Verifikasi email dari Firebase, lalu login.");}
  else{const c=await signInWithEmailAndPassword(auth,email.trim(),password);await c.user.reload();if(!c.user.emailVerified){await sendEmailVerification(c.user);await signOut(auth);throw new Error("Email belum diverifikasi. Tautan verifikasi baru dikirim.");}setUser(auth.currentUser);onNotice("success","Login developer berhasil.");}}
  catch(e){onNotice("error",e instanceof Error?e.message:"Autentikasi gagal.");}finally{setBusy(false);}
 }
 async function publish(){
  if(!file||!user)return;if(!file.name.toLowerCase().endsWith(".napp")){onNotice("error","Pilih file .napp.");return;}setBusy(true);
  try{await inspectNappArchive(file);const token=await user.getIdToken(true);
   const blob=await upload("napp-uploads/"+file.name.replace(/[^a-zA-Z0-9._-]/g,"-"),file,{access:"public",handleUploadUrl:"/api/napp/upload",multipart:file.size>5*1024*1024,clientPayload:token});
   const response=await fetch("/api/napp/publish",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({blobUrl:blob.url})});
   const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||"Publish gagal.");
   onNotice("success",result.message||"Package berhasil dipublikasikan.");setFile(null);if(fileRef.current)fileRef.current.value="";await refresh();
  }catch(e){onNotice("error",e instanceof Error?e.message:"Upload gagal.");}finally{setBusy(false);}
 }
 async function remove(app:AppPackage){if(!window.confirm("Hapus "+app.name+" ("+app.id+") dari Global NAPP?"))return;setBusy(true);try{await api("DELETE",{id:app.id});onNotice("success",app.name+" berhasil dihapus.");await refresh();}catch(e){onNotice("error",e instanceof Error?e.message:"Gagal menghapus.");}finally{setBusy(false);}}
 return <section className="dev-dashboard">
  <div className="dev-top"><button className="back-button" onClick={onBack}><ArrowLeft size={17}/> HOME</button><span className="builder-code">NEXOS NETWORK / DEVELOPER PORTAL</span></div>
  <div className="dev-hero"><div><p className="eyebrow"><ShieldCheck size={13}/> VERIFIED DEVELOPER SPACE</p><h1>DEV <em>DASHBOARD.</em></h1><p>Publish, update, and manage your NexOS applications.</p></div><div className="dev-total"><strong>{String(apps.length).padStart(2,"0")}</strong><span>YOUR<br/>PACKAGES</span></div></div>
  {checking?<div className="store-empty">CHECKING SESSION...</div>:!user?<div className="dev-auth">
   <div className="dev-auth-head"><UserRound size={22}/><div><span className="section-kicker">DEVELOPER IDENTITY</span><h2>{mode==="login"?"WELCOME BACK":"CREATE ACCOUNT"}</h2></div></div>
   <label>EMAIL ADDRESS<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="developer@example.com"/></label>
   <label>PASSWORD<input type="password" autoComplete={mode==="login"?"current-password":"new-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your password"/></label>
   <button className="install-button" disabled={busy} onClick={()=>void authenticate()}>{busy?"PLEASE WAIT...":mode==="login"?"LOGIN TO DASHBOARD":"CREATE DEVELOPER ACCOUNT"}</button>
   <p className="dev-auth-note">Email verification is required before publishing or managing packages.</p>
   <button className="dev-switch" onClick={()=>setMode(mode==="login"?"register":"login")}>{mode==="login"?"NEW DEVELOPER? CREATE ACCOUNT":"ALREADY REGISTERED? LOGIN"}</button>
  </div>:!user.emailVerified?<div className="dev-auth"><h2>VERIFY YOUR EMAIL</h2><p>Verifikasi email {user.email} terlebih dahulu, lalu login kembali.</p><button className="outline-button" onClick={async()=>{await sendEmailVerification(user);onNotice("success","Email verifikasi dikirim.");}}>RESEND VERIFICATION</button><button className="dev-switch" onClick={()=>void signOut(auth)}>SIGN OUT</button></div>:<>
   <div className="dev-account"><div><span className="section-kicker">SIGNED IN AS</span><strong>{user.email}</strong><small><ShieldCheck size={12}/> VERIFIED DEVELOPER</small></div><button className="outline-button" onClick={()=>void signOut(auth)}><LogOut size={15}/> SIGN OUT</button></div>
   <div className="dev-publish"><div><span className="section-kicker">PACKAGE CHANNEL / SECURE UPLOAD</span><h2>PUBLISH <b>OR UPDATE</b></h2><p>App ID yang sama akan memperbarui listing milik akun ini, bukan membuat kartu duplikat.</p></div>
    <input ref={fileRef} type="file" accept=".napp,application/zip" className="store-file-input" onChange={e=>setFile(e.target.files?.[0]||null)}/>
    <button className="outline-button" onClick={()=>fileRef.current?.click()}><Package size={15}/>{file?file.name:"SELECT .NAPP FILE"}</button>
    <button className="install-button" disabled={busy||!file} onClick={()=>void publish()}><CloudUpload size={16}/>{busy?"PROCESSING...":"PUBLISH PACKAGE"}</button><p className="publisher-security">Maximum 50 MB · Validated package · Stored in Vercel Blob.</p>
   </div>
   {diagnostic&&<pre className="dev-diagnostic-log" role="alert">{diagnostic}</pre>}
   <div className="dev-list-head"><div><span className="section-kicker">OWNERSHIP / PRIVATE INVENTORY</span><h2>MY <b>APPLICATIONS</b></h2></div><button className="outline-button" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={14}/> REFRESH</button></div>
   {loading?<div className="store-empty">LOADING YOUR PACKAGES...</div>:apps.length===0?<div className="store-empty"><Boxes size={24}/> BELUM ADA PACKAGE YANG DIMILIKI AKUN INI.</div>:<div className="dev-app-grid">{apps.map(app=><article className="dev-app-card" key={app.id}><div className="dev-app-top"><Package size={20}/><span>v{app.version}</span></div><h3>{app.name}</h3><p>{app.id}</p><small>{app.size?(app.size/1024).toFixed(1)+" KB":"Package"} · {app.publishedAt?new Date(app.publishedAt).toLocaleDateString("id-ID"):"Published"}</small><button className="dev-delete" disabled={busy} onClick={()=>void remove(app)}><Trash2 size={14}/> DELETE PACKAGE</button></article>)}</div>}
  </>}
  <div className="store-foot"><ShieldCheck size={14}/> PACKAGE OWNERSHIP IS VERIFIED SERVER-SIDE. OTHER DEVELOPERS CANNOT MANAGE YOUR APPS.</div>
 </section>;
}
