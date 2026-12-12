// Modo Adaptativo, páginas y separación de contenedores en la aplicación REAL (piloto aislado con datos ficticios).
// Comprueba tamaño, páginas, orden, separación, pantalla y posición guardada. Crea «Caso A», «Caso B» y «Caso C».
//   node bench/Test-ContainerFlow.mjs <puerto DevTools> <carpeta temporal del piloto> <ruta de NexSpace.CorePilot.exe>
import { spawn } from "node:child_process"; import { writeFileSync, mkdirSync } from "node:fs"; import { join } from "node:path"; import readline from "node:readline";
import { connect, delay, until } from "./devtools.mjs";
const [port, data, exe] = process.argv.slice(2);
if (!/NexSpace-Phase4-pilot-[0-9a-f]{32}$/.test(data ?? "")) throw new Error("Solo en la carpeta temporal de un piloto aislado.");
mkdirSync(join(data, "ficticios"), { recursive: true });
const py = spawn(exe, ["--floating"], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, NEXSPACE_FLOATING_TEST_DIR: data, NEXSPACE_PILOT_SESSION_ID: "lab" } });
let seq = 0; const q = new Map();
readline.createInterface({ input: py.stdout }).on("line", (l) => { try { const r = JSON.parse(l); q.get(r.id)?.({ v: r.data, e: r.error }); } catch {} });
const core = ({ file, ...o }) => new Promise((r) => { const path = join(data, "ficticios", file); writeFileSync(path, "ficticio"); q.set(++seq, r); py.stdin.write(JSON.stringify({ v: 2, id: seq, ...o, path }) + String.fromCharCode(10)); });
const pages=async()=>(await(await fetch(`http://localhost:${port}/json`)).json()).filter(p=>p.type==="page");
const open={}; const win=async(end)=>{ if(open[end]) return open[end]; const p=await until(async()=>(await pages()).find(p=>p.url.endsWith("floating="+end)),"sin ventana "+end,20000); return open[end]=await connect(p.webSocketDebuggerUrl); };
const inv=async(page,cmd,a)=>page.read(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)},${JSON.stringify(a)}).then(v=>({v}),e=>({e:String(e)}))`);
const dock=await win("dock"); await inv(dock,"surface",{op:"organize"}); const org=await win("organize"); await delay(800);
const lib=async(op,f={})=>{const r=await inv(org,"library",{request:{op,...f}}); if(r.e) throw Error(op+": "+r.e); return r.v};
const man=()=>lib("manifest"); const m0=await man(); const P=m0.profile?.id??m0.profile;
const gw=(id)=>win(`group_${P}_${id}`); const gop=async(id,op,f={})=>{const r=await inv(await gw(id),"library",{request:{op,profile:P,target:id,...f}}); if(r.e) throw Error(op+": "+r.e); return r.v};
const geo=async()=>(await inv(org,"layout",{op:"geometry"})).v;
const move=async(...l)=>{const r=await inv(org,"layout",{op:"arrange",moves:l.map(([id,x,y])=>({id,x,y}))}); if(r.e) throw Error("arrange "+r.e)};
const look=async(p)=>{const m=await man(); const l=JSON.parse(m.ui.look||"{}"); await lib("setUi",{profile:P,ui:{...m.ui,look:JSON.stringify({v:1,...l,...p})}})};
const create=async(name)=>{const id=await lib("createGroup",{profile:P,name}); await gw(id); await delay(700); return id};
let k=0; const add=async(id,n=1)=>{for(let i=0;i<n;i++){const r=await core({op:"add",profile:P,target:id,category:false,source:"picker",file:`f${process.pid}-${++k}.txt`}); if(r.e) throw Error("add "+r.e)} const g=(await man()).groups.find(g=>g.id===id); await gop(id,"renameGroup",{name:g.name}); await delay(1300)};
const quita=async(id,n=1)=>{for(let i=0;i<n;i++){const r=await gop(id,"page",{offset:0,limit:500,category:false}); const it=r.items?.at(-1)??r.rows?.at(-1); await gop(id,"remove",{item:it.id})} await delay(1300)};
const st=async(id)=>{const g=(await geo()).groups.find(g=>g.id===id); const p=await (await gw(id)).read(`({tiles:document.querySelectorAll("[data-tile]").length,orden:[...document.querySelectorAll("[data-tile]")].map(t=>t.innerText.trim()).join(","),pager:document.querySelectorAll(".nx-pager").length,cols:getComputedStyle(document.querySelector(".nx-grid,.nx-list")||document.body).getPropertyValue("--nx-cols"),pag:document.querySelector(".nx-pager")?.innerText.replace(/\\s+/g," "),cab:(()=>{const b=innerHeight,e=[...document.querySelectorAll("[data-tile]")].at(-1);return e?e.getBoundingClientRect().bottom<=b:true})()})`); return {rect:g?.rect,...p}};
const saved=async(id)=>(await man()).groups.find(g=>g.id===id).placement;
const fin=(c=0)=>{py.kill();process.exit(c)};
let bad=0; const ok=(n,c,d="")=>{if(!c)bad++;console.log((c?"PASS ":"FAIL ")+n+" | "+(typeof d==="string"?d:JSON.stringify(d)))};
const G=await geo(); console.log(JSON.stringify(G.monitors),JSON.stringify(G.dock)); const work=G.monitors.find(m=>m.primary).work, sc=G.monitors.find(m=>m.primary).scale, gap=16*sc;
const rects=async()=>Object.fromEntries((await geo()).groups.map(g=>[g.id,g.rect]));
const sol=(r)=>{const v=Object.values(r);let o=[];for(let i=0;i<v.length;i++)for(let j=0;j<i;j++){const[a,b]=[v[i],v[j]];if(a[0]<b[0]+b[2]&&b[0]<a[0]+a[2]&&a[1]<b[1]+b[3]+gap-1&&b[1]<a[1]+a[3]+gap-1)o.push([a,b])}return o};
const bien=async(n)=>{const r=await rects();const o=sol(r);const f=Object.values(r).filter(a=>a[1]<work[1]||a[1]+a[3]>work[1]+work[3]||a[0]<work[0]||a[0]+a[2]>work[0]+work[2]);ok(n+": sin solapes y dentro de pantalla",!o.length&&!f.length,o.length||f.length?JSON.stringify({o,f}):Object.values(r).map(x=>x.join(",")).join(" / ")); for(const g of (await man()).groups) if(g.shown&&r[g.id]&&(g.placement.x!==r[g.id][0]||g.placement.y!==r[g.id][1])) ok(n+": guardado = pantalla "+g.name,false,[g.placement,r[g.id]]);return r};
await look({sizing:"adaptive"}); for(const g of (await man()).groups) if(g.shown) await lib("show",{profile:P,target:g.id,flag:false});
const a=await create("Caso A"); await gop(a,"rows",{index:8}); await add(a,4); await move([a,30,60]); await delay(500); let s=await st(a); const h1=s.rect[3];
ok("1 cuatro en una fila, sin páginas",s.tiles===4&&!s.pager&&s.cols==="4",s);
for(const p of ["begin","end"]) await inv(await gw(a),"frame",{phase:p,resize:false,dx:0,dy:0}); await delay(800);
const b=await create("Caso B"); await add(b,2); const c=await create("Caso C"); await add(c,1);
await move([a,30,60],[b,30,60+h1+gap],[c,60,60+2*(h1+gap)]); await delay(900); const r0=await bien("columna inicial");
await add(a,1); s=await st(a); ok("2 el quinto abre fila, sin página",s.tiles===5&&!s.pager&&s.rect[3]===h1+86&&s.cab,s);
let r=await bien("2 empuje"); ok("2 separación de 16 px en cadena",r[b][1]===r[a][1]+r[a][3]+gap&&r[c][1]===r[b][1]+r[b][3]+gap&&r[a][1]===60);
const antes=JSON.stringify(r); await delay(1500); ok("2 sin desplazamientos repetidos",JSON.stringify(await rects())===antes);
const orden=s.orden;
await inv(await gw(a),"frame",{phase:"key",resize:true,dx:0,dy:48}); await delay(1300); s=await st(a); ok("5 alto a mano: mismo cálculo",s.tiles===5&&!s.pager&&s.rect[3]===h1+86&&s.orden===orden,s);
for(let i=0;i<2;i++) await inv(await gw(a),"frame",{phase:"key",resize:true,dx:48,dy:0}); await delay(1300); s=await st(a); ok("5 más ancho: 5 columnas, una fila",s.cols==="5"&&s.rect[3]===h1&&!s.pager,s); r=await bien("5"); ok("5 los empujados vuelven a su sitio",r[b][1]===r0[b][1]&&r[c][1]===r0[c][1]);
for(let i=0;i<2;i++) await inv(await gw(a),"frame",{phase:"key",resize:true,dx:-48,dy:0}); await delay(1300); s=await st(a); ok("5 de nuevo estrecho: dos filas",s.cols==="4"&&s.rect[3]===h1+86&&!s.pager,s);
await gop(a,"collapse",{flag:true}); await delay(1000); r=await bien("6 contraído"); ok("6 al contraer suben a su sitio",r[a][3]===52*sc&&r[b][1]===r0[b][1],r[a]);
await gop(a,"collapse",{flag:false}); await delay(1500); r=await bien("6 expandido"); ok("6 al expandir empuja",r[b][1]===r[a][1]+r[a][3]+gap);
let n=5,lim; while(n<60){const k=n<9?4:8; await add(a,k); n+=k; s=await st(a); r=await bien("3 con "+n); console.log("   ",n,"alto",s.rect[3],"tiles",s.tiles,s.pag??"una página"); if(s.pager){lim=s;break}}
ok("3 pagina solo en el límite",!!lim&&lim.rect[1]+lim.rect[3]>300,lim&&{rect:lim.rect,pag:lim.pag}); r=await rects(); const suma=r[a][3]+r[b][3]+r[c][3]+2*gap; ok("3 la columna no tenía sitio para otra fila",!!lim&&suma+86*sc>work[3]-110*sc,{suma,alto:work[3]});
await quita(a,4); s=await st(a); console.log("   tras quitar 4",JSON.stringify({tiles:s.tiles,pag:s.pag,h:s.rect[3]}));
await quita(a,n-4-9); s=await st(a); ok("4 quitar hasta 9: sin indicador, tres filas",s.tiles===9&&!s.pager&&s.rect[3]===h1+172,s);
await quita(a,5); s=await st(a); ok("4 quitar hasta 4: una fila",s.tiles===4&&!s.pager&&s.rect[3]===h1,s); r=await bien("4"); ok("4 vecinos en su sitio",r[b][1]===r0[b][1]);
await quita(a,4); s=await st(a); ok("4 vacío: sin indicador",!s.pager&&!s.tiles,s); await bien("4 vacío"); await add(a,5); s=await st(a); ok("4 rellenar: dos filas",s.tiles===5&&!s.pager&&s.rect[3]===h1+86,s);
await gop(a,"listView",{flag:true}); await delay(1500); s=await st(a); ok("lista: 5 filas sin páginas",!s.pager&&s.tiles===5&&s.cab,s); await bien("lista"); await gop(a,"listView",{flag:false}); await delay(1500);
for(const m of ["uniform","custom","adaptive"]){await look({sizing:m});await delay(1800);s=await st(a);console.log("   modo",m,JSON.stringify({rect:s.rect,pag:s.pag,tiles:s.tiles}));await bien("modo "+m)} ok("modos: adaptativo otra vez en dos filas",s.rect[3]===h1+86&&!s.pager,s);
// bloqueado
await quita(a,1); r=await rects(); await gop(b,"lock",{flag:true}); await delay(1500); const rb=(await rects())[b]; ok("7 bloquear no mueve (NexCore guarda 220 px como mínimo)",rb[0]===r[b][0]&&rb[1]===r[b][1]&&rb[3]<=Math.max(r[b][3],220),[r[b],rb]);
await add(a,1); r=await bien("7 crece sobre bloqueado"); s=await st(a); ok("7 el bloqueado no se mueve; el otro sube",JSON.stringify(r[b])===JSON.stringify(rb)&&!s.pager,r[a]);
await add(a,8); s=await st(a); r=await bien("7 sin sitio encima del bloqueado"); ok("7 sin sitio: pagina y no lo tapa",JSON.stringify(r[b])===JSON.stringify(rb),{rect:s.rect,pag:s.pag});
await quita(a,8); await gop(b,"lock",{flag:false}); await delay(1500);
// borde inferior
await quita(a,1); await move([a,30,60],[b,900,60],[c,900,400]); await move([a,30,work[1]+work[3]-h1]); await delay(900); await add(a,1); s=await st(a); ok("7 abajo del todo: crece hacia arriba",!s.pager&&s.rect[3]===h1+86&&s.rect[1]+s.rect[3]<=work[1]+work[3],s);
await bien("7 borde"); await move([a,30,60],[b,30,400],[c,30,600]); await delay(800);
console.log(bad?bad+" FAIL":"Todo PASS"); fin(bad?1:0);
