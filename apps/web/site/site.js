{
const $ = id => document.getElementById(id), todos = (s, e = document) => [...e.querySelectorAll(s)], raiz = document.documentElement;
const suave = u => u*u*(3-2*u), espera = ms => new Promise(r => setTimeout(r,ms));
const palavras = t => { let n = 0; return t.split('|').map(l => l.split(' ').map(p => `<span class="w"><i style="--n:${n++}">${p}</i></span>`).join(' ')).join(' <br>'); };

/* ================= abertura ================= */
const CENAS = [
 {img:'caminho', nome:'O caminho', frase:'Um cantinho no meio do verde', sub:HORARIO.texto[0].toUpperCase()+HORARIO.texto.slice(1)+', em Mury, Nova Friburgo', dur:7.5, c:[.485,.475], foco:[.47,.47], tipo:0, curva:u=>.42*u+.58*u*u*u,
  de:{x:.05,y:.03,z:0,zoom:1.04}, ate:{x:-.02,y:0,z:1.02,zoom:1.62}},
 {img:'casa', nome:'A casa', frase:'Parece a casa da gente', sub:'Casa de madeira, jardim e poucas mesas', dur:6, c:[.5,.46], foco:[.35,.5], tipo:1, curva:u=>u,
  de:{x:.13,y:.01,z:-.02,zoom:1.05}, ate:{x:-.12,y:-.03,z:.62,zoom:1.05}},
 {img:'camarao', nome:'Camarão grelhado', frase:'Camarão|grelhado', sub:'com açafrão e creme de baroa', dur:6, c:[.55,.35], foco:[.5,.42], tipo:2, vapor:1, curva:u=>u,
  de:{x:.2,y:.07,z:-.04,zoom:1.06,f:.12,ap:.055}, ate:{x:-.16,y:-.03,z:.12,zoom:1.06,f:.55,ap:.007}},
 {img:'massa', nome:'Massa Empório', frase:'Massa|Empório', sub:'com camarões', dur:6, c:[.48,.42], foco:[.47,.42], tipo:2, vapor:1, curva:u=>u,
  de:{x:-.2,y:.08,z:.14,zoom:1.05,f:.12,ap:.055}, ate:{x:.16,y:-.02,z:-.04,zoom:1.05,f:.52,ap:.007}},
 {img:'truta', nome:'Truta grelhada', frase:'Truta|grelhada', sub:'com amêndoas e batatas gratinadas', dur:6, c:[.5,.6], foco:[.52,.78], tipo:2, vapor:1, curva:u=>u,
  de:{x:.18,y:.1,z:-.04,zoom:1.05,f:.12,ap:.055}, ate:{x:-.14,y:0,z:.13,zoom:1.05,f:.46,ap:.007}},
];
// no computador a foto ocupa a tela toda: recorte largo, menos aproximação e a foto maior (-g)
const NO_PC = {
 caminho:{foco:[.5,.5], c:[.5,.47], g:'-g', neblina:2.4, dur:7.5, curva:u=>u*u*(3-2*u)*.6+u*.4, de:{x:.05,y:.02,z:0,zoom:1.06}, ate:{x:-.03,y:0,z:.4,zoom:1.14}},
 casa:{foco:[.5,.42], c:[.45,.45], g:'-g', de:{x:.12,y:.01,z:0,zoom:1.07}, ate:{x:-.1,y:-.02,z:.34,zoom:1.07}},
 camarao:{foco:[.5,.36], g:'-g', de:{x:.14,y:.05,z:0,zoom:1.07,f:.3,ap:.03}, ate:{x:-.12,y:-.02,z:.1,zoom:1.07,f:.55,ap:.004}},
 massa:{foco:[.5,.42], g:'-g', de:{x:-.14,y:.05,z:.1,zoom:1.07,f:.3,ap:.03}, ate:{x:.12,y:-.02,z:0,zoom:1.07,f:.52,ap:.004}},
 truta:{foco:[.5,.72], g:'-g', de:{x:.14,y:.06,z:0,zoom:1.07,f:.3,ap:.03}, ate:{x:-.1,y:0,z:.1,zoom:1.07,f:.46,ap:.004}},
};
// cor da foto no computador (contraste, saturação, sépia, brilho): a mesma do CSS em .foto img, só que feita dentro da 3D
const COR_CASA = [1.05,1.18,.06,1], COR_PRATO = [1,1.06,0,.94];
const LARGA = matchMedia('(min-width:900px) and (min-height:481px)'), ENORME = matchMedia('(min-width:1400px) and (min-aspect-ratio:7/5)'), LARGAS = CENAS.map(c => ({...c, ...NO_PC[c.img], cor:c.tipo === 2 ? COR_PRATO : COR_CASA})), cena = k => (LARGA.matches ? LARGAS : CENAS)[k];
// tela grande deitada estica a foto de 1600: as duas da casa têm uma de 2240. A mesma conta tá no sizes do index.html, pra não baixar duas
const maior = k => LARGA.matches && ENORME.matches && k < 2 ? '-gg' : cena(k).g;
const PASSA = 1.35;
const foto = $('foto'), frase = $('frase'), passos = $('passos'), abertura = $('inicio');
passos.innerHTML = CENAS.map((c,i)=>`<button class="p" type="button" data-i="${i}" aria-label="${c.nome}"><span><em></em></span></button>`).join('')
 + '<button class="pausa" type="button"></button>';
const barras = todos('em',passos), botoes = todos('.p',passos), pausas = todos('.pausa');
let fechada = null; // enquanto a casa tá fechada, o título da abertura é a notícia, e as cenas não mexem nele
function titulo(t, sub){ frase.innerHTML = '<span>' + palavras(t) + '</span>'; const s = $('sub').cloneNode(false); s.textContent = sub; $('sub').replaceWith(s); }
function escreve(i){
 const c = CENAS[i]; if (!fechada) titulo(c.frase, c.sub);
 botoes.forEach((b,k)=>k===i ? b.setAttribute('aria-current','true') : b.removeAttribute('aria-current'));
 abertura.classList.toggle('prato-na-tela', i > 1);
}
let cam = null, W = 0, H = 0, dedo = [0,0], mira = [0,0];
const pronta = [];
let i = 0, idade = 0, prox = -1, pt = 0, T = 0, antes = 0, parado = false, naTela = true;
const menos = matchMedia('(prefers-reduced-motion: reduce)').matches;
try { parado = menos && localStorage.getItem('emporio-movimento') !== 'sim'; } catch { parado = menos; }
function rotulo(){
 raiz.classList.toggle('parado', parado);
 pausas.forEach(b => { b.setAttribute('aria-label', parado ? 'Dar movimento' : 'Pausar o movimento'); b.innerHTML = `<svg viewBox="0 0 18 18" aria-hidden="true"><path d="${parado ? 'M4 2l12 7-12 7z' : 'M4 2h3.500v14H4zM10.500 2H14v14h-3.500z'}"/></svg>`; });
}
function vai(k){
 if (k === i && prox < 0) { idade = 0; return; }
 if (prox >= 0) { i = prox; idade = pt; }
 if (cam && !pronta[k]) return;
 prox = k; pt = 0; escreve(k);
 if (parado || !cam || fixa) { i = k; idade = parado ? 2.6 : 0; prox = -1; }
 if (!cam) semCena(); else if (fixa) revela(k);
}
// sem WebGL nenhum: a foto do site, sem luz nem movimento
function semCena(){ const im = foto.querySelector('img'); im.removeAttribute('srcset'); im.src = `img/${CENAS[i].img}.webp`; im.alt = CENAS[i].nome; }
function anda(dt){
 idade += dt;
 if (prox >= 0){ pt += dt; if (pt >= PASSA){ i = prox; idade = pt; prox = -1; } }
 else if (idade >= cena(i).dur){ const k = (i+1)%CENAS.length; if (!cam || pronta[k]) vai(k); }
}
const estado = (k, id) => { const c = cena(k); return {c, g:pronta[k], u:c.curva(Math.min(1,id/(c.dur+PASSA))), foca:suave(Math.min(1,id/2.2)), idade:id+(c.neblina||0)}; }; // neblina: começa com ela já meio aberta
const cheias = [];
function desenha(d = 1/60){
 const at = prox >= 0 ? prox : i, id = prox >= 0 ? pt : idade;
 barras.forEach((b,k) => { const v = k < at ? 1 : k > at ? 0 : parado ? 1 : Math.min(1,id/cena(at).dur); if (cheias[k] !== v) b.style.transform = `scaleX(${cheias[k] = v})`; });
 if (!cam || !pronta[i] || fixa) return;
 const segue = 1-Math.exp(-4*d); dedo[0] += (mira[0]-dedo[0])*segue; dedo[1] += (mira[1]-dedo[1])*segue;
 cam.desenha(estado(i,idade), prox >= 0 ? estado(prox,pt) : null, pt/PASSA, T, W, H, dedo[0]*.12, dedo[1]*.08);
}

/* qualidade: começa cheia e, se o aparelho não dá conta, desce um degrau a cada 20 quadros lentos. O último é a foto parada, com a mesma luz da 3D.
   Se foi só um aperto do aparelho, sobe um degrau a cada 8 s lisos. Se cair de novo, tenta só mais uma vez, depois de 30 s */
const DEGRAUS = [1,.78,.6]; let degrau = 0, fixa = false, medindo = false;
// a foto tem uns 2000 pontos à vista: passar de 2,1 milhões de pontos no canvas só pesa, não aparece
const pontos = (w, h, maximo, limite, g) => Math.min(Math.min(devicePixelRatio || 1,maximo)*g, Math.sqrt(limite/(w*h)));
function mede(g = DEGRAUS[degrau]){ W = foto.clientWidth; H = foto.clientHeight; if (!W || !H || !cam) return; const q = pontos(W,H,1.75,2.1e6,g); cam.tamanho(Math.round(W*q),Math.round(H*q)); }
const fixas = [];
function prepara(k){ // desenha a cena uma vez só e guarda
 if (!cam || !pronta[k]) return; mede(1);
 const t = cam.tela, chave = t.width+'x'+t.height; let f = fixas[k]; if (f?.chave === chave) return f.cv;
 if (!f){ f = fixas[k] = {cv:document.createElement('canvas')}; f.cv.className = 'fixa'; f.cv.setAttribute('aria-hidden','true'); foto.append(f.cv); }
 f.chave = chave; f.cv.width = t.width; f.cv.height = t.height; cam.desenha(estado(k,3.2), null, 0, 0, W, H); f.cv.getContext('2d').drawImage(t,0,0); return f.cv;
}
function revela(k){ const cv = prepara(k); if (cv) requestAnimationFrame(() => fixas.forEach(f => { f?.cv.classList.remove('logo'); f?.cv.classList.toggle('agora',f.cv === cv); })); }
function fica(){ // daqui em diante, só foto parada
 if (fixa || !cam) return; fixa = true; if (prox >= 0){ i = prox; idade = pt; prox = -1; }
 const cv = prepara(i); if (foto.classList.contains('cheia')) cv.classList.add('agora','logo'); else revela(i); // no meio da visita troca na hora; na chegada, clareia por cima da foto
 foto.classList.add('parada'); congela();
}
/* conta o tempo dos quadros com a 3D na tela, sem foto subindo e sem rolagem no meio */
let tempos = [], conta20 = 0, pesados = 0, ruins = 0, medias = [], vigia = true, espia = Infinity, lisoDesde = 0, subiu = false, voltas = 0; // só começa a contar depois do teste da chegada
function repara(ms, agora){
 if (!vigia || fixa || agora < espia || ms > 1500 || !(cam && naTela || dona?.ve)){ conta20 = pesados = 0; return; }
 pesados = ms > 100 ? pesados+1 : 0; if (pesados === 3) return fica();
 if (rolando(agora)){ conta20 = 0; return; }
 tempos[conta20] = ms; if (++conta20 < 20) return;
 const m = tempos.sort((a,b) => a-b).slice(0,17).reduce((a,b) => a+b)/17; tempos = []; conta20 = 0; // os três piores ficam de fora: um soluço só não é aparelho fraco
 if (m <= 21){
  ruins = 0; if (!degrau || voltas > 1) return;
  if (!lisoDesde) lisoDesde = agora; else if (agora-lisoDesde > (voltas ? 3e4 : 8e3)){ lisoDesde = 0; subiu = true; medias = []; degrau--; mede(); desenha(); espia = agora+150; }
  return;
 }
 lisoDesde = 0;
 if (m < 30 && ++ruins < 2) return; ruins = 0; if (subiu){ subiu = false; voltas++; } medias.push(m);
 if (degrau < DEGRAUS.length-1){ degrau++; mede(); desenha(); espia = agora+150; }
 // baixar a resolução não mudou nada e a tela anda a 30: é o aparelho economizando bateria, não é a 3D
 else if (m < 36 && Math.min(...medias) > .88*Math.max(...medias)){ degrau = 0; vigia = false; mede(); desenha(); }
 else fica();
}
let rolou = -1e4; const rolando = (t = performance.now()) => t-rolou < 160;
addEventListener('scroll', () => rolou = performance.now(), {passive:true});
// trabalho pesado espera a página parar de rolar
const calma = async () => { do await espera(rolando() ? 180 : 0); while (rolando()); espia = performance.now()+400; };

/* folhas caindo e ramos crescendo */
const FOLHA = 'M0 0C6-9 19-11 30 0C19 10 6 8 0 0Z';
$('folhas').innerHTML = Array.from({length:11},(_,k)=>{ const r = n => ((k*n*37.7)%97)/97; return `<span style="--x:${(k*9.3+r(3)*7).toFixed(0)}%;--d:${(11+r(5)*9).toFixed(1)}s;--a:${(-r(7)*18).toFixed(1)}s;--v:${(-60+r(2)*40).toFixed(0)}px"><svg viewBox="-1 -11 32 22" style="--s:${(11+r(11)*13).toFixed(0)}px;--g:${(1.9+r(13)*1.6).toFixed(1)}s;--c:${['#5d7a3c','#8a9a45','#b98a3a','#46602f'][k%4]}"><path d="${FOLHA}"/></svg></span>`; }).join('');
function ramo(svg){
 const w = svg.clientWidth, h = svg.clientHeight, grande = w > 200; if (!w) return;
 svg.setAttribute('viewBox',`0 0 ${w} ${h}`);
 const fios = grande ? [`M-10 ${h*.02}C${w*.25} ${h*.05} ${w*.5} ${h*.42} ${w*.93} ${h*.3}`, `M-10 ${h*.1}C${w*.2} ${h*.25} ${w*.2} ${h*.62} ${w*.42} ${h*.92}`]
  : [`M-6 ${h*.02}C${w*.3} ${h*.08} ${w*.25} ${h*.5} ${w*.62} ${h*.62}`, `M-6 ${h*.12}C${w*.12} ${h*.35} ${w*.05} ${h*.6} ${w*.24} ${h*.92}`];
 let out = '', n = 0; const e = grande ? 1.45 : .85;
 fios.forEach((d,q)=>{
  const p = document.createElementNS('http://www.w3.org/2000/svg','path'); p.setAttribute('d',d); const L = p.getTotalLength();
  out += `<path class="cabo" d="${d}" pathLength="1"/>`;
  const N = Math.round(L/(grande ? 30 : 19));
  for (let k = 1; k <= N; k++){
   const s = L*k/N, a = p.getPointAtLength(s), b = p.getPointAtLength(Math.max(0,s-2)), ang = Math.atan2(a.y-b.y,a.x-b.x)*57.3;
   const flor = k % 7 === 5, vira = k === N ? 0 : (k%2 ? 48 : -48), t = e*(.65+.5*Math.sin(3.14*k/N)+(k===N ? .1 : 0));
   out += `<g transform="translate(${a.x.toFixed(1)} ${a.y.toFixed(1)}) rotate(${(ang+vira).toFixed(0)}) scale(${t.toFixed(2)})"><g class="f" style="--n:${n++}">${flor
    ? [0,72,144,216,288].map(r=>`<ellipse cx="13" cy="0" rx="8" ry="5" fill="#f0a488" transform="rotate(${r} 6 0)"/>`).join('')+'<circle cx="6" r="3.600" fill="#c96a3f"/>'
    : `<path d="${FOLHA}" fill="${['#6f8f4a','#5a783b','#86a35c'][k%3]}"/><path d="M2 0H26" stroke="#3e5530" stroke-opacity=".5" stroke-width=".9"/>`}</g></g>`;
  }
 });
 svg.innerHTML = out;
}
function ramos(){ todos('.ramo').forEach(ramo); }
/* vento: cada folha balança no seu ritmo depois de brotar. São dezenas, então quem mexe é um relógio só, 24 vezes por segundo */
addEventListener('animationend', e => { if (e.animationName === 'brota') e.target.classList.add('solta'); });
function vento(d){
 todos('.ramo.v').forEach(r => { if (!r.closest('.longe')) for (const f of r.getElementsByClassName('solta')){ const n = f.__n ??= +f.style.getPropertyValue('--n'), t = f.__t = (f.__t||0)+d; f.style.transform = `rotate(${(Math.min(1,t)*(1-6*Math.cos(t*Math.PI/(3.6+n*.13)))).toFixed(2)}deg)`; } });
}
$('placa').onclick = e => { const p = e.currentTarget; p.classList.remove('forte'); void p.offsetWidth; p.classList.add('forte'); };
$('placa').addEventListener('animationend', e => { if (e.animationName === 'sacode') e.currentTarget.classList.remove('forte'); });

/* ================= toldo ================= */
const topo = $('toldo'); let tw = 0, th = 0, tn = 0, ultimo = 0;
function medeToldo(){ tw = topo.clientWidth; th = topo.clientHeight; tn = Math.max(6, Math.round(tw / (tw > 900 ? 62 : 44))); }
function toldo(t){
 const l = tw/tn, r = tw > 900 ? 20 : 15, y = th-6; let borda = '', baixo = '', dobras = '';
 for (let k = 0; k < tn; k++){
  const v = Math.sin(t*1.5-k*.5)*(1.6+1.6*Math.sin(t*.37+k*.11)), x = k*l, qx = (x+l/2+v*.9).toFixed(1), qy = y+r*1.7+v*1.5, fx = (x+l).toFixed(1);
  borda += `Q${qx} ${qy.toFixed(1)} ${fx} ${y}`; baixo += `Q${qx} ${(qy+9).toFixed(1)} ${fx} ${y+9}`;
  if (k) dobras += `M${x.toFixed(1)} 0V${y}`;
 }
 $('tecido').setAttribute('d',`M0 -80H${tw}V${y}H0Z M0 ${y}${borda}Z`);
 $('sombra').setAttribute('d',`M0 0H${tw}V${y+9}H0Z M0 ${y+9}${baixo}Z`);
 $('dobra').setAttribute('d',dobras); $('barra').setAttribute('d',`M0 ${y}${borda}`);
}
// o toldo recolhe quando desce a página e abre de novo quando sobe
addEventListener('scroll', () => {
 const y = scrollY; if (Math.abs(y-ultimo) < 8) return;
 topo.classList.toggle('sobe', y > ultimo && y > innerHeight*.5 && !gaveta.classList.contains('aberta')); ultimo = y;
}, {passive:true});

/* ================= cardápio ================= */
const real = p => p === null ? 'Consulte' : 'R$ ' + p, FOTOS = {'Massa Empório com Camarões':'prato-massa-p'};
let tg = .1;
$('lousa').querySelector('h3').style.cssText = '--d:.8s;--a:.1s'; tg = .95;
$('giz').innerHTML = CARDAPIO[0].itens.map(([n,d,p]) => { const s = (t,k) => { const dur = t.length*k, st = `style="--d:${dur.toFixed(2)}s;--a:${tg.toFixed(2)}s"`; tg += dur+.08; return st; }; return `<li><span ${s(n,.028)}>${n}</span><b ${s(real(p),.04)}>${real(p)}</b><small ${s(d,.016)}>${d}</small></li>`; }).join('');
const PARTES = [['almoco','Almoço'],['cafe','Café e lanches'],['bebidas','Bebidas']];
$('abas').innerHTML = PARTES.map(([k,n])=>`<button type="button" role="tab" id="aba-${k}" aria-controls="pratos" data-aba="${k}">${n}</button>`).join('') + '<i aria-hidden="true"></i>';
function aba(k){
 let n = 0;
 todos('[data-aba]').forEach(b => { const s = b.dataset.aba === k; b.setAttribute('aria-selected',s); b.tabIndex = s ? 0 : -1; if (s) { const t = $('abas').querySelector('i'); t.style.width = b.offsetWidth+'px'; t.style.transform = `translateX(${b.offsetLeft}px)`; } });
 $('pratos').dataset.k = k; $('pratos').setAttribute('aria-labelledby','aba-'+k);
 $('pratos').innerHTML = CARDAPIO.filter((c,x)=>c.parte === k && x).map(c=>`<div class="grupo"><h3>${c.nome}</h3>${c.itens.map(([a,d,p])=>`<div class="item${FOTOS[a] ? ' comfoto' : ''}" style="--n:${n++}"><span>${FOTOS[a] ? `<img class="pratinho" src="img/${FOTOS[a]}.webp" alt="" width="52" height="52">` : ''}${a}</span><b>${real(p)}</b>${d ? `<small>${d}</small>` : ''}</div>`).join('')}</div>`).join('');
}
$('abas').addEventListener('keydown', e => { const s = {ArrowRight:1,ArrowLeft:-1}[e.key]; if (!s) return; const k = PARTES.findIndex(p=>p[0]===$('pratos').dataset.k), v = PARTES[(k+s+3)%3][0]; aba(v); todos(`[data-aba=${v}]`)[0].focus(); });

/* ================= a casa ================= */
const TRACO = {
 varanda:'M6 40V18L24 7l18 11v22M6 24h36M15 24v16M24 24v16M33 24v16M4 40h40',
 carro:'M6 32v-7l5-10c1-2 2-3 4-3h18c2 0 3 1 4 3l5 10v7M6 25h36M6 32h36v5h-6v-5M12 32v5H6v-5M13 29h3M32 29h3',
 pata:'M24 25c-6 0-11 6-11 11 0 4 4 5 7 4 3-1 5-1 8 0 3 1 7 0 7-4 0-5-5-11-11-11ZM12 27c-3 0-5-3-5-6s2-5 4-5 5 3 5 6-2 5-4 5ZM36 27c3 0 5-3 5-6s-2-5-4-5-5 3-5 6 2 5 4 5ZM19 18c-3 0-4-3-4-6s2-5 4-5 4 3 4 6-1 5-4 5ZM29 18c3 0 4-3 4-6s-2-5-4-5-4 3-4 6 1 5 4 5Z',
 musica:'M18 35V11l22-4v24M18 17l22-4M18 35c0 3-3 5-6 5s-5-2-5-4 3-5 6-5 5 1 5 4ZM40 31c0 3-3 5-6 5s-5-2-5-4 3-5 6-5 5 1 5 4Z',
 bolo:'M8 40h32M10 40V27c0-2 1-3 3-3h22c2 0 3 1 3 3v13M10 32c3 3 6 3 9 0 3 3 6 3 10 0 3 3 6 3 9 0M24 24v-9M24 11c2-2 2-4 0-7-2 3-2 5 0 7Z'};
$('mimos').innerHTML = [['varanda','Salão e varanda','Lustres, toalha de renda e janela pro jardim.'],['carro','Estacionamento','No próprio terreno do restaurante.'],['pata','Pet é bem-vindo','Traga seu cachorro pra almoçar junto.'],['musica','Música ao vivo','Voz e violão, em algumas datas.'],['bolo','Festas e grupos','Aniversário e almoço de família.']]
 .map(([k,a,b])=>`<li data-olha><svg viewBox="0 0 48 48" aria-hidden="true"><path pathLength="1" d="${TRACO[k]}"/></svg><b>${a}</b><p>${b}</p></li>`).join('');
const VARAL = [['v-salao','o salão','Salão com lustres e mesas postas'],['v-camarao','camarão com baroa','Camarão grelhado com açafrão e creme de baroa'],['v-quadro','o quadro da casa','Quadro de giz com as sugestões do chef escritas à mão'],['v-lustre','o lustre','Lustre de franjas no teto de madeira do salão'],['v-massa','massa com camarões','Massa com camarões ao molho de tomate'],['v-truta','truta com cogumelos','Truta com cogumelos e batatinhas']];
const VOLTA = innerWidth > 1900 ? [...VARAL,...VARAL] : VARAL; // tela muito larga: o varal dá a volta sem deixar buraco
const figs = v => VOLTA.map(([f,t,a],n)=>`<figure style="--n:${n}"><img src="img/${f}.webp" alt="${v ? '' : a}" loading="lazy"><figcaption>${t}</figcaption></figure>`).join('');
$('varal').innerHTML = `<svg preserveAspectRatio="none" viewBox="0 0 100 40" aria-hidden="true"><path d="M0 14Q25 24 50 16T100 15" fill="none" stroke="#c9b48c" stroke-width="2.500" vector-effect="non-scaling-stroke"/></svg><div class="fio">${figs(0)}<div aria-hidden="true" style="display:contents">${figs(1)}</div></div>`;

/* ================= encomendas ================= */
const FLORZINHA = `<svg viewBox="-12 -12 24 24">${[0,60,120,180,240,300].map(r=>`<ellipse cx="6.500" rx="5" ry="2.800" transform="rotate(${r})"/>`).join('')}<circle r="2.400" fill="#4f6b3a"/></svg>`;
const fila = ['Pães artesanais','Bolos','Tortas','Quiches','Sopas','Caldos'].map(p=>p+FLORZINHA).join(''); $('corre').innerHTML = fila+fila;
{ // recorte de babado, igual ao prato do bolo
 const p = []; for (let a = 0; a < 360; a += 1.5){ const r = 47.5+2.4*Math.cos(a*24*Math.PI/180); p.push(`${(50+r*Math.cos(a*Math.PI/180)).toFixed(2)}% ${(50+r*Math.sin(a*Math.PI/180)).toFixed(2)}%`); }
 todos('.rendada')[0].style.clipPath = `polygon(${p.join(',')})`;
}

/* ================= avaliações (textos do Tripadvisor, como estão no site atual) ================= */
const DITOS = [
 ['O atendimento é personalizado e parece que estamos almoçando na casa de amigos.','Claudia B, junho de 2025'],
 ['Local muito agradável, poucas mesas tornando o ambiente mais aconchegante.','Mota56, agosto de 2026'],
 ['Local muito agradável com decoração simples e de bom gosto.','Jorge C, outubro de 2024'],
 ['Local acolhedor, comida excelente e bem servida, pessoal super simpático!','Sandra M, agosto de 2023'],
 ['Meus sogros moram em Mury e nos convidaram para conhecer esse restaurante. Que experiência maravilhosa!','Tatiana N, fevereiro de 2024'],
];
$('estrelas').innerHTML = [0,1,2,3,4].map(n=>`<svg viewBox="0 0 24 24" style="--n:${n}"><path d="M12 1.600l3.200 6.900 7.500.9-5.500 5.200 1.400 7.400-6.600-3.700-6.600 3.700 1.400-7.400L1.300 9.400l7.500-.9z"/></svg>`).join('');
$('pontos').innerHTML = DITOS.map((d,n)=>`<button type="button" data-dito="${n}" aria-label="Avaliação de ${d[1].split(',')[0]}"><i></i></button>`).join('');
let dt = 0, dtempo = 0;
function dito(k){ dt = k; dtempo = 0; $('dito').innerHTML = `<p>${palavras('“'+DITOS[k][0]+'”')}</p><cite>${DITOS[k][1]}</cite>`; todos('[data-dito]').forEach((b,n)=>n===k ? b.setAttribute('aria-current','true') : b.removeAttribute('aria-current')); }

/* ================= horário da casa (horario.js, gerado das regras da API) ================= */
const DIAS = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'], MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
/* fechamentos: as férias publicadas junto com o site e os que a equipe marca no painel (/api/closures). Datas "AAAA-MM-DD" se comparam como texto */
const FIXOS = HORARIO.ferias ? [{...HORARIO.ferias, nome:'Férias'}] : []; let fechamentos = FIXOS;
// um emendado no outro vira um aviso só, até o último dia
const emenda = l => [...l].sort((a,b) => a.de < b.de ? -1 : 1).reduce((s,f) => { const u = s.at(-1); if (u && Date.parse(f.de) <= Date.parse(u.ate)+864e5){ if (f.ate > u.ate) u.ate = f.ate; } else s.push({...f}); return s; },[]);
const hora = t => `${Math.floor(t)}h${t%1 ? String(Math.round(t%1*60)).padStart(2,'0') : ''}`;
const la = () => new Date(Date.now()-3*36e5), dois = n => String(n).padStart(2,'0'); // hora de Mury, em qualquer lugar do mundo
const jaE = () => { const d = la(); return d.getUTCHours()+d.getUTCMinutes()/60; };
function dia(k){ const d = la(); d.setUTCDate(d.getUTCDate()+k); const mes = d.getUTCMonth(), n = d.getUTCDate(), sem = d.getUTCDay(), md = `${dois(mes+1)}-${dois(n)}`, iso = `${d.getUTCFullYear()}-${md}`, fecha = fechamentos.find(f => f.de <= iso && iso <= f.ate), fer = fecha ? {nome:fecha.nome, h:null} : HORARIO.feriados[iso] || HORARIO.feriados[md]; return {k, n, mes, sem, iso, fer, fecha, h:fer ? fer.h : HORARIO.dias[sem]}; }
/* casa fechada: a abertura inteira dá a notícia, uma vez só, num bilhete da casa */
const RESERVAR = abertura.querySelector('.acoes .cheio');
function fechaAbertura(f){
 fechada = f;
 abertura.classList.toggle('fechada', !!f);
 const volta = Object.keys(AGENDA)[0]; // sem dia aberto na agenda, quem quer mesa fala com a casa
 RESERVAR.textContent = !f ? 'Reservar mesa' : volta ? 'Reservar pra volta' : 'Falar com a casa';
 RESERVAR.href = !f || volta ? '#reservar' : zap('Olá! Quero reservar uma mesa pra quando vocês voltarem.');
 if (!f) return escreve(prox >= 0 ? prox : i);
 titulo(f.titulo, f.nota);
 if (!$('fitas')){
  frase.parentNode.insertAdjacentHTML('afterbegin','<i class="renda" aria-hidden="true"></i><svg class="fitas" id="fitas" viewBox="0 0 200 90" preserveAspectRatio="none" aria-hidden="true"><path d="M40 90L96 0h7L50 90Z"/><path d="M160 90L97 0h7L150 90Z"/></svg><svg class="ramo" id="ramo-carta" aria-hidden="true"></svg>');
  $('sub').insertAdjacentHTML('afterend','<p class="assina" aria-hidden="true"><b>Empório</b> Gigi Prado</p>'); ramo($('ramo-carta')); $('ramo-carta').classList.add('v');
 }
}
RESERVAR.addEventListener('click', () => { if (fechada && !res.dia) marca('dia', Object.keys(AGENDA)[0]); }); // já chega com o primeiro dia da volta escolhido
const MOTIVOS = {'Manutenção':'A casa está em manutenção.', 'Evento fechado':'A casa está reservada pra um evento.'}; // o que vem de "Outro" sai como foi escrito
const extenso = x => `${x.n === 1 ? '1º' : x.n} de ${MESES[x.mes]}`;
const AVISA_ANTES = 15, daquiA = iso => Math.round((Date.parse(iso)-Date.parse(dia(0).iso))/864e5), periodo = f => { const a = dia(daquiA(f.de)), b = dia(daquiA(f.ate)); return `de ${a.mes === b.mes ? extenso(a).split(' ')[0] : extenso(a)} a ${extenso(b)}`; };
// o fechamento que vale agora, ou o próximo, se já tá perto. Sai sozinho no dia seguinte ao último
function aviso(){
 const hoje = dia(0).iso, f = fechamentos.find(f => hoje <= f.ate); if (!f || daquiA(f.de) > AVISA_ANTES) return null;
 const ja = hoje >= f.de, um = f.de === f.ate, fim = dia(daquiA(f.ate)), ate = extenso(fim), ferias = /^f[ée]rias$/i.test(f.nome), motivo = ` (${f.nome})`;
 let v = fim.k+1; while (!dia(v).h) v++; const volta = dia(v);
 const curto = ferias && !um ? (ja ? `Estamos de férias até ${ate}.` : `Entramos de férias ${periodo(f)}.`)
  : ja ? (um ? `Hoje não abrimos${motivo}.` : `Estamos fechados até ${ate}${motivo}.`) : um ? `Não abrimos ${DIAS[fim.sem].toLowerCase()}, ${ate}${motivo}.` : `Fechamos ${periodo(f)}${motivo}.`;
 const abre = `Voltamos ${DIAS[volta.sem].toLowerCase()}, ${extenso(volta)}, às ${hora(volta.h[0])}.`;
 return {f, ja, curto, abre, titulo:um ? 'Hoje a casa|não abre' : `${ferias ? 'De férias até' : 'Fechados até'}|${ate}`, nota:`Voltamos ${DIAS[volta.sem].toLowerCase()}, ${volta.mes === fim.mes ? `dia\u00a0${volta.n}` : extenso(volta)}, às\u00a0${hora(volta.h[0])}.${ferias ? '' : `\n${MOTIVOS[f.nome] || f.nome.replace(/[^.!?]$/, '$&.')}`}`};
}
const limpo = t => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`); // o motivo é escrito à mão no painel
let avisado = null;
function avisaFechado(f){
 const t = f ? `<b>${limpo(f.curto)}</b> ${f.abre}` : ''; if (t === avisado) return; avisado = t;
 todos('[data-ferias]').forEach(p => { p.hidden = !f || f.ja && abertura.contains(p); p.innerHTML = t; });
 fechaAbertura(f?.ja ? f : null);
 const d = document.querySelector('#faq p'); if (d) d.innerHTML = respostaHorario();
}
// hoje só entra na lista enquanto ainda dá pra reservar; quem diz os horários livres é a API
const aindaDa = d => !!d.h && (d.k > 0 || Math.ceil((jaE()+HORARIO.antecedencia)/HORARIO.passo)*HORARIO.passo <= d.h[1]-HORARIO.duracao);
const AGENDA = {}, SEMANA = [3,4,5,6,0,1,2], ABERTOS = HORARIO.dias.filter(Boolean), CEDO = Math.min(...ABERTOS.map(d=>d[0])), TARDE = Math.max(...ABERTOS.map(d=>d[1]));
{ // relógio de parede: colher marca a hora, garfo marca os minutos
 const P = (a,r) => `${(Math.sin(a*Math.PI/180)*r).toFixed(2)} ${(-Math.cos(a*Math.PI/180)*r).toFixed(2)}`; let s = '';
 for (let a = 0; a < 360; a += 15) s += `<circle cx="${P(a,86).replace(' ','" cy="')}" r="8" fill="#fbf6ea"/>`;
 for (let a = 0; a < 360; a += 15) s += `<circle cx="${P(a,87.5).replace(' ','" cy="')}" r="2.600" fill="#8a4a22"/>`;
 let t = ''; for (let k = 0; k < 60; k++) if (k%15) t += `<path d="M${P(k*6,63)}L${P(k*6,k%5 ? 65.5 : 69)}" stroke="#3b2a20" stroke-width="${k%5 ? .8 : 2}" stroke-linecap="round"/>`;
 const N = [['12',0,-56],['3',59,8],['6',0,72],['9',-59,8]].map(([n,x,y])=>`<text x="${x}" y="${y}">${n}</text>`).join('');
 $('relogio').innerHTML = `<svg viewBox="-112 -112 224 224"><defs><linearGradient id="pau" x2="1" y2="1"><stop stop-color="#b87039"/><stop offset=".5" stop-color="#8a4a22"/><stop offset="1" stop-color="#a5602f"/></linearGradient></defs>
 <circle r="106" fill="url(#pau)"/><circle r="97" fill="#8a4a22"/>${s}<circle r="84" fill="#fbf6ea"/><circle r="77" fill="none" stroke="#e6d9bd" stroke-width="9"/><path id="arco" fill="none" stroke="#f0a488" stroke-width="9" stroke-linecap="round" pathLength="1"/>${t}<g class="num12">${N}</g>
 <g id="ph"><path d="M0 12V-20" stroke="#4a3527" stroke-width="4.200" stroke-linecap="round"/><ellipse cy="-31" rx="8.500" ry="13" fill="#4a3527"/><ellipse cx="-2" cy="-33" rx="3" ry="7" fill="#fff" opacity=".16"/></g>
 <g id="pm"><path d="M0 14V-42" stroke="#3b2a20" stroke-width="3.200" stroke-linecap="round"/><path d="M-6.500 -66V-50Q-6.500 -42 0 -42Q6.500 -42 6.500 -50V-66M-2.200 -66V-48M2.200 -66V-48" fill="none" stroke="#3b2a20" stroke-width="2" stroke-linecap="round"/></g>
 <g id="ps"><path d="M0 18V-70" stroke="#c4552f" stroke-width="1.200" stroke-linecap="round"/></g><circle r="5.500" fill="#4f6b3a"/><circle r="2.200" fill="#f0a488"/></svg>`;
 $('semana').innerHTML = SEMANA.map((d,n)=>{ const h = HORARIO.dias[d], q = t => ((t-CEDO)/(TARDE-CEDO)*100).toFixed(1)+'%'; return `<li data-sem="${d}" style="--n:${n}"><b>${DIAS[d]}</b><i class="faixa">${h ? `<em style="left:${q(h[0])};right:calc(100% - ${q(h[1])})"></em><u></u>` : ''}</i><span>${h ? `${hora(h[0])} às ${hora(h[1])}` : 'Fechado'}</span></li>`; }).join('');
}
function situacao(){
 const d = dia(0), t = jaE(), on = !!d.h && t >= d.h[0] && t < d.h[1]; let txt;
 if (on) txt = `Aberto agora, até as ${hora(d.h[1])}`;
 else { let k = d.h && t < d.h[0] ? 0 : 1; while (!dia(k).h) k++; const p = dia(k); txt = `Fechado agora. Abre ${k ? k === 1 ? 'amanhã' : k < 7 ? DIAS[p.sem].toLowerCase() : `dia ${p.n}` : 'hoje'}, às ${hora(p.h[0])}`; }
 const f = aviso(); avisaFechado(f); if (f?.ja) txt = `${f.curto} ${f.abre}`;
 $('agora').textContent = txt; $('agora').classList.toggle('sim',on);
 todos('#semana li').forEach(l => { const eh = +l.dataset.sem === d.sem; l.classList.toggle('hoje',eh); l.classList.toggle('feriado',eh && !!d.fer); const hs = eh ? d.h : HORARIO.dias[+l.dataset.sem]; l.lastElementChild.textContent = hs ? `${hora(hs[0])} às ${hora(hs[1])}` : 'Fechado'; if (eh) l.setAttribute('aria-current','date'); else l.removeAttribute('aria-current'); const u = l.querySelector('u'); if (u){ u.hidden = !(eh && on); u.style.left = `${(t-CEDO)/(TARDE-CEDO)*100}%`; } });
 const h = d.h || (() => { let k = 1; while (!dia(k).h) k++; return dia(k).h; })(), p = a => `${(Math.sin(a*Math.PI/6)*77).toFixed(2)} ${(-Math.cos(a*Math.PI/6)*77).toFixed(2)}`;
 $('arco').setAttribute('d',`M${p(h[0])}A77 77 0 ${h[1]-h[0] > 6 ? 1 : 0} 1 ${p(h[1])}`);
 const nomeDo = x => `${x.n === 1 ? '1º' : x.n} de ${MESES[x.mes]} (${x.fer.nome})`, fs = [], ps = [], es = [];
 for (let k = 0; k < 45; k++){ const x = dia(k); if (x.fecha && (x.fecha === f?.f || ps.includes(x.fecha))) continue; if (x.fecha && x.fecha.de !== x.fecha.ate) ps.push(x.fecha); else if (x.fer?.h) es.push(`${nomeDo(x)}: das ${hora(x.h[0])} às ${hora(x.h[1])}.`); else if (x.fer && HORARIO.dias[x.sem]) fs.push(nomeDo(x)); }
 $('especial').textContent = (f && !f.ja ? `${f.curto} ${f.abre} ` : '')+(fs.length+ps.length ? `Fechado ${[...(fs.length ? [`em ${fs.join(' e ')}`] : []), ...ps.map(p => `${periodo(p)} (${p.nome})`)].join(' e ')}. ` : '')+es.join(' ');
}
let giro = 0, minuto = -1; // ao aparecer, os ponteiros correm até a hora certa
function relogio(d = 0){
 giro = parado ? 1 : Math.min(1,giro+d/2.4); const e = 1-(1-giro)**4, n = la(), s = parado ? 0 : n.getUTCSeconds()+n.getUTCMilliseconds()/1000, m = n.getUTCMinutes()+s/60, h = n.getUTCHours()%12+m/60;
 $('ph').setAttribute('transform',`rotate(${(h*30*e).toFixed(2)})`); $('pm').setAttribute('transform',`rotate(${((m*6+360)*e).toFixed(2)})`); $('ps').setAttribute('transform',`rotate(${(s*6).toFixed(2)})`); $('ps').style.display = parado ? 'none' : '';
 if (n.getUTCMinutes() !== minuto){ minuto = n.getUTCMinutes(); situacao(); }
}
setInterval(() => { if (parado) relogio(); }, 20000);

/* ================= reserva: a mesa ================= */
const PRATOS = ['prato-massa-p','prato-tomate','prato-costelinha'], MAX = HORARIO.maxPessoas;
{ // toalhinha de renda
 let r = '<circle r="78" fill="#fbf6ea"/>'; for (let a = 0; a < 360; a += 15) r += `<circle cx="80" r="12" fill="#fbf6ea" transform="rotate(${a})"/><circle cx="82" r="4.500" fill="#b06a35" transform="rotate(${a})"/><ellipse cx="62" rx="7" ry="3.200" fill="#b06a35" transform="rotate(${a+7.5})"/>`;
 for (let a = 0; a < 360; a += 30) r += `<circle cx="47" r="3" fill="#b06a35" transform="rotate(${a})"/>`; $('toalha').innerHTML = r + '<circle r="38" fill="none" stroke="#dccdb0" stroke-width="1.500"/>';
 $('flor').innerHTML = [0,72,144].map((q,k)=>`<g transform="rotate(${q*1.6}) translate(${7+k*3} 0) scale(.82)">${[0,45,90,135,180,225,270,315].map(a=>`<ellipse cx="7" rx="6" ry="2.700" fill="${['#c667b4','#f0a488','#e9c04c'][k]}" transform="rotate(${a})"/>`).join('')}<circle r="3" fill="#6b7a2a"/></g>`).join('');
}
for (let k = 0; k < MAX; k++) $('mesa').insertAdjacentHTML('beforeend',`<div class="lugar fora" style="--r:${k*360/MAX}deg"><div class="cadeira"></div><img src="img/${PRATOS[k%3]}.webp" alt="" loading="lazy"></div>`);
const lugares = todos('.lugar'); const res = {n:2, dia:null, hora:null}; // hora = início da reserva, como a API manda
function gente(n){
 res.n = Math.max(1,Math.min(MAX,n)); $('pessoas').textContent = res.n; $('menosp').disabled = res.n === 1; $('maisp').disabled = res.n === MAX;
 lugares.forEach((l,k)=>{ l.classList.toggle('fora',k >= res.n); l.style.setProperty('--r',(k < res.n ? 360/res.n*k : 360)+'deg'); });
 $('dicap').hidden = res.n < MAX; if (res.dia) busca(400);
}
$('menosp').onclick = () => gente(res.n-1); $('maisp').onclick = () => gente(res.n+1);

/* ================= reserva: conversa com a API da casa ================= */
class Falha extends Error { constructor(codigo,msg,duvida){ super(msg); this.codigo = codigo; this.duvida = duvida; } } // duvida: o pedido pode ter entrado
let falou = 0; // quando a API respondeu pela última vez
async function chama(url,init){
 let r; try { r = await fetch(url,{...init, headers:{Accept:'application/json', ...init?.headers}, signal:AbortSignal.timeout(60000)}); }
 catch { throw new Falha('REDE','Sem conexão com a agenda. Tente de novo em instantes.',true); }
 const b = (r.headers.get('content-type') || '').includes('json') ? await r.json().catch(()=>null) : null, veio = b?.upstream || r.status;
 // sem JSON, ou API_WAKING: quem respondeu foi a hospedagem, com a API ainda acordando
 if (!b || b.error === 'API_WAKING') throw new Falha('DORMINDO','A agenda não abriu agora. Tente de novo em um minuto.',![403,429,503].includes(veio));
 falou = Date.now();
 if (!r.ok) throw new Falha(b.error || 'ERRO', b.issues?.[0]?.message || b.message || 'Algo deu errado. Tente de novo.', r.status >= 500);
 return b;
}
// a API dorme sem uso e leva até um minuto pra acordar: tenta algumas vezes, com calma
async function vagas(iso,n,vale = () => true){
 for (let k = 0;; k++){
  try { return await chama(`/api/reservations/availability?date=${iso}&partySize=${n}`); }
  catch (e) { if (!['DORMINDO','REDE'].includes(e.codigo) || k === 5 || !vale()) throw e; await espera(6000+k*3000); if (!vale()) throw e; }
 }
}
let ver = {fase:'nada'}, pedidoN = 0;
const horaDe = iso => { const d = new Date(Date.parse(iso)-3*36e5); return hora(d.getUTCHours()+d.getUTCMinutes()/60); };
const cedo = s => Date.parse(s.startsAt) < Date.now()+HORARIO.antecedencia*36e5;
async function busca(demora = 0, quieto = false){
 const g = AGENDA[res.dia], meu = ++pedidoN, vale = () => meu === pedidoN; if (!g) return horas();
 if (!quieto){ ver = {fase:'buscando'}; horas(); }
 if (demora) await espera(demora); if (!vale()) return;
 const lento = quieto ? 0 : setTimeout(() => { if (vale()){ ver.fase = 'acordando'; horas(); } },5000);
 try {
  const r = await vagas(g.d.iso,res.n,vale); if (!vale()) return;
  ver = {fase:'pronto', slots:r.slots, feriado:r.closedHoliday, em:Date.now()}; if (r.closedHoliday) buscaFechamentos();
 } catch (e) { if (!vale()) return; if (quieto){ return; } ver = {fase:'erro', msg:e.message}; }
 finally { clearTimeout(lento); }
 horas();
}
function horas(){
 const g = AGENDA[res.dia], ss = ver.fase === 'pronto' && g ? ver.slots.filter(s => !cedo(s)) : [], tem = ss.some(s => s.available), foco = document.activeElement?.dataset?.hora;
 if (ver.fase === 'pronto' && !ss.some(s => s.available && s.startsAt === res.hora)) res.hora = null;
 $('dicah').textContent = !g ? todos('[data-dia]').length ? 'Escolha o dia pra ver os horários livres.' : `Não abrimos nos próximos ${HORARIO.maxDias} dias.` : ver.fase === 'buscando' ? 'Buscando os horários livres...'
  : ver.fase === 'acordando' ? 'A agenda tá abrindo. Na primeira vez pode levar até um minuto.' : ver.fase === 'erro' ? ver.msg
  : ver.feriado ? `Não abrimos neste dia (${ver.feriado}). Escolha outro dia, por favor.` : !ss.length ? 'Não há mais horários pra este dia. Escolha outro dia.'
  : !tem ? 'Este dia já está lotado pra esse número de pessoas. Que tal outro dia?' : `${DIAS[g.d.sem]}, das ${hora(g.d.h[0])} às ${hora(g.d.h[1])}.`;
 $('ajuda').hidden = ver.fase !== 'erro' || !g; if (g) $('porzap').href = zap(`Olá! Gostaria de reservar uma mesa pra ${res.n} ${res.n === 1 ? 'pessoa' : 'pessoas'}, ${res.dia}.`);
 $('horas').hidden = !tem; $('horas').setAttribute('aria-busy',['buscando','acordando'].includes(ver.fase));
 const novo = tem ? ss.map((s,n)=>`<button type="button" data-hora="${s.startsAt}" aria-pressed="false" style="--n:${n}"${s.available ? '' : ` disabled aria-label="${horaDe(s.startsAt)}, lotado"`}>${horaDe(s.startsAt)}</button>`).join('') : '';
 if ($('horas').dataset.tem !== novo){ $('horas').dataset.tem = novo; $('horas').innerHTML = novo; $('horas').scrollLeft = 0; if (foco) todos('[data-hora]').find(b=>b.dataset.hora === foco && !b.disabled)?.focus({preventScroll:true}); }
 marcados();
}
const zap = t => `https://wa.me/${HORARIO.whatsapp}?text=${encodeURIComponent(t)}`;
$('denovo').onclick = () => busca();

/* ================= reserva: dias ================= */
let todosOsDias = false;
const retrato = () => JSON.stringify(Object.entries(AGENDA).map(([k,g])=>[k,g.d.iso]));
function agenda(){ // devolve false quando nada mudou, sem mexer na tela
 const velho = retrato(), sobram = []; Object.keys(AGENDA).forEach(k=>delete AGENDA[k]);
 for (let k = 0; k < HORARIO.maxDias; k++){ const d = dia(k); if (!aindaDa(d)) continue; if (!todosOsDias && Object.keys(AGENDA).length === 12){ sobram.push(d); continue; } AGENDA[`${DIAS[d.sem].slice(0,3).toLowerCase()}, ${d.n} ${MESES[d.mes].slice(0,3)}`] = {d}; }
 if (retrato() === velho) return false;
 $('dias').innerHTML = Object.keys(AGENDA).map(k=>{ const [a,b] = k.split(', '); return `<button type="button" data-dia="${k}" aria-pressed="false"><small>${a}</small>${b}</button>`; }).join('')+(sobram.length ? '<button type="button" id="maisdias">Mais<br>dias</button>' : ''); return true;
}
agenda();
function maisDias(){ const n = todos('[data-dia]').length; todosOsDias = true; agenda(); marcados(); todos('[data-dia]')[n]?.focus({preventScroll:true}); }
const marcados = () => ['dia','hora'].forEach(p=>todos(`[data-${p}]`).forEach(b=>b.setAttribute('aria-pressed',b.dataset[p] === res[p])));
function marca(q,v){
 if (q === 'dia' && !AGENDA[v]) return; const mudou = res[q] !== v; res[q] = v; erro('');
 if (q === 'dia' && (mudou || ver.fase === 'erro')){ res.hora = null; busca(); }
 marcados();
}
// página que fica aberta: o que já passou sai da lista, e a escolha que ainda vale fica
function refazAgenda(){
 const d = res.dia, foco = document.activeElement?.dataset?.dia;
 if (agenda()){
  if (d && !AGENDA[d]){ res.dia = res.hora = null; ver = {fase:'nada'}; pedidoN++; }
  if (foco) todos('[data-dia]').find(b=>b.dataset.dia === foco)?.focus({preventScroll:true}); // quem tá no teclado não perde o lugar
 }
 if (ver.fase !== 'buscando' && ver.fase !== 'acordando') horas();
}
const acerta = () => { if (document.hidden) return; refazAgenda(); situacao(); if (ver.fase === 'pronto' && Date.now()-ver.em > 12e4) busca(0,true); };
document.addEventListener('visibilitychange', () => { acerta(); if (!document.hidden && Date.now()-perguntou > 6e5) buscaFechamentos(); }); setInterval(acerta,30000);
/* pergunta à API se a casa fecha. Sem resposta, a página segue com o que já sabe: quem barra a reserva é a API */
let perguntou = 0;
async function buscaFechamentos(){
 const meu = perguntou = Date.now();
 for (let k = 0; k < 6; k++){
  let r = null, l = null; try { r = await fetch('/api/closures',{headers:{Accept:'application/json'}, signal:AbortSignal.timeout(60000)}); l = r.ok ? await r.json() : null; } catch {}
  if (meu !== perguntou) return;
  if (Array.isArray(l)) poeFechamentos(l);
  if (Array.isArray(l) && !r.headers.get('x-gigi-copia') || r?.status === 404) return; // 404: API ainda sem essa parte
  await espera(l ? 45000 : 6000+k*3000); if (meu !== perguntou || l && k) return; // veio a cópia guardada: confere só mais uma vez
 }
}
function poeFechamentos(l){
 const novo = emenda([...FIXOS, ...l.map(c => ({de:c.from, ate:c.until, nome:c.reason}))]); if (JSON.stringify(novo) === JSON.stringify(fechamentos)) return;
 fechamentos = novo; refazAgenda(); situacao(); fichaGoogle(l);
}
// a ficha que o Google lê sai pronta com os feriados; os dias fechados pelo painel entram aqui
const FICHA = document.querySelector('script[type="application/ld+json"]'), FICHA_PRONTA = FICHA.textContent;
function fichaGoogle(l){
 const d = JSON.parse(FICHA_PRONTA), fora = e => l.some(c => c.from <= e.validFrom && e.validFrom <= c.until);
 d.specialOpeningHoursSpecification = [...d.specialOpeningHoursSpecification.filter(e => !fora(e)), ...l.map(c => ({'@type':'OpeningHoursSpecification', validFrom:c.from, validThrough:c.until, opens:'00:00', closes:'00:00'}))];
 FICHA.textContent = JSON.stringify(d);
}

/* ================= reserva: envio ================= */
const pedido = $('pedido'), campo = n => pedido.elements[n];
function erro(t,c){ $('erro').textContent = t; todos('[aria-invalid]',pedido).forEach(e=>e.removeAttribute('aria-invalid')); if (c){ c.setAttribute('aria-invalid','true'); c.setAttribute('aria-describedby','erro'); } }
// só os números, sem o 55 do Brasil nem o zero de antes do DDD
const fone = () => campo('phone').value.replace(/\D/g,'').replace(/^55(?=0?\d{10,11}$)/,'').replace(/^0+/,'');
function confere(){ // mesmas regras da API, pra avisar antes de enviar
 if (!res.dia) return ['Escolha o dia.', todos('[data-dia]')[0]];
 if (!res.hora){
  const livre = todos('[data-hora]:not(:disabled)')[0], dia = todos('[data-dia][aria-pressed=true]')[0];
  if (ver.fase === 'erro') return ['A agenda não abriu agora. Tente de novo ou reserve pelo WhatsApp.', $('denovo')];
  if (ver.fase !== 'pronto') return ['A agenda ainda tá abrindo. Espere os horários aparecerem.', dia];
  return livre ? ['Escolha um horário livre.', livre] : ['Este dia não tem horário livre. Escolha outro dia.', dia];
 }
 if (campo('name').value.trim().length < 2) return ['Escreva o seu nome.', campo('name')];
 if (!/^\d{10,11}$/.test(fone())) return ['Telefone inválido, informe com DDD.', campo('phone')];
 if (!campo('privacy').checked) return ['Pra reservar, é preciso aceitar a Política de Privacidade.', campo('privacy')];
}
pedido.addEventListener('input', () => erro(''));
let enviando = false;
pedido.onsubmit = async e => {
 e.preventDefault(); if (enviando) return;
 const falta = confere(); if (falta){ erro(...falta); falta[1]?.focus(); return; }
 enviando = true; erro(''); const b = $('confirma'); b.setAttribute('aria-disabled','true'); b.textContent = 'Reservando...';
 const g = AGENDA[res.dia], obs = campo('notes').value.trim();
 const corpo = {name:campo('name').value.trim(), phone:fone(), ...(obs && {notes:obs}), partySize:res.n, startsAt:res.hora, acceptPrivacy:true};
 let foi = false; // só depois que o pedido sai é que pode ter entrado
 try {
  if (Date.now()-falou > 6e5) await vagas(g.d.iso,res.n); // formulário parado há muito tempo: acorda a agenda antes de enviar
  foi = true; feita(await chama('/api/reservations',{method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(corpo)}));
 } catch (x) {
  erro(foi && x.duvida ? 'Não deu pra saber se a reserva entrou. Antes de tentar de novo, confirme com a gente pelo WhatsApp.' : x.message);
  if (foi && x.duvida){ const a = document.createElement('a'); a.href = zap(`Olá! Tentei reservar pelo site e não sei se entrou: ${corpo.name}, ${res.n} ${res.n === 1 ? 'pessoa' : 'pessoas'}, ${res.dia}, às ${horaDe(corpo.startsAt)}.`); a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Abrir o WhatsApp'; $('erro').append(' ',a); }
  if (['NO_AVAILABILITY','INVALID_SLOT','OUTSIDE_BOOKING_WINDOW','CLOSED_HOLIDAY'].includes(x.codigo)){ res.hora = null; busca(); }
 } finally { enviando = false; b.removeAttribute('aria-disabled'); b.textContent = 'Confirmar reserva'; }
};
const quando = iso => { const d = new Date(Date.parse(iso)-3*36e5); return `${DIAS[d.getUTCDay()].toLowerCase()}, ${d.getUTCDate() === 1 ? '1º' : d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; };
// com o teclado, a ficha escolhida aparece inteira na fila
for (const f of document.querySelectorAll('.fichas')) f.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) e.target.scrollIntoView({block:'nearest',inline:'nearest'}); });
function feita(r){
 const c = $('comanda'), p = document.createElement('div'); p.className = 'papel';
 p.innerHTML = '<h3>Reserva confirmada!</h3><p class="quem"></p><b></b>';
 p.querySelector('.quem').textContent = `Mesa pra ${r.partySize}, em nome de ${r.name}`;
 p.querySelector('b').append(quando(r.startsAt),document.createElement('br'),`às ${horaDe(r.startsAt)}`);
 // a reserva já vale; a conversa com a casa começa se a pessoa mandar esta mensagem
 const f = document.createElement('p'); f.className = 'falta'; f.id = 'falta'; f.innerHTML = '<b>Agora acompanhe pelo WhatsApp</b>Sua mesa já tá guardada. A mensagem vai pronta, é só enviar.';
 const a = document.createElement('a'); a.className = 'botao avisa'; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-describedby','falta');
 a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.300-4.200A8.200 8.200 0 1 1 8.400 18.800Z"/><path d="M8.500 10.500h7M8.500 13.500h4.500"/></svg>Acompanhar pelo WhatsApp';
 a.href = zap(['Olá! Acabei de reservar uma mesa pelo site e quero acompanhar por aqui.','',`Nome: ${r.name}`,`Dia: ${quando(r.startsAt)}, às ${horaDe(r.startsAt)}`,`Pessoas: ${r.partySize}`,...(r.notes ? [`Observações: ${r.notes}`] : [])].join('\n'));
 const g = document.createElement('p'); g.className = 'guarde'; g.textContent = 'Pra mudar ou cancelar, é só chamar a gente pelo WhatsApp.';
 const o = document.createElement('button'); o.type = 'button'; o.className = 'outra'; o.textContent = 'Fazer outra reserva'; o.onclick = () => { pedido.classList.remove('feito'); c.classList.remove('sai'); c.replaceChildren(); res.dia = res.hora = null; ver = {fase:'nada'}; campo('notes').value = ''; horas(); $('maisp').focus({preventScroll:true}); pedido.scrollIntoView(); };
 c.replaceChildren(p,f,a,g,o); pedido.classList.add('feito'); c.classList.add('sai'); c.focus({preventScroll:true}); c.scrollIntoView({block:'start'});
}

/* ================= dúvidas ================= */
const lista = (() => { const g = []; SEMANA.forEach(d => { const h = HORARIO.dias[d], t = h ? `das ${hora(h[0])} às ${hora(h[1])}` : 'fechado', u = g.at(-1); if (u?.t === t) u.d.push(DIAS[d]); else g.push({t,d:[DIAS[d]]}); }); return g.map(x=>`${x.d.map((n,k)=>k ? n.toLowerCase() : n).join(' e ')}: ${x.t}`).join('<br>'); })();
function respostaHorario(){ const f = aviso(); return (f ? `${limpo(f.curto)} ${f.abre}<br>` : '')+lista; }
const fala = (t,m) => `<a href="${zap(m)}" target="_blank" rel="noopener">${t}</a>`;
$('faq').innerHTML = [
 ['Qual é o horário de funcionamento?',respostaHorario()],
 ['É preciso fazer reserva?','Não é obrigatório, mas a casa tem poucas mesas. No fim de semana, a reserva garante o seu lugar.'],
 ['Tem opções vegetarianas?','Tem: Prato da Horta, Estrogonofe de Cogumelos, Rosti de Cogumelos e Massa Empório com Cogumelos.'],
 ['Posso levar meu cachorro?','Pode! Seu cachorro é bem-vindo pra almoçar com a família.'],
 ['Tem estacionamento?','Tem, no próprio terreno do restaurante.'],
 ['Vocês fazem encomendas?','Fazemos: pães artesanais, bolos, tortas, quiches, sopas e caldos. É só pedir '+fala('pelo WhatsApp','Olá! Gostaria de fazer uma encomenda.')+'.'],
 ['Tem música ao vivo?','Em algumas datas, com voz e violão. Pergunte '+fala('pelo WhatsApp','Olá! Qual é a próxima data com música ao vivo no Empório?')+' qual é a próxima.'],
 ['Dá pra fazer festa aí?','Dá! Recebemos grupos, aniversários e festinhas. '+fala('Fale com a gente','Olá! Gostaria de comemorar meu aniversário no Empório.')+' pra combinar os detalhes.'],
].map(([q,r],n)=>`<details name="faq"${n ? '' : ' open'}><summary>${q}<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M13 5v16M5 13h16"/></svg></summary><p>${r}</p></details>`).join('');

/* ================= fotos vivas das seções ================= */
const VIVAS = {
 varanda:{tipo:3, c:[.36,.46], foco:[.6,.62], de:{x:.16,y:.04,z:0,zoom:1.06}, ate:{x:-.12,y:-.02,z:.46,zoom:1.06}},
 bolo:{tipo:2, c:[.46,.5], foco:[.47,.47], de:{x:.17,y:.05,z:-.03,zoom:1.05,f:.4,ap:.004}, ate:{x:-.17,y:-.03,z:.16,zoom:1.05,f:.4,ap:.004}},
 noite:{tipo:4, c:[.5,.6], foco:[.5,.56], de:{x:.1,y:.03,z:0,zoom:1.02}, ate:{x:-.1,y:0,z:.3,zoom:1.04}},
};
// uma câmera só pras três: o canvas dela muda de lugar e fica com quem tá na tela, sem copiar imagem a cada quadro
let ofi = null, ofiP, dona = null; const vivas = todos('[data-viva]').map(el => ({el, nome:el.dataset.viva, c:VIVAS[el.dataset.viva], t:0, ve:false, w:0, h:0}));
const segunda = () => ofiP ??= camera(document.createElement('canvas')).then(o => { ofi = o; o?.tela.setAttribute('aria-hidden','true'); o?.tela.addEventListener('webglcontextlost',perdeu); });
let partiu; const partida = new Promise(r => partiu = r); // a abertura já decidiu se vai de 3D ou de foto parada
async function acorda(v){
 if (v.pede) return; v.pede = true;
 try {
  await partida; await calma(); if (!cam) return;
  if (!fixa) await segunda();
  v.cam = fixa ? cam : ofi; if (!v.cam) return;
  v.g = await v.cam.carrega(v.nome,'',calma); if (parado || fixa) copia(v);
 } catch (e) { console.error(e); v.g = null; }
}
function perdeu(){ vivas.forEach(v => { if (v.cam === ofi){ v.g = null; if (!v.cv) v.el.classList.remove('ligada','ja'); } }); ofi?.tela.remove(); ofi = dona = null; }
function pinta(v, g = DEGRAUS[degrau]){
 if (!v.w || !v.h) return; const q = pontos(v.w,v.h,2,1.6e6,g); v.cam.tamanho(Math.round(v.w*q),Math.round(v.h*q));
 v.cam.desenha({c:v.c, g:v.g, u:.5-.5*Math.cos(v.t*Math.PI/9), foca:1, idade:v.nome === 'bolo' ? 3+2.6*Math.sin(v.t*.45) : v.t}, null, 0, T, v.w, v.h);
}
function poe(v){ // o canvas vivo vai pra seção v; entra um pouco antes dela aparecer
 if (dona) dona.el.classList.remove('ligada','ja'); dona = v; pinta(v); v.el.append(ofi.tela);
 if (v.foi) v.el.classList.add('ligada','ja'); else requestAnimationFrame(() => { if (dona === v) v.el.classList.add('ligada'); }); v.foi = true;
}
function copia(v){ // um quadro só, guardado num canvas comum
 if (!v.g || !v.w) return; if (!v.foi) v.t = 4; pinta(v,1); const t = v.cam.tela;
 if (!v.cv){ v.cv = document.createElement('canvas'); v.cv.setAttribute('aria-hidden','true'); v.el.append(v.cv); }
 v.cv.width = t.width; v.cv.height = t.height; v.cv.getContext('2d').drawImage(t,0,0); requestAnimationFrame(() => v.el.classList.add('ligada'));
}
function congela(){ if (dona){ ofi.tela.remove(); dona = null; } vivas.forEach(copia); }
function solta(){ vivas.forEach(v => { if (v.cv){ v.cv.remove(); v.cv = null; v.el.classList.remove('ligada'); } }); }

/* foto parada no mesmo lugar da 3D */
const paradas = [[foto.querySelector('img'), () => cena(prox >= 0 ? prox : i)], ...vivas.map(v => [v.el.querySelector('img'), () => v.c])];
const alinhaTodas = () => { vivas.forEach(v => { v.w = v.el.clientWidth; v.h = v.el.clientHeight; if (v.cv) copia(v); }); paradas.forEach(([im,c]) => alinha(im,c())); };
paradas.forEach(([im,c]) => im.addEventListener('load', () => alinha(im,c())));

/* ================= relógio único ================= */
let dt3 = 0, dtLeve = 0, dtVento = 0, tToldo = 0;
function quadro(ms){
 requestAnimationFrame(quadro);
 const bruto = ms-antes; antes = ms;
 if (document.hidden || parado) return;
 const d = Math.min(.05, bruto/1000), rola = rolando(ms); T += d; repara(bruto,ms);
 // 3D: até uns 70 quadros por segundo, mesmo em tela de 120 ou 144; rolando a página, metade disso
 dt3 += d; if (dt3 >= (rola ? .024 : .0095)){
  if (naTela && !medindo){ anda(dt3); desenha(dt3); }
  if (!fixa && ofi && !medindo){ if (!dona?.ve){ const v = vivas.find(v => v.ve && v.g); if (v) poe(v); } if (dona?.ve){ dona.t += dt3; pinta(dona); } }
  dt3 = 0;
 }
 // relógio, toldo e folhas são desenho: andam devagar, então poucos quadros bastam, e nenhum enquanto a página rola
 dtLeve += d; if (dtLeve >= .015){ if (horaVisivel && !rola && $('relogio').classList.contains('v')) relogio(dtLeve); dtLeve = 0; }
 if (!rola){ dtVento += d; if (dtVento >= .04){ tToldo += dtVento; if (!topo.classList.contains('sobe')) toldo(tToldo); vento(dtVento); dtVento = 0; } }
 dtempo += d; if (dtempo > 7 && ditoVisivel && !rola) dito((dt+1)%DITOS.length);
}

/* ================= botões ================= */
const menu = $('menu'), gaveta = $('gaveta');
function abre(a){ gaveta.classList.toggle('aberta',a); menu.setAttribute('aria-expanded',a); raiz.classList.toggle('presa',a); todos('main,.pe').forEach(e => e.inert = a); }
matchMedia('(min-width:900px)').addEventListener('change', () => abre(false));
todos('a',gaveta).forEach((a,n)=>a.style.setProperty('--n',n));
document.addEventListener('click', e => {
 const b = e.target.closest('button,a'); if (!b) return; const d = b.dataset;
 if (b === menu) abre(!gaveta.classList.contains('aberta'));
 else if (b.classList.contains('pausa')){ parado = !parado; rotulo(); if (parado) congela(); else if (!fixa) solta(); desenha(); relogio(); try { localStorage.setItem('emporio-movimento', parado ? 'nao' : 'sim'); } catch {} }
 else if (d.i){ vai(+d.i); if (parado) desenha(); }
 else if (d.aba) aba(d.aba);
 else if (d.dito) dito(+d.dito);
 else if (d.dia) marca('dia',d.dia);
 else if (d.hora) marca('hora',d.hora);
 else if (b.id === 'maisdias') maisDias();
 else if (gaveta.contains(b)) abre(false);
});
addEventListener('keydown', e => { if (e.key === 'Escape' && gaveta.classList.contains('aberta')) { abre(false); menu.focus(); } });
addEventListener('pointermove', e => { if (e.pointerType === 'mouse') mira = [e.clientX/innerWidth*2-1, e.clientY/innerHeight*2-1]; }, {passive:true});
let arrasta = null;
foto.addEventListener('touchstart', e => arrasta = e.touches[0].clientX, {passive:true});
foto.addEventListener('touchmove', e => { if (arrasta !== null) mira = [Math.max(-1.6,Math.min(1.6,(arrasta-e.touches[0].clientX)/90)), 0]; }, {passive:true});
foto.addEventListener('touchend', () => { arrasta = null; mira = [0,0]; }, {passive:true});

/* ================= o que aparece na tela ================= */
let ditoVisivel = false, horaVisivel = false;
todos('[data-frase]').forEach(h => { const t = h.textContent; h.innerHTML = palavras(t); });
function conta(el){ const f = +el.dataset.conta, c = +(el.dataset.casas||0), t0 = performance.now(); if (parado) return; (function p(t){ const u = Math.min(1,(t-t0)/1500), v = f*(1-(1-u)**3); el.textContent = v.toFixed(c).replace('.',','); if (u < 1) requestAnimationFrame(p); })(t0); }
const olha = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; e.target.classList.add('v'); todos('[data-conta]',e.target).concat(e.target.dataset.conta ? [e.target] : []).forEach(conta); olha.unobserve(e.target); }), {threshold:.18, rootMargin:'0px 0px -6% 0px'});
todos('[data-frase],[data-sobe],[data-olha],.relogio,.lousa,.estrelas,.nota5,.ramo').forEach(e => olha.observe(e));
const perto = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { acorda(vivas.find(v=>v.el === e.target)); perto.unobserve(e.target); } }), {rootMargin:'700px 0px'});
const dentro = new IntersectionObserver(es => es.forEach(e => { const v = vivas.find(v=>v.el === e.target); if (v) v.ve = e.isIntersecting; }), {rootMargin:'120px 0px'});
vivas.forEach(v => { perto.observe(v.el); dentro.observe(v.el); });
// seção fora da tela não gasta bateria
const longe = new IntersectionObserver(es => es.forEach(e => { e.target.classList.toggle('longe', !e.isIntersecting); if (e.target.id === 'avaliacoes') ditoVisivel = e.isIntersecting; if (e.target.id === 'horario') horaVisivel = e.isIntersecting; if (e.target === abertura) naTela = e.isIntersecting; }), {rootMargin:'80px 0px'});
todos('main>section').forEach(s => longe.observe(s));
const larguras = new ResizeObserver(alinhaTodas); paradas.forEach(([im]) => larguras.observe(im.parentNode));
new ResizeObserver(() => { if (fixa) revela(i); else mede(); medeToldo(); toldo(tToldo); desenha(); }).observe(foto);
let lw = innerWidth; addEventListener('resize', () => { if (innerWidth === lw) return; lw = innerWidth; ramos(); aba($('pratos').dataset.k); });
$('tela').addEventListener('webglcontextlost', e => { e.preventDefault(); foto.classList.remove('ligada','cheia','parada'); fixas.forEach(f => f?.cv.remove()); fixas.length = 0; if (prox >= 0){ i = prox; idade = pt; prox = -1; } cam = null; fixa = false; semCena(); vivas.forEach(v => { if (v.cam && v.cam !== ofi && !v.cv) v.g = null; }); });

