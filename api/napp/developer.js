import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { del } from "@vercel/blob";
const OWNER_EMAIL="kallxbussines@gmail.com";
const DATABASE_URL=process.env.FIREBASE_DATABASE_URL||"https://nexos-5ca09-default-rtdb.asia-southeast1.firebasedatabase.app";
const OWNER="kallxbussines23",REPO="OperasiSystem",BRANCH="main";
const API_ROOT="https://api.github.com/repos/"+OWNER+"/"+REPO+"/contents";
const key=v=>String(v).replace(/[.#$/]/g,"_").replaceAll("[","_").replaceAll("]","_");
function compareVersion(a,b){const x=String(a||"0").split(/[.+-]/).slice(0,3).map(Number),y=String(b||"0").split(/[.+-]/).slice(0,3).map(Number);for(let i=0;i<3;i++){const delta=(x[i]||0)-(y[i]||0);if(delta)return delta;}return String(a).localeCompare(String(b));}
const send=(res,status,data)=>res.status(status).json(data);
function admin(){
 const raw=process.env.FIREBASE_SERVICE_ACCOUNT||(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64?Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64,"base64").toString("utf8"):"");
 if(!raw)throw new Error("FIREBASE_SERVICE_ACCOUNT belum tersedia.");
 const service=JSON.parse(raw);
 const app=getApps().find(x=>x.name==="nexos-admin")||initializeApp({credential:cert(service),databaseURL:DATABASE_URL},"nexos-admin");
 return {auth:getAuth(app),db:getDatabase(app)};
}
async function userFrom(req){
 const header=req.headers.authorization||"";
 if(!header.startsWith("Bearer "))throw new Error("Login diperlukan.");
 const decoded=await admin().auth.verifyIdToken(header.slice(7));
 if(!decoded.email||!decoded.email_verified)throw new Error("Email developer harus diverifikasi.");
 return decoded;
}
async function github(path,token,options={}){
 const response=await fetch(API_ROOT+"/"+path.split("/").map(encodeURIComponent).join("/"),{...options,headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",...(options.headers||{})}});
 if(response.status===404)return null;const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.message||"GitHub API error "+response.status);return data;
}
async function loadCatalog(token){
 const file=await github("NAPP/catalog.json",token);if(!file?.content)throw new Error("Katalog Global NAPP tidak ditemukan.");
 const parsed=JSON.parse(Buffer.from(file.content.replace(/\\s/g,""),"base64").toString("utf8"));
 return {file,data:{...parsed,apps:Array.isArray(parsed.apps)?parsed.apps:[]}};
}
async function saveCatalog(file,data,token){
 const content=Buffer.from(JSON.stringify(data,null,2)+"\\n").toString("base64");
 await github("NAPP/catalog.json",token,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:"Manage NexOS developer package catalog",content,branch:BRANCH,sha:file.sha})});
}
export default async function handler(req,res){
 if(!["GET","DELETE"].includes(req.method)){res.setHeader("Allow","GET, DELETE");return send(res,405,{error:"Method not allowed."});}
 try{
  const user=await userFrom(req),{db}=admin(),token=process.env.GITHUB_TOKEN;if(!token)throw new Error("GITHUB_TOKEN belum tersedia.");
  const loaded=await loadCatalog(token),file=loaded.file,data=loaded.data,owners=db.ref("nappOwners");
  if(user.email.toLowerCase()===OWNER_EMAIL){
   const updates={};
   for(const app of data.apps){if(!app?.id)continue;const snap=await owners.child(key(app.id)).get();if(!snap.exists())updates[key(app.id)]={uid:user.uid,email:user.email,claimedAt:new Date().toISOString()};}
   if(Object.keys(updates).length)await owners.update(updates);
   await db.ref("developers/"+user.uid).update({email:user.email,displayName:user.name||"NexOS Developer",updatedAt:new Date().toISOString()});
  }
  if(req.method==="GET"){
   const snapshot=await owners.get(),owned=snapshot.val()||{};
   const latest=new Map();\n   for(const app of data.apps){if(owned[key(app.id)]?.uid!==user.uid)continue;const current=latest.get(app.id);if(!current||compareVersion(app.version,current.version)>0)latest.set(app.id,app);}\n   return send(res,200,{ok:true,apps:Array.from(latest.values()).sort((a,b)=>a.name.localeCompare(b.name))});
  }
  const id=req.body?.id;
  if(typeof id!=="string"||!/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(id))return send(res,400,{error:"App ID tidak valid."});
  const owner=await owners.child(key(id)).get();if(!owner.exists()||owner.val()?.uid!==user.uid)return send(res,403,{error:"Akun ini bukan pemilik package tersebut."});
  const record=await db.ref("nappPackages/"+key(id)).get();
  const urls=Object.values(record.val()||{}).map(item=>item?.url).filter(url=>typeof url==="string"&&url.includes(".public.blob.vercel-storage.com/"));
  for(const url of urls)await del(url,{token:process.env.BLOB_READ_WRITE_TOKEN});
  data.apps=data.apps.filter(app=>app.id!==id);await saveCatalog(file,data,token);
  await db.ref("nappPackages/"+key(id)).remove();await owners.child(key(id)).remove();
  return send(res,200,{ok:true,message:"Package dihapus dari katalog dan penyimpanan Blob."});
 }catch(error){console.error("NAPP developer API:",error);return send(res,401,{error:error instanceof Error?error.message:"Developer request gagal."});}
}
