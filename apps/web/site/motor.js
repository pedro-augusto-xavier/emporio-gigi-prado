/* As fotos reais do Empório com profundidade, neblina, vento, luz e vapor.
   Cada foto tem um mapa (img/*-mapa.webp): R = proximidade, G = relevo, B = máscara (plantas, luz ou vapor). */
const VS = `#version 300 es
in vec2 a; out vec2 v; void main(){ v = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 v; out vec4 cor;
uniform vec2 tam; uniform float T, troca;
uniform sampler2D fA, mA, fB, mB;
uniform vec4 rA, rB;      // recorte da foto: centro e metade do tamanho
uniform vec4 cA, cB;      // camera: x, y, z, desfoque
uniform vec4 eA, eB;      // centro do movimento (xy), foco, vapor
uniform vec3 tA, tB;      // tipo (0 jardim, 1 lustres, 2 prato, 3 varanda, 4 noite), idade da cena, largura px
uniform vec4 lA, lB;      // cor final: contraste, saturação, sépia, brilho
float h(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*n(p); p=p*2.03+7.1; a*=.5; } return s; }
vec3 poeira(float q){
  vec2 u = v*vec2(tam.x/tam.y,1.)*9.; u.y += T*.16; u.x += sin(T*.2+u.y)*.3;
  vec2 id=floor(u); float hh=h(id); vec2 pc=vec2(.2+.6*hh,.2+.6*h(id+3.));
  return vec3(1.,.8,.5)*smoothstep(.05,0.,length(fract(u)-pc))*step(.72,hh)*(.35+.3*sin(T+hh*40.))*q;
}
// a mesma conta dos filtros do CSS (contrast, saturate, sepia, brightness), sem uma segunda passada na tela toda
vec3 tom(vec3 o, vec4 l){
  o = clamp((o-.5)*l.x+.5, 0., 1.);
  o = clamp(mix(vec3(dot(o,vec3(.213,.715,.072))), o, l.y), 0., 1.);
  o = mix(o, vec3(dot(o,vec3(.393,.769,.189)), dot(o,vec3(.349,.686,.168)), dot(o,vec3(.272,.534,.131))), l.z);
  return o*l.w;
}
vec3 cena(sampler2D f, sampler2D m, vec4 r, vec4 c, vec4 e, vec3 t, vec4 l){
  vec2 q = r.xy + (v-.5)*2.*r.zw, d = q - e.xy;
  // anda pelo mapa do mais perto pro mais longe ate bater na superficie; prato tem relevo suave e pouco movimento, e se resolve com menos passos
  float passos = t.x > 1.5 && t.x < 2.5 ? 9. : 22., passo = 1./passos, w = 1., wa = 1.; vec2 p = q;
  for(int i=0;i<22;i++){
    if(float(i) >= passos) break;
    float k = w*1.8; p = e.xy + d*(1.-c.z*k) + c.xy*.1*(k-.55);
    if((1.-c.z*k) > 0. && textureLod(m,p,0.).r >= w) break;
    wa = w; w -= passo;
  }
  float lo = max(w,0.), hi = wa;
  for(int i=0;i<5;i++){ float md=(lo+hi)*.5, k=md*1.8; p = e.xy + d*(1.-c.z*k) + c.xy*.1*(k-.55); if((1.-c.z*k)>0. && textureLod(m,p,0.).r>=md) lo=md; else hi=md; }
  p = clamp(p, .002, .998);
  vec4 g = texture(m,p);
  float ven = t.x < .5 ? g.b*(.25+g.r) : t.x > 3.5 ? smoothstep(.7,.95,p.y)*.45 : t.x > 2.5 ? g.b*.4 : 0.;   // vento nas plantas
  if(ven > 0.) p += ven*vec2(sin(T*1.7+p.y*26.+n(p*9.)*6.), .5*cos(T*1.3+p.x*22.))*.0042;
  float co = clamp(abs(g.r-e.z)*c.w*2.2, 0., .03);
  vec3 o;
  if(co > .0012){
    float lod = max(0., log2(co*t.z*.42)); o = vec3(0.); float so=0.;
    float gi = h(gl_FragCoord.xy)*6.283;
    for(int i=0;i<12;i++){ float a=float(i)*2.39996+gi*.35, ra=sqrt((float(i)+.5)/12.); vec3 s=textureLod(f,p+vec2(cos(a),sin(a)*.75)*ra*co,lod).rgb; float b=1.+3.*smoothstep(.75,1.,max(s.r,s.g)); o+=s*b; so+=b; }
    o/=so;
  } else o = texture(f,p).rgb;
  if(t.x < .5){                                    // neblina da serra abrindo
    float z = 1./max(g.r*1.8,.03);
    float dn = fbm(vec2(p.x*3.-T*.07, p.y*4.+T*.02));
    float baixo = smoothstep(.2,.62,p.y);
    float ab = exp(-t.y*.42);
    float fo = 1.-exp(-z*(.012+.05*dn*baixo+.42*ab*(.35+dn)));
    o = mix(o, vec3(.93,.925,.86), clamp(fo,0.,.97));
    o += vec3(1.,.86,.6)*pow(max(0.,1.-length((p-vec2(.2,.12))*vec2(1.,.8))),3.)*.12;
  } else if(t.x < 1.5){                            // lustres acendendo
    float ac = smoothstep(.1,1.3,t.y)*(1.-.35*step(.86,fract(sin(floor(t.y*13.))*43.7))*step(t.y,1.2));
    float bl = textureLod(m,p,4.).b*.5+textureLod(m,p,5.5).b*.9;
    o *= mix(.42,1.02,ac);
    o += vec3(1.,.66,.3)*bl*ac*(.62+.05*sin(T*2.3)) + poeira(1.);
  } else if(t.x < 2.5){                            // luz passando e vapor
    vec2 px = vec2(1./480.,1./640.);
    float gx = texture(m,p+vec2(px.x,0.)).g-texture(m,p-vec2(px.x,0.)).g, gy = texture(m,p+vec2(0.,px.y)).g-texture(m,p-vec2(0.,px.y)).g;
    vec3 no = normalize(vec3(-gx*3.2,-gy*3.2,1.));
    vec2 lp = vec2(mix(-.25,1.25,smoothstep(.2,5.6,t.y)), .16);
    vec3 L = normalize(vec3(lp-p,.42)), H = normalize(L+vec3(0.,0.,1.));
    float lu = dot(o,vec3(.3,.59,.11)), cai = exp(-dot(p-lp,p-lp)*1.7);
    o *= .82+.34*cai*(.55+.75*max(dot(no,L),0.));
    o += vec3(1.,.9,.74)*pow(max(dot(no,H),0.),34.)*cai*(.12+.4*lu)*.6*g.b;
    if(e.w > 0.){
      float mv = textureLod(m,clamp(p+vec2(0.,.1),0.,1.),3.).b*smoothstep(.0,.16,p.y);
      if(mv > .004){                               // so calcula a fumaca onde tem vapor
        float x = p.x*3.4, y = p.y*2.6+T*.2, wv = fbm(vec2(x*.7,y*.8)+T*.03);
        float va = smoothstep(.42,.82,fbm(vec2(x+wv*1.7,y+wv*.8)))*mv;
        o = mix(o, vec3(1.,.98,.94), va*.66*e.w*smoothstep(.2,2.2,t.y));
      }
    }
  } else if(t.x < 3.5){                            // sol entrando pela varanda
    float bl = textureLod(m,p,3.).b*.3+textureLod(m,p,5.).b*.55, nu = .72+.28*sin(T*.33)+.12*sin(T*.9);
    float ra = fbm(vec2((p.x+p.y*.75)*7.+T*.05, 2.))*smoothstep(1.,.25,1.-p.x)*smoothstep(.3,.75,p.y);
    o *= .92+.1*nu;
    o += vec3(1.,.93,.7)*bl*nu*.5 + vec3(1.,.82,.5)*pow(ra,2.)*nu*.55 + poeira(1.25);
  } else {                                         // janelas acendendo de noite
    // cada vão entre os caibros acende sozinho; placa, toldo e telhado clareiam inteiros
    float ja = step(.255,p.x)+step(.46,p.x)+step(p.y < .603 ? .705 : .613,p.x)+step(.768,p.x)*step(.603,p.y), geral = smoothstep(.6,2.6,t.y);
    float ac = smoothstep(0.,.5,t.y-.5-1.1*fract(sin(ja*7.7+2.)*31.)*1.6);
    float vi = 1.+.045*sin(T*3.1+ja*2.)+.03*sin(T*7.3+ja);
    float lim = .562-.037*step(.768,p.x), dentro = smoothstep(.05,.42,textureLod(m,p,1.).b)*smoothstep(lim-.006,lim+.006,p.y);
    o *= mix(1., mix(.13,1.06*vi,ac), max(dentro,.0)) * mix(.55,1.,smoothstep(.3,2.6,t.y));
    o += vec3(1.,.6,.25)*(textureLod(m,p,4.).b*.1+textureLod(m,p,5.5).b*.22)*geral*(1.+.03*sin(T*3.1));
    float lua = length((p-vec2(.108,.137))*vec2(.75,1.));
    o += vec3(.5,.62,.9)*exp(-lua*11.)*(.2+.05*sin(T*.7));
    for(int i=0;i<9;i++){ float k=float(i)*1.7; vec2 vp=vec2(fract(.13+k*.37)+.05*sin(T*.4+k*3.), .74+.2*fract(k*.61)+.045*sin(T*.55+k*2.)); float pis=pow(.5+.5*sin(T*1.1+k*4.),4.); vec2 dd=(p-vp)*vec2(.75,1.); o += vec3(.85,1.,.4)*pis*(exp(-dot(dd,dd)*60000.)+.22*exp(-dot(dd,dd)*3800.)); }
  }
  return tom(o,l);
}
void main(){
  vec3 o;
  if(troca <= 0.) o = cena(fA,mA,rA,cA,eA,tA,lA);
  else {
    float k = fbm(v*vec2(tam.x/tam.y,1.)*2.6+T*.05)*1.15 + length(v-vec2(.5,.42))*.35;
    float a = troca*1.75-.2, s = smoothstep(k-.13,k+.13,a);
    vec3 x = s<.999 ? cena(fA,mA,rA,cA,eA,tA,lA) : vec3(0.), y = s>.001 ? cena(fB,mB,rB,cB,eB,tB,lB) : vec3(0.);
    o = mix(x,y,s) + vec3(1.,.72,.42)*exp(-pow((k-a)/.11,2.))*.3*sin(3.1416*clamp(troca,0.,1.));
  }
  o += (h(gl_FragCoord.xy+fract(T))-.5)*.022;
  cor = vec4(o,1.);
}`;