/* ================= começa ================= */
$('ano').textContent = la().getUTCFullYear();
rotulo(); escreve(0); medeToldo(); toldo(0); ramos(); aba('almoco'); dito(0); gente(2); horas(); relogio();
document.fonts?.ready.then(()=>aba($('pratos').dataset.k));
if (parado) idade = 3.2;
(async () => {
 try {
  cam = await camera($('tela'));
  if (cam) {
   mede(); while (!pronta[i]){ const k = i; pronta[k] = await cam.carrega(cena(k).img,maior(k)); } // a cena da vez primeiro
   if (!parado) idade = 0; desenha();
   // sem placa de vídeo, ou com uma que leva mais de 80 ms num quadro: nem começa a 3D. Mais de 30 ms: já começa com menos pontos
   // desconta o que o navegador já tava fazendo: na chegada ele anda ocupado e um quadro sozinho parece mais caro do que é
   if (document.hidden) await new Promise(r => addEventListener('visibilitychange',r,{once:true}));
   let peso = 1e3; medindo = true;
   for (let n = 0; n < 5 && peso > 30 && cam && !cam.fraca; n++){
    await cam.termina(); if (!cam) break; const t0 = performance.now(); await cam.termina(); if (!cam) break;
    const t1 = performance.now(); desenha(); await cam.termina(); peso = Math.min(peso,performance.now()-t1-(t1-t0)); if (n && peso > 200) break;
   }
   medindo = false;
   if (!cam) return partiu();
   if (peso > 30){ degrau = 1; if (peso <= 80){ mede(); desenha(); } }
   foto.classList.add('ligada'); if (peso > 80) fica(); partiu();
   setTimeout(() => { if (cam) foto.classList.add('cheia'); },1200); espia = performance.now()+600;
   for (let k = 0; k < CENAS.length && cam; k++) if (!pronta[k]){ pronta[k] = await cam.carrega(cena(k).img,maior(k),calma); if (fixa) prepara(k); }
   if (cam && !fixa){ await calma(); segunda(); } // a câmera das outras seções já fica montada, pra não pesar na rolagem
  }
 } catch (e) { console.error(e); if (!pronta.some(Boolean)) { cam = null; foto.classList.remove('ligada'); } }
 partiu();
})();
// a API dorme sem uso: assim que a pessoa começa a descer, um toque já vai acordando a agenda
addEventListener('scroll', () => fetch('/api/health').then(r => { if (r.ok) falou = Date.now(); }).catch(() => {}), {once:true, passive:true});
buscaFechamentos();
requestAnimationFrame(quadro);
}