async function figura(url){
 let b;
 try { const r = await fetch(url); if (!r.ok) throw 0; b = await r.blob(); }
 catch { const i = new Image(); i.crossOrigin = 'anonymous'; i.src = url; await i.decode(); return i; }
 try { return await createImageBitmap(b, {premultiplyAlpha:'none', colorSpaceConversion:'none'}); }
 catch { const i = new Image(); i.src = URL.createObjectURL(b); await i.decode(); return i; }
}
/* a foto parada fica no mesmo recorte da 3D, pra uma não aparecer deslocada da outra */
function alinha(im, c){
 const W = im.parentNode.clientWidth, H = im.parentNode.clientHeight; if (!W || !H || !im.naturalWidth) return;
 const ia = im.naturalWidth/im.naturalHeight, va = W/H, z = c.de.zoom, rw = va < ia ? .5*va/ia : .5, rh = va < ia ? .5 : .5*ia/va;
 const cx = Math.max(rw/z,Math.min(1-rw/z,c.foco[0])), cy = Math.max(rh/z,Math.min(1-rh/z,c.foco[1])), lx = W/(2*rw), ly = H/(2*rh);
 im.style.cssText = `width:${lx*z}px;height:${ly*z}px;max-width:none;inset:auto;left:${W/2-cx*lx*z}px;top:${H/2-cy*ly*z}px`;
}
const respira = () => new Promise(r => setTimeout(r));
/* uma "câmera" desenha num canvas; devolve null se o aparelho não tem WebGL2 */
async function camera(tela){
 const op = {antialias:false, alpha:false, depth:false, stencil:false, powerPreference:'high-performance'};
 // sem placa de vídeo quem desenha é o processador: o navegador recusa o primeiro pedido e a câmera avisa que só serve pra foto parada
 let gl = tela.getContext('webgl2', {...op, failIfMajorPerformanceCaveat:true}); const fraca = !gl;
 if (!gl) gl = tela.getContext('webgl2', op);
 if (!gl) return null;
 const p = gl.createProgram(), U = {}, partes = [[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]].map(([k,s]) => { const o = gl.createShader(k); gl.shaderSource(o,s); gl.compileShader(o); gl.attachShader(p,o); return o; });
 gl.linkProgram(p);
 // a montagem demora em alguns aparelhos: espera sem travar a página
 const x = gl.getExtension('KHR_parallel_shader_compile'); if (x) while (!gl.isContextLost() && !gl.getProgramParameter(p,x.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r,20));
 if (!gl.getProgramParameter(p,gl.LINK_STATUS)) { if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(p), ...partes.map(o => gl.getShaderInfoLog(o))); return null; }
 gl.useProgram(p);
 gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
 const a = gl.getAttribLocation(p,'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);
 for (const k of ['tam','T','troca','fA','mA','fB','mB','rA','rB','cA','cB','eA','eB','tA','tB','lA','lB']) U[k] = gl.getUniformLocation(p,k);
 ['fA','mA','fB','mB'].forEach((k,i)=>gl.uniform1i(U[k],i));
 const textura = im => {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,t);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  im.close?.(); return t;
 };
 const SEM_COR = [1,1,0,1];
 const mist = (a,b,u) => a+(b-a)*u;
 function lado(L, c, g, u, foca, idade, un, W, H, dx, dy){
  const q = k => mist(c.de[k], c.ate[k], u), ia = g.w/g.h, va = W/H; let rw = .5, rh = .5;
  if (va < ia) rw = .5*va/ia; else rh = .5*ia/va;
  const z = q('zoom'); rw /= z; rh /= z;
  const cx = Math.max(rw, Math.min(1-rw, c.foco[0])), cy = Math.max(rh, Math.min(1-rh, c.foco[1]));
  gl.activeTexture(gl.TEXTURE0+un); gl.bindTexture(gl.TEXTURE_2D,g.f); gl.activeTexture(gl.TEXTURE1+un); gl.bindTexture(gl.TEXTURE_2D,g.m);
  gl.uniform4f(U['r'+L],cx,cy,rw,rh);
  gl.uniform4f(U['c'+L],q('x')+dx,q('y')+dy,q('z'),mist(c.de.ap||0,c.ate.ap||0,foca));
  gl.uniform4f(U['e'+L],c.c[0],c.c[1],mist(c.de.f||0,c.ate.f||0,foca),c.vapor||0);
  gl.uniform3f(U['t'+L],c.tipo,idade,g.w); gl.uniform4fv(U['l'+L],c.cor||SEM_COR);
 }
 return {
  gl, tela, fraca,
  // muda o tamanho só quando precisa, porque mudar apaga o desenho
  tamanho(w, h){ if (tela.width === w && tela.height === h) return; tela.width = w; tela.height = h; gl.viewport(0,0,w,h); },
  // calma: espera a página parar de rolar. As duas imagens sobem em momentos separados, pra não juntar o peso num quadro só
  async carrega(nome, maior = '', calma = respira){
   const [f,m] = await Promise.all([figura(`img/${nome}${maior}.webp`), figura(`img/${nome}-mapa.webp`)]), g = {w:f.width, h:f.height};
   await calma(); g.f = textura(f); await calma(); g.m = textura(m); await respira(); return g;
  },
  // espera a placa terminar o que recebeu, sem travar a página; serve pra medir quanto custa um quadro
  async termina(){ const s = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0); gl.flush(); while (s && !gl.isContextLost() && gl.clientWaitSync(s,0,0) === gl.TIMEOUT_EXPIRED) await respira(); gl.deleteSync(s); },
  // A e B: {c: cena, g: foto, u: andamento 0..1, foca, idade}; troca 0..1 mistura A em B
  desenha(A, B, troca, T, W, H, dx=0, dy=0){
   gl.uniform2f(U.tam,W,H); gl.uniform1f(U.T,T); gl.uniform1f(U.troca,B ? Math.max(.0001,troca) : 0);
   lado('A',A.c,A.g,A.u,A.foca,A.idade,0,W,H,dx,dy);
   const b = B || A; lado('B',b.c,b.g,b.u,b.foca,b.idade,2,W,H,dx,dy);
   gl.drawArrays(gl.TRIANGLES,0,3);
  }
 };
}
