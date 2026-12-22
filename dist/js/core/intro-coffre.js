/* L'intro « Le coffre-fort » (choix d'Evan, 22/12/2026) : le volant tourne, la
 * porte s'ouvre, les cartes jaillissent avec le logo, puis on entre.
 *
 * Vraie 3D dessinée en WebGL, sans bibliothèque : aucune image de coffre, tout
 * est construit ici (métal, porte, tiroirs, cartes). Le dessin tourne dans un
 * worker quand le navigateur le permet : l'ouverture de l'appli (catalogue,
 * premier affichage) occupe la page, mais ne fait plus saccader l'intro.
 * Chargé seulement quand l'intro se joue, par core/intro.js, qui explique les
 * messages échangés.
 */
const IntroCoffre = (() => {
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const makeCanvas = (w, h) => {
    if (typeof OffscreenCanvas !== "undefined")
      return new OffscreenCanvas(w, h);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const outCubic = (t) => 1 - (1 - t) ** 3;
  const inOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const smooth = (t) => t * t * (3 - 2 * t);
  const outBack = (t, k = 1.7) => 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2;
  const bump = (t) => Math.sin(Math.PI * clamp(t));
  const rnd = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const TAU = Math.PI * 2;

  /* ---------- Matrices (colonnes) ---------- */
  const mul = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++)
        o[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
    return o;
  };
  const T = (x, y, z) =>
    new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const S = (x, y = x, z = x) =>
    new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
  const RX = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
  };
  const RY = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
  };
  const RZ = (a) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  };
  const M = (...m) => m.reduce(mul);

  /* ---------- Programmes ---------- */
  const MESH_V = `attribute vec3 p;attribute vec3 n;attribute vec2 m;uniform mat4 V,O;varying vec3 P,N;varying vec2 K;varying vec3 L;varying float F;
  void main(){F=n.z;vec4 w=O*vec4(p,1.);P=w.xyz;L=p;N=mat3(O)*n;K=m;gl_Position=V*w;}`;
  const MESH_F = `precision highp float;varying vec3 P,N,L;varying vec2 K;varying float F;
  uniform vec3 eye;uniform float sweep,leak,glow,dim;
  float box(vec3 d,vec3 c,vec3 u,vec3 v,vec2 s,float b){float k=dot(d,c);if(k<=0.)return 0.;vec3 q=d/k-c;
    return smoothstep(s.x+b,s.x-b,abs(dot(q,u)))*smoothstep(s.y+b,s.y-b,abs(dot(q,v)));}
  vec3 env(vec3 d,float b){
    vec3 c=mix(vec3(.012,.022,.06),vec3(.07,.13,.32),smoothstep(-.5,.9,d.y));
    c+=vec3(.95,1.05,1.3)*1.5*box(d,normalize(vec3(-.3,.8,.65)),vec3(1,0,0),normalize(vec3(0,-.6,.8)),vec2(.75,.16),b);
    c+=vec3(.5,.7,1.25)*1.1*box(d,normalize(vec3(-.95,.05,.45)),normalize(vec3(.4,0,.9)),vec3(0,1,0),vec2(.12,.9),b);
    c+=vec3(1.3,.75,.4)*.8*box(d,normalize(vec3(.95,-.1,.5)),normalize(vec3(.4,0,-.9)),vec3(0,1,0),vec2(.1,.8),b);
    float a=d.x*.8+d.y*.35;c+=vec3(1.2,1.25,1.4)*1.3*exp(-pow((a-sweep)/.13,2.))*smoothstep(-.1,.5,d.z);
    return c;}
  float h(vec2 q){return fract(sin(dot(q,vec2(12.9,78.2)))*43758.5);}
  void main(){
    vec3 n=normalize(N),v=normalize(eye-P);if(dot(n,v)<0.)n=-n;
    float id=floor(K.x+.5);vec3 f;float b=.18;vec3 df;
    if(id<.5){f=vec3(.24,.37,.72);df=vec3(.012,.026,.085);}
    else if(id<1.5){f=vec3(1.,.70,.27);df=vec3(.16,.075,.012);b=.12;}
    else if(id<2.5){f=vec3(.07,.11,.24);df=vec3(.006,.011,.03);b=.3;}
    else if(id<3.5){f=vec3(.62,.72,.95);df=vec3(.05,.07,.12);b=.1;}
    else {f=vec3(1.,.75,.3);df=vec3(.3,.14,.02);b=.2;}
    float br=length(L.xy);n=normalize(n+.018*(h(vec2(floor(br*260.),id))-.5)*vec3(L.xy/max(br,.01),0.));
    vec3 r=reflect(-v,n);float fr=pow(1.-max(dot(n,v),0.),4.);
    float spot=.35+.95*exp(-dot(P.xy-vec2(0.,.35),P.xy-vec2(0.,.35))*.16);
    vec3 c=(env(r,b)*mix(f,vec3(.55,.7,1.),fr*.3)+df*(.6+1.6*max(dot(n,normalize(vec3(-.3,.7,.7))),0.)))*spot;
    // Métal brossé en rond : reflets en éventail, comme sur un vrai coffre.
    if(br<1.45&&F>.6&&id<3.5){float g=atan(L.y,L.x);float w=sweep*.35;
      float fan=pow(abs(cos(g-1.05-w)),14.)*1.1+pow(abs(cos(g+.55-w*.6)),26.)*.6+pow(abs(cos(g-2.35-w)),40.)*.35;
      float st=.82+.36*h(vec2(floor(br*340.),3.));c+=f*fan*st*spot*(id<.5?.62:.5)*vec3(.95,1.,1.12);}
    vec3 l=vec3(0.,0.,-.55)-P;float d2=dot(l,l);l/=sqrt(d2);
    c+=vec3(1.,.66,.26)*(.10+dot(f,vec3(.36)))*leak*(max(dot(n,l),0.)*1.5+pow(max(dot(r,l),0.),12.)*1.5)/(0.35+d2);
    if(id>3.5)c+=vec3(1.,.72,.25)*glow*(.35+.65*max(dot(n,v),0.));
    c*=K.y*dim;c=c/(1.+c*.32);gl_FragColor=vec4(pow(c,vec3(.80)),1.);}`;
  const QUAD_V = `attribute vec2 q;uniform mat4 X;varying vec2 u;void main(){u=vec2(q.x+.5,.5-q.y);gl_Position=X*vec4(q,0.,1.);}`;
  const QUAD_F = `precision highp float;varying vec2 u;uniform sampler2D t;uniform vec4 c;uniform vec4 fx;uniform float add;
  // fx : reflet (position), force du reflet, holo, lumière dorée
  void main(){vec4 k=texture2D(t,u);vec3 o=k.rgb*c.rgb;
    float a=u.x+u.y*.35;float s=exp(-pow((a-fx.x)/.09,2.))*fx.y;
    if(fx.z>0.){vec3 w=.5+.5*cos(6.283*(vec3(0.,.33,.67)+a*1.3+fx.x*1.1));o=mix(o,o*(.66+w*.55),fx.z);}
    o+=k.a*s*vec3(1.,.97,.88);o+=k.a*fx.w*vec3(1.,.66,.25);
    gl_FragColor=vec4(o,k.a*(1.-add))*c.a;}`;
  const DOT_V = `attribute vec4 p;attribute vec4 c;uniform mat4 V;uniform float k;varying vec4 C;void main(){C=c;gl_Position=V*vec4(p.xyz,1.);gl_PointSize=min(p.w*k/gl_Position.w,400.);}`;
  const DOT_F = `precision mediump float;varying vec4 C;void main(){vec2 d=gl_PointCoord*2.-1.;float r=dot(d,d);if(r>1.)discard;
    float g=pow(1.-r,3.);float s=max(0.,1.-abs(d.x)*9.)*(1.-abs(d.y))+max(0.,1.-abs(d.y)*9.)*(1.-abs(d.x));
    float i=mix(g+pow(1.-r,16.)*1.2,s*.9+pow(1.-r,20.),step(1.5,C.a));gl_FragColor=vec4(C.rgb*i*fract(C.a*.999),0.);}`;
  const SKY_V = `attribute vec2 q;varying vec2 u;void main(){u=q*2.;gl_Position=vec4(q*2.,.9999,1.);}`;
  const SKY_F = `precision mediump float;varying vec2 u;uniform vec2 h;uniform float a,warm;
  void main(){float d=length(u*h*vec2(.8,1.)-vec2(0.,.1));
    vec3 c=mix(vec3(.066,.125,.30),vec3(.018,.036,.09),smoothstep(0.,2.6,d))+warm*vec3(1.,.55,.18)*exp(-d*d*.55);
    gl_FragColor=vec4(c*a,a);}`;

  /* ---------- Formes en métal ---------- */
  const builder = () => {
    const v = [];
    const tri = (a, b, c, na, nb, nc, m, ao = [1, 1, 1]) => {
      [
        [a, na, ao[0]],
        [b, nb, ao[1]],
        [c, nc, ao[2]],
      ].forEach(([p, n, o]) => v.push(...p, ...n, m, o));
    };
    const nrm = (a, b, c) => {
      const u = b.map((x, i) => x - a[i]),
        w = c.map((x, i) => x - a[i]);
      const n = [
        u[1] * w[2] - u[2] * w[1],
        u[2] * w[0] - u[0] * w[2],
        u[0] * w[1] - u[1] * w[0],
      ];
      const l = Math.hypot(...n) || 1;
      return n.map((x) => x / l);
    };
    const api = {
      v,
      face(a, b, c, m, ao) {
        const n = nrm(a, b, c);
        tri(a, b, c, n, n, n, m, ao);
      },
      quad(a, b, c, d, m, ao = 1) {
        const n = nrm(a, b, c);
        tri(a, b, c, n, n, n, m, [ao, ao, ao]);
        tri(a, c, d, n, n, n, m, [ao, ao, ao]);
      },
      // Tour : profil [r, z, matière, ombre] tourné autour de z.
      lathe(prof, n = 96) {
        for (let i = 0; i < prof.length - 1; i++) {
          const [r0, z0, m, o0 = 1] = prof[i],
            [r1, z1, , o1 = 1] = prof[i + 1];
          const dr = r1 - r0,
            dz = z1 - z0,
            l = Math.hypot(dr, dz) || 1,
            nr = -dz / l,
            nz = dr / l;
          for (let k = 0; k < n; k++) {
            const a = (k / n) * TAU,
              b = ((k + 1) / n) * TAU,
              ca = Math.cos(a),
              sa = Math.sin(a),
              cb = Math.cos(b),
              sb = Math.sin(b);
            const p = [r0 * ca, r0 * sa, z0],
              q = [r1 * ca, r1 * sa, z1],
              r = [r1 * cb, r1 * sb, z1],
              s = [r0 * cb, r0 * sb, z0];
            const na = [nr * ca, nr * sa, nz],
              nb = [nr * cb, nr * sb, nz];
            tri(p, q, r, na, na, nb, m, [o0, o1, o1]);
            tri(p, r, s, na, nb, nb, m, [o0, o1, o0]);
          }
        }
      },
      // Tige de a vers b, rayon r, bouts bombés.
      rod(a, b, r, m, n = 14) {
        const d = b.map((x, i) => x - a[i]),
          l = Math.hypot(...d),
          w = d.map((x) => x / l);
        const u0 = Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
        let u = [
          w[1] * u0[2] - w[2] * u0[1],
          w[2] * u0[0] - w[0] * u0[2],
          w[0] * u0[1] - w[1] * u0[0],
        ];
        const lu = Math.hypot(...u);
        u = u.map((x) => x / lu);
        const t = [
          w[1] * u[2] - w[2] * u[1],
          w[2] * u[0] - w[0] * u[2],
          w[0] * u[1] - w[1] * u[0],
        ];
        const rings = [
          [0, 0.55, -0.7],
          [r * 0.45, 1, 0],
          [l - r * 0.45, 1, 0],
          [l, 0.55, 0.7],
        ];
        const at = (k, [h, s]) => {
          const g = (k / n) * TAU,
            c = Math.cos(g) * r * s,
            e = Math.sin(g) * r * s;
          return a.map((x, i) => x + w[i] * h + u[i] * c + t[i] * e);
        };
        const no = (k, f) => {
          const g = (k / n) * TAU,
            c = Math.cos(g),
            e = Math.sin(g),
            q = Math.sqrt(1 - f * f);
          return a.map((_, i) => (u[i] * c + t[i] * e) * q + w[i] * f);
        };
        for (let j = 0; j < 3; j++)
          for (let k = 0; k < n; k++) {
            const A = at(k, rings[j]),
              B = at(k, rings[j + 1]),
              C = at(k + 1, rings[j + 1]),
              D = at(k + 1, rings[j]);
            const f = j === 1 ? [0, 0] : [rings[j][2], rings[j + 1][2]];
            tri(A, B, C, no(k, f[0]), no(k, f[1]), no(k + 1, f[1]), m);
            tri(A, C, D, no(k, f[0]), no(k + 1, f[1]), no(k + 1, f[0]), m);
          }
        for (const [q, f] of [
          [0, -1],
          [3, 1],
        ])
          for (let k = 0; k < n; k++) {
            const N = w.map((x) => x * f);
            tri(
              at(0, rings[q]),
              at(k, rings[q]),
              at(k + 1, rings[q]),
              N,
              N,
              N,
              m,
            );
          }
      },
      torus(R, r, z, m, n = 72, k = 16) {
        const p = (i, j) => {
          const a = (i / n) * TAU,
            b = (j / k) * TAU;
          const c = R + r * Math.cos(b);
          return [
            [c * Math.cos(a), c * Math.sin(a), z + r * Math.sin(b)],
            [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)],
          ];
        };
        for (let i = 0; i < n; i++)
          for (let j = 0; j < k; j++) {
            const A = p(i, j),
              B = p(i + 1, j),
              C = p(i + 1, j + 1),
              D = p(i, j + 1);
            tri(A[0], B[0], C[0], A[1], B[1], C[1], m);
            tri(A[0], C[0], D[0], A[1], C[1], D[1], m);
          }
      },
      // L'Éclat : étoile à quatre branches bombée, à facettes.
      star(R, z, H, m, n = 48) {
        const out = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          const k = Math.abs((((i / n) * 4) % 1) - 0.5) * 2;
          const r = R * (0.27 + 0.73 * k ** 2.6);
          out.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
        for (let i = 0; i < n; i++) {
          const a = out[i],
            b = out[(i + 1) % n];
          const a2 = [a[0] * 0.9, a[1] * 0.9, z + H * 0.32],
            b2 = [b[0] * 0.9, b[1] * 0.9, z + H * 0.32],
            c = [0, 0, z + H];
          const o1 = [a[0], a[1], z],
            o2 = [b[0], b[1], z];
          api.face(a2, b2, c, m);
          api.quad(o1, o2, b2, a2, m, 0.8);
        }
      },
      // Tiroir de coffre : façade biseautée + petite étoile dorée.
      drawer(x, y, w, h, z) {
        const f = (s, zz) => [
          [x - w / 2 + s, y - h / 2 + s, zz],
          [x + w / 2 - s, y - h / 2 + s, zz],
          [x + w / 2 - s, y + h / 2 - s, zz],
          [x - w / 2 + s, y + h / 2 - s, zz],
        ];
        const steps = [
          [0, 0, 0, 0.5],
          [0.018, 0.05, 0, 1],
          [0.05, 0.05, 1, 1],
          [0.062, 0.035, 0, 0.8],
          [0.075, 0.035, 0, 1],
        ];
        for (let i = 0; i < steps.length - 1; i++) {
          const a = f(steps[i][0], z + steps[i][1]),
            b = f(steps[i + 1][0], z + steps[i + 1][1]);
          for (let k = 0; k < 4; k++)
            api.quad(
              a[k],
              a[(k + 1) % 4],
              b[(k + 1) % 4],
              b[k],
              steps[i][2],
              steps[i][3],
            );
        }
        const c = f(0.075, z + 0.035);
        api.quad(c[0], c[1], c[2], c[3], 0);
        const at = v.length;
        api.star(0.085, z + 0.036, 0.04, 4, 16);
        for (let i = at; i < v.length; i += 8) {
          v[i] += x;
          v[i + 1] += y;
        }
      },
    };
    return api;
  };

  /* ---------- Cartes dessinées (comme celles du logo) ---------- */
  const CARDS = [
    ["#2f6fc4", "#0f2f6e"],
    ["#e2493a", "#8d1420"],
    ["#9a5bd0", "#4a2188"],
    ["#fff", "#aab6e8"],
  ];
  const cardCanvas = ([a, b], eclat, holo) => {
    const c = makeCanvas(256, 358);
    const g = c.getContext("2d");
    const rr = (x, r) => {
      g.beginPath();
      g.roundRect(x, x, 256 - 2 * x, 358 - 2 * x, r);
    };
    rr(1, 20);
    g.fillStyle = "#fff";
    g.fill();
    let l = g.createLinearGradient(0, 0, 256, 358);
    l.addColorStop(0, "#ffe9a8");
    l.addColorStop(0.45, "#d8962c");
    l.addColorStop(0.6, "#fff0bd");
    l.addColorStop(1, "#b87217");
    rr(7, 15);
    g.fillStyle = l;
    g.fill();
    l = g.createLinearGradient(30, 0, 220, 358);
    if (holo)
      [
        "#9fd4f5",
        "#cfa9ee",
        "#f0b8cf",
        "#efdc92",
        "#9fe0c2",
        "#94b8f2",
      ].forEach((k, i) => l.addColorStop(i / 5, k));
    else {
      l.addColorStop(0, a);
      l.addColorStop(1, b);
    }
    rr(15, 9);
    g.fillStyle = l;
    g.fill();
    g.save();
    g.clip();
    g.globalAlpha = holo ? 0.5 : 0.16;
    g.fillStyle = "#fff";
    for (let i = 0; i < 16; i++) {
      g.beginPath();
      g.moveTo(128, 179);
      g.arc(128, 179, 300, (i / 16) * TAU, ((i + 0.42) / 16) * TAU);
      g.fill();
    }
    g.globalAlpha = 0.55;
    g.strokeStyle = holo ? "#fff" : "#ffd98a";
    g.lineWidth = 2.5;
    g.beginPath();
    g.ellipse(128, 179, 88, 150, 0.35, 0, TAU);
    g.stroke();
    g.beginPath();
    g.ellipse(128, 179, 88, 150, -0.35, 0, TAU);
    g.stroke();
    g.globalAlpha = 1;
    const r = g.createRadialGradient(128, 179, 5, 128, 179, 120);
    r.addColorStop(0, "rgba(255,236,170,.75)");
    r.addColorStop(1, "rgba(255,220,140,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 256, 358);
    g.restore();
    g.shadowColor = "rgba(10,10,40,.5)";
    g.shadowBlur = 12;
    g.shadowOffsetY = 4;
    g.drawImage(eclat, 58, 109, 140, 140);
    return c;
  };
  // L'Éclat seul, sans sa petite étoile (dist/img/eclat.webp).
  const soloStar = (img) => {
    const c = makeCanvas(236, 236);
    const g = c.getContext("2d");
    g.drawImage(img, -10, -20);
    g.clearRect(160, 0, 76, 66);
    return c;
  };
  const glowCanvas = () => {
    const c = makeCanvas(256, 256);
    const g = c.getContext("2d");
    const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (let i = 0; i <= 12; i++) {
      const k = i / 12;
      r.addColorStop(k, `rgba(255,255,255,${((1 - k) ** 2.6).toFixed(4)})`);
    }
    g.fillStyle = r;
    g.fillRect(0, 0, 256, 256);
    return c;
  };
  const raysCanvas = () => {
    const c = makeCanvas(1024, 1024);
    const g = c.getContext("2d");
    g.translate(512, 512);
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * TAU + rnd(i) * 0.2,
        w = 0.012 + rnd(i + 90) * 0.05,
        R = 300 + rnd(i + 50) * 210;
      const r = g.createRadialGradient(0, 0, 30, 0, 0, R);
      r.addColorStop(0, "rgba(255,255,255,.55)");
      r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, R, a - w, a + w);
      g.fill();
    }
    return c;
  };

  function create({ canvas, images, calm, width, height, ratio }) {
    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: "high-performance",
    });
    if (!gl) return null;
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      for (const [k, s] of [
        [gl.VERTEX_SHADER, vs],
        [gl.FRAGMENT_SHADER, fs],
      ]) {
        const o = gl.createShader(k);
        gl.shaderSource(o, s);
        gl.compileShader(o);
        if (!gl.getShaderParameter(o, gl.COMPILE_STATUS))
          throw new Error(gl.getShaderInfoLog(o));
        gl.attachShader(p, o);
      }
      gl.linkProgram(p);
      const u = {},
        a = {};
      for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
        const n = gl.getActiveUniform(p, i).name;
        u[n] = gl.getUniformLocation(p, n);
      }
      for (
        let i = 0;
        i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
        i++
      ) {
        const n = gl.getActiveAttrib(p, i).name;
        a[n] = gl.getAttribLocation(p, n);
      }
      return { p, u, a };
    };
    const pm = prog(MESH_V, MESH_F),
      pq = prog(QUAD_V, QUAD_F),
      pd = prog(DOT_V, DOT_F),
      ps = prog(SKY_V, SKY_F);
    const buf = (d, use = gl.STATIC_DRAW) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, d, use);
      return b;
    };
    const qb = buf(
        new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]),
      ),
      db = gl.createBuffer();
    const mesh = (b) => ({ b: buf(new Float32Array(b.v)), n: b.v.length / 8 });
    const tex = (img) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      // Taille ramenée à une puissance de deux : images nettes même petites.
      const p2 = (n) => 2 ** Math.ceil(Math.log2(n));
      const c = makeCanvas(p2(img.width), p2(img.height));
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const e = gl.getExtension("EXT_texture_filter_anisotropic");
      if (e) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return t;
    };
    const star = soloStar(images.star);
    const X = {
      left: tex(images.left),
      right: tex(images.right),
      spark: tex(images.spark),
      name: tex(images.name),
      glow: tex(glowCanvas()),
      rays: tex(raysCanvas()),
      cards: CARDS.map((c, i) => tex(cardCanvas(c, star, i === 3))),
    };

    /* ---------- Écran et caméra ---------- */
    const D = 4;
    let W = width,
      H = height,
      R,
      hx,
      hy,
      px;
    // q : finesse (1 = normale) ; baissée si l'appareil ne suit pas.
    const resize = (q = 1, w = W, h = H) => {
      W = w;
      H = h;
      const k = Math.min(ratio, 2, Math.sqrt(2.6e6 / (W * H))) * q;
      canvas.width = Math.round(W * k);
      canvas.height = Math.round(H * k);
      px = k;
      // Coffre entier, cadre compris, même sur un téléphone (demande d'Evan).
      R = Math.min(W * 0.345, H * 0.4);
      hx = W / 2 / R;
      hy = H / 2 / R;
    };
    resize();
    const P = () => {
      const n = 0.05,
        f = 60;
      return new Float32Array([
        D / hx,
        0,
        0,
        0,
        0,
        D / hy,
        0,
        0,
        0,
        0,
        -(f + n) / (f - n),
        -1,
        0,
        0,
        (-2 * f * n) / (f - n),
        0,
      ]);
    };
    let VP, eye;
    const camera = (x = 0, y = 0, z = 0, roll = 0) => {
      eye = [x, y, D + z];
      VP = M(P(), RZ(roll), T(-x, -y, -D - z));
    };

    /* ---------- Dessin ---------- */
    const attr = (l, n, s, o) => {
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, s, o);
    };
    const metal = (m, O, o = {}) => {
      gl.useProgram(pm.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
      attr(pm.a.p, 3, 32, 0);
      attr(pm.a.n, 3, 32, 12);
      attr(pm.a.m, 2, 32, 24);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.uniformMatrix4fv(pm.u.V, false, VP);
      gl.uniformMatrix4fv(pm.u.O, false, O);
      gl.uniform3fv(pm.u.eye, eye);
      gl.uniform1f(pm.u.sweep, o.sweep ?? -3);
      gl.uniform1f(pm.u.leak, o.leak ?? 0);
      gl.uniform1f(pm.u.glow, o.glow ?? 0);
      gl.uniform1f(pm.u.dim, o.dim ?? 1);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    };
    const quad = (t, O, o = {}) => {
      const a = o.a ?? 1;
      if (a <= 0.003) return;
      gl.useProgram(pq.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, qb);
      attr(pq.a.q, 2, 0, 0);
      gl.depthMask(false);
      o.depth ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniformMatrix4fv(pq.u.X, false, mul(VP, O));
      const c = o.c || [1, 1, 1];
      gl.uniform4f(pq.u.c, c[0], c[1], c[2], a);
      gl.uniform4f(
        pq.u.fx,
        o.shine ?? -9,
        o.force ?? 0,
        o.holo ?? 0,
        o.gold ?? 0,
      );
      gl.uniform1f(pq.u.add, o.add ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    let dots = [];
    const dot = (x, y, z, s, c, a, sharp) => {
      if (a > 0.004 && s > 0)
        dots.push(
          x,
          y,
          z,
          s,
          c[0],
          c[1],
          c[2],
          Math.min(a, 0.998) + (sharp ? 2 : 0),
        );
    };
    const flush = (depth) => {
      if (!dots.length) return;
      gl.useProgram(pd.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, db);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(dots), gl.DYNAMIC_DRAW);
      attr(pd.a.p, 4, 32, 0);
      attr(pd.a.c, 4, 32, 16);
      depth ? gl.enable(gl.DEPTH_TEST) : gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.uniformMatrix4fv(pd.u.V, false, VP);
      gl.uniform1f(pd.u.k, R * px * D);
      gl.drawArrays(gl.POINTS, 0, dots.length / 8);
      dots = [];
    };
    const sky = (o = {}) => {
      gl.useProgram(ps.p);
      gl.bindBuffer(gl.ARRAY_BUFFER, qb);
      attr(ps.a.q, 2, 0, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.uniform2f(ps.u.h, hx, hy);
      gl.uniform1f(ps.u.a, o.a ?? 1);
      gl.uniform1f(ps.u.warm, o.warm ?? 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    // Efface en douceur tout ce qui est déjà dessiné (version douce).
    const erase = (a) => {
      gl.blendColor(0, 0, 0, a);
      gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA);
      sky();
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    };
    const glow = (x, y, z, s, a, c = [1, 0.72, 0.32], depth = false) =>
      quad(X.glow, M(T(x, y, z), S(s, s, 1)), { a, c, add: true, depth });
    const rays = (x, y, z, s, a, turn, c = [1, 0.8, 0.45], depth = false) =>
      quad(X.rays, M(T(x, y, z), RZ(turn), S(s, s, 1)), {
        a,
        c,
        add: true,
        depth,
      });
    const CR = 358 / 256;
    // Carte : O = position et rotation ; la face change selon le côté vu.
    const card = (O, w, i, o = {}) => {
      const m = O,
        facing =
          m[8] * (eye[0] - m[12]) +
            m[9] * (eye[1] - m[13]) +
            m[10] * (eye[2] - m[14]) >=
          0;
      const k = facing ? i % 4 : (i + 1) % 4;
      const nx = m[8],
        ny = m[9],
        nz = Math.abs(m[10]);
      const li =
        clamp(0.35 + 0.65 * nz + ny * 0.35 - nx * 0.15, 0.2, 1.25) *
        (o.light ?? 1);
      quad(X.cards[k], mul(O, S(w, w * CR, 1)), {
        a: o.a,
        c: [li, li, li],
        shine: 0.65 + nx * 1.6 + ny * 0.9 + (o.shine ?? 0),
        force: 0.42 * (o.light ?? 1),
        holo: k === 3 ? 0.8 : 0,
        gold: o.gold ?? 0,
        depth: o.depth,
      });
    };

    /* ---------- Le logo, monté calque par calque ---------- */
    const LW = () => Math.min(540, W * 0.9) / R,
      LA = 463 / 1000;
    // Où le logo se pose : celui de l'écran des deux portes (null : il s'efface).
    let target = null,
      lands = true;
    const place = () => {
      const r = target || { x: W / 2 - 140, y: 42, width: 280 };
      return {
        x: (r.x + r.width / 2 - W / 2) / R,
        y: (H / 2 - r.y - (r.width * LA) / 2) / R,
        w: r.width / R,
      };
    };
    // k : { name, cards, spark (0→1, avec rebond), shine, x, y, z, w, rot }
    const logo = (k) => {
      const w = k.w,
        h = w * LA,
        base = M(
          T(k.x, k.y, k.z || 0),
          RX(k.rx || 0),
          RY(k.ry || 0),
          RZ(k.rot || 0),
        );
      const layer = (t, s, ox, oy, dx, dy, r, o) => {
        if (s <= 0.001) return;
        quad(
          t,
          M(
            base,
            T(ox * w + dx * w, oy * h + dy * h, 0),
            RZ(r),
            S(s),
            T(-ox * w, -oy * h, 0),
            S(w, h, 1),
          ),
          o,
        );
      };
      const c = k.cards,
        f = k.float || 0,
        q = 1 - clamp(c);
      layer(
        X.left,
        0.45 + 0.55 * c,
        -0.1,
        -0.1,
        0.16 * q,
        -0.34 * q + f,
        -0.3 * (1 - c),
        { a: clamp(c * 3) * (k.a ?? 1) },
      );
      layer(
        X.right,
        0.45 + 0.55 * c,
        0.1,
        -0.1,
        -0.16 * q,
        -0.34 * q - f,
        0.3 * (1 - c),
        { a: clamp(c * 3) * (k.a ?? 1) },
      );
      if (k.spark > 0)
        layer(X.spark, k.spark, 0.015, 0.26, 0, 0, k.sparkTurn || 0, {
          a: clamp(k.spark * 2) * (k.a ?? 1),
        });
      layer(X.name, k.name, 0, -0.14, 0, 0, 0, {
        a: clamp(k.name * 2.5) * (k.a ?? 1),
        shine: k.shine ?? -9,
        force: 0.75,
        gold: k.gold || 0,
      });
    };
    // Du milieu de l'écran jusqu'à sa vraie place, en haut de l'écran des portes.
    const glide = (p, y = 0) => {
      const g = place(),
        e = inOut(p);
      return { x: lerp(0, g.x, e), y: lerp(y, g.y, e), w: lerp(LW(), g.w, e) };
    };
    const start = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      dots = [];
    };

    /* ---------- Le coffre ---------- */
    const wall = builder(),
      door = builder(),
      wheel = builder(),
      bolt = builder();
    // Mur : cadre épais, puis tiroirs tout autour.
    wall.lathe(
      [
        [0.93, -0.95, 1, 0.5],
        [0.93, -0.8, 1, 0.7],
        [0.97, -0.78, 2, 0.8],
        [0.97, -0.52, 1, 0.8],
        [1.0, -0.5, 2, 0.8],
        [1.0, -0.2, 1, 0.9],
        [1.0, -0.02, 1, 0.9],
        [1.03, 0.05, 1],
        [1.1, 0.05, 1],
        [1.13, 0.0, 2, 0.5],
        [1.15, 0.0, 0, 0.6],
        [1.17, 0.09, 0],
        [1.34, 0.09, 0],
        [1.37, 0.05, 1, 0.8],
        [1.4, 0.02, 2, 0.6],
        [1.44, -0.02, 0, 0.3],
        [1.6, -0.02, 0, 0.55],
        [7, -0.02, 0, 0.55],
      ],
      120,
    );
    for (let i = 0; i < 16; i++) {
      const a = ((i + 0.5) / 16) * TAU;
      wall.rod(
        [Math.cos(a) * 1.255, Math.sin(a) * 1.255, 0.05],
        [Math.cos(a) * 1.255, Math.sin(a) * 1.255, 0.125],
        0.034,
        1,
      );
    }
    const dw = 0.46;
    // Seulement ce que l'écran peut montrer.
    const cols = Math.min(10, Math.ceil((hx * 1.3 + 0.3) / 0.5)),
      rows = Math.min(5, Math.ceil(Math.max(0, hy * 1.3 - 1.45) / 0.66));
    for (let i = -cols; i <= cols; i++) {
      const x = i * (dw + 0.04);
      for (let j = 0; j < rows; j++)
        for (const s of [1, -1]) {
          wall.drawer(x, s * (1.79 + j * 0.66), dw, 0.62, -0.02);
        }
      for (const y of [-1.095, -0.365, 0.365, 1.095])
        if (
          Math.hypot(
            Math.max(0, Math.abs(x) - dw / 2),
            Math.max(0, Math.abs(y) - 0.345),
          ) > 1.43
        )
          wall.drawer(x, y, dw, 0.69, -0.02);
    }
    // Porte : marches de métal, épaisseur visible quand elle pivote.
    door.lathe(
      [
        [0, 0.1, 0],
        [0.5, 0.1, 0],
        [0.52, 0.13, 1],
        [0.57, 0.13, 1],
        [0.59, 0.08, 2, 0.5],
        [0.62, 0.05, 0, 0.6],
        [0.9, 0.05, 0],
        [0.92, 0.02, 1, 0.8],
        [0.975, 0.02, 1],
        [0.985, 0.0, 1],
        [0.985, -0.12, 0],
        [0.93, -0.12, 0],
        [0.93, -0.34, 1],
        [0.86, -0.37, 1],
        [0.8, -0.37, 2, 0.5],
        [0.79, -0.34, 0],
        [0.56, -0.34, 0],
        [0.55, -0.37, 1],
        [0.5, -0.38, 1],
        [0.49, -0.34, 2, 0.5],
        [0.47, -0.34, 0],
        [0.0, -0.34, 0],
      ],
      120,
    );
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * TAU,
        l = i % 5 ? 0.02 : 0.045;
      door.rod(
        [Math.cos(a) * (0.545 - l / 2), Math.sin(a) * (0.545 - l / 2), 0.131],
        [Math.cos(a) * (0.545 + l / 2), Math.sin(a) * (0.545 + l / 2), 0.131],
        0.005,
        2,
        6,
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      for (const r of [0.68, 0.82]) {
        const x = Math.cos(a),
          y = Math.sin(a),
          k = 0.075;
        door.rod(
          [x * r - y * k, y * r + x * k, 0.075],
          [x * r + y * k, y * r - x * k, 0.075],
          0.042,
          0,
        );
      }
    }
    {
      const back = builder();
      back.star(0.32, 0, 0.09, 1);
      for (let i = 0; i < back.v.length; i += 8) {
        const v = back.v.slice(i, i + 8);
        door.v.push(-v[0], v[1], -0.345 - v[2], -v[3], v[4], -v[5], v[6], v[7]);
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU,
          x = Math.cos(a) * 0.675,
          y = Math.sin(a) * 0.675;
        door.rod([x, y, -0.33], [x, y, -0.385], 0.035, 1);
      }
    }
    bolt.rod([0.63, 0, 0.09], [0.955, 0, 0.09], 0.036, 3);
    wheel.torus(0.36, 0.034, 0.27, 1);
    wheel.lathe(
      [
        [0.17, 0.09, 1],
        [0.16, 0.24, 1],
        [0.14, 0.27, 1],
        [0, 0.27, 1],
      ].reverse(),
      48,
    );
    wheel.lathe(
      [
        [0, 0.285, 0],
        [0.13, 0.285, 1],
        [0.16, 0.26, 1],
        [0.17, 0.1, 1],
        [0.18, 0.1, 1],
      ],
      48,
    );
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + TAU / 4;
      wheel.rod(
        [Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.22],
        [Math.cos(a) * 0.47, Math.sin(a) * 0.47, 0.275],
        0.024,
        1,
      );
      const x = Math.cos(a) * 0.47,
        y = Math.sin(a) * 0.47;
      wheel.rod(
        [x * 0.96, y * 0.96, 0.275],
        [x * 1.08, y * 1.08, 0.28],
        0.036,
        3,
      );
    }
    wheel.star(0.125, 0.286, 0.06, 4);
    const mWall = mesh(wall),
      mDoor = mesh(door),
      mWheel = mesh(wheel),
      mBolt = mesh(bolt);
    const UN = calm ? 1.0 : 0.78,
      OPEN = UN + 0.1,
      LOGO = OPEN + (calm ? 0.7 : 0.32),
      GO = calm ? 2.85 : 2.25,
      END = GO + 0.72;
    return {
      resize,
      // Lenteur de la scène : 1,42 → environ 4 s en tout (demande d'Evan).
      pace: calm ? 1.15 : 1.42,
      // Le logo tient ici tant que l'appli n'est pas prête dessous.
      hold: GO,
      end: END,
      // La porte bouge ; puis, à `sight`, on peut voir l'appli derrière.
      open: OPEN,
      sight: OPEN + 0.45,
      aim(rect) {
        target = rect;
        lands = !!rect;
      },
      // t : horloge de la scène ; seen (0 → 1) : la lumière laisse voir
      // l'appli dans l'ouverture ; idle : horloge qui ne s'arrête jamais.
      frame(t, seen, idle) {
        start();
        const turn = inOut(seg(t, 0.12, UN)),
          un = outBack(seg(t, UN - 0.08, UN + 0.12), 2.2),
          open = seg(t, OPEN, OPEN + (calm ? 1.1 : 0.85)),
          swing = smooth(open) * 0.35 + outCubic(open) * 0.65;
        const go = seg(t, GO, END),
          dive = inOut(go);
        const shake = calm
          ? 0
          : Math.exp(-Math.max(0, t - UN) * 14) * (t > UN ? 1 : 0) * 0.02;
        const land = outCubic(seg(t, 0, 0.9));
        camera(
          Math.sin(t * 90) * shake,
          Math.cos(t * 77) * shake,
          calm
            ? 0
            : lerp(0.75, 0.12, land) -
                0.25 * smooth(seg(t, OPEN, GO)) -
                dive * 3.9,
          calm ? 0 : lerp(-0.05, 0, land),
        );
        const leak =
          seg(t, UN, UN + 0.25) * 0.5 +
          3.2 * outCubic(seg(t, OPEN, OPEN + 0.5));
        const inside = 1 - smooth(seen);
        const fade = calm ? 1 - seg(t, GO + 0.1, END - 0.1) : 1;
        sky({ a: inside, warm: 0.7 * seg(t, UN, OPEN + 0.3) });
        const on = seg(t, 0, 0.3),
          sweep = lerp(-1.5, 1.6, smooth(seg(t, 0.05, 0.95))) + (t > 1 ? 9 : 0);
        if (t > UN) {
          const g = outCubic(seg(t, UN, OPEN + 0.45)) * inside;
          glow(0, 0, -0.75, 5.2, g * 0.8, [1, 0.5, 0.14]);
          glow(0, 0, -0.75, 2.5, g, [0.9, 0.85, 0.75]);
        }
        if (fade > 0 && go < 0.98) {
          const o = {
            sweep,
            leak: leak * (0.2 + 0.8 * inside),
            glow: seg(t, UN - 0.25, UN) * 1.6,
            dim:
              (0.22 + 0.9 * on) *
              (t > OPEN ? 1 - 0.25 * seg(t, OPEN + 0.3, GO) : 1),
          };
          metal(mWall, S(1), o);
          const O = M(T(-1.06, 0, 0.02), RY(-swing * 2.4), T(1.06, 0, 0));
          metal(mDoor, O, o);
          for (let i = 0; i < 8; i++)
            metal(
              mBolt,
              M(O, RZ(((i + 0.5) / 8) * TAU), T(-0.1 * un + 0.03, 0, 0)),
              o,
            );
          metal(mWheel, M(O, RZ(-turn * (calm ? 2.6 : 4.4) - 0.12 * un)), o);
          // Cran doré au centre du volant.
          const s = bump(seg(t, UN - 0.12, UN + 0.35));
          if (s > 0) glow(0, 0, 0.45, 1.5, s * 0.9 * (1 - open));
        }
        // Fente lumineuse autour de la porte, puis faisceaux.
        const rim =
          seg(t, UN, UN + 0.12) * (1 - seg(t, OPEN + 0.1, OPEN + 0.45));
        if (rim > 0)
          for (let i = 0; i < 90; i++) {
            const a = (i / 90) * TAU;
            dot(
              Math.cos(a) * 0.995,
              Math.sin(a) * 0.995,
              0.07,
              0.17,
              [1, 0.72, 0.3],
              rim * (0.35 + 0.3 * rnd(i)),
            );
          }
        flush(true);
        const beam =
          outCubic(seg(t, OPEN, OPEN + 0.5)) *
          (1 - 0.72 * seg(t, LOGO + 0.2, LOGO + 0.8)) *
          (1 - seg(t, GO - 0.1, GO + 0.3)) *
          (calm ? 0.5 : 1);
        rays(
          0,
          0,
          0.1,
          5.6 + t,
          beam * 0.6,
          idle * 0.16,
          [1, 0.74, 0.36],
          true,
        );
        glow(0, 0, 0.1, 4.6, beam * 0.4, [1, 0.6, 0.24], true);
        // Cartes éjectées du coffre, vers nous.
        if (!calm) {
          const list = [];
          for (let i = 0; i < 26; i++) {
            const p = seg(
              t,
              OPEN + 0.12 + rnd(i) * 0.4,
              OPEN + 0.95 + rnd(i) * 0.5,
            );
            if (p <= 0 || p >= 1) continue;
            const a = (i / 26) * TAU * 3.1 + rnd(i + 9),
              e = p ** 1.5;
            const wide = 0.25 + rnd(i + 4) * 0.5;
            list.push([
              -0.6 + e * 4.9,
              i,
              p,
              Math.cos(a) * (0.12 + wide * outCubic(p) * Math.max(1, hx * 0.8)),
              Math.sin(a) * (0.12 + wide * outCubic(p) * Math.max(1, hy * 0.8)),
              a,
            ]);
          }
          list
            .sort((a, b) => a[0] - b[0])
            .forEach(([z, i, p, x, y, a]) =>
              card(
                M(
                  T(x, y, z),
                  RZ(a + p * 2),
                  RX(p * 5 + i),
                  RY(p * 6 * (rnd(i) - 0.3) + i),
                ),
                0.24,
                i,
                { light: 1.15, gold: 0.35 * (1 - p), a: clamp((3.7 - z) * 2) },
              ),
            );
        }
        for (let i = 0; i < 90; i++) {
          const p = seg(t, OPEN + rnd(i) * 0.7, OPEN + 1.1 + rnd(i) * 0.9);
          if (p <= 0 || p >= 1) continue;
          const a = rnd(i + 3) * TAU,
            r = 0.2 + outCubic(p) * (0.6 + rnd(i + 7) * 2.2) * (calm ? 0.5 : 1);
          dot(
            Math.cos(a) * r,
            Math.sin(a) * r + p * 0.2,
            p * 1.4,
            0.03 + rnd(i + 5) * 0.09,
            [1, 0.8, 0.42],
            bump(p) * 0.9,
            i % 3 === 0,
          );
        }
        flush(false);
        if (fade < 1) erase(fade);
        // Le logo sort de la lumière.
        const q = seg(t, LOGO, LOGO + (calm ? 0.7 : 0.5));
        if (q > 0) {
          const e = calm ? outCubic(q) : outBack(q, 1.5),
            g = glide(lands ? go : 0);
          camera();
          const s = calm ? 1 : lerp(0.12, 1, e);
          if (go < 1)
            glow(g.x, g.y, 0, g.w * 1.7, 0.5 * q * (1 - go), [1, 0.6, 0.2]);
          logo({
            x: g.x,
            y: g.y,
            w: g.w * s,
            a: (calm ? e : 1) * (lands ? 1 : 1 - smooth(clamp(go * 1.6))),
            name: 1,
            cards: calm
              ? 1
              : Math.max(0, outBack(seg(t, LOGO + 0.2, LOGO + 0.68), 2)),
            spark: calm ? 1 : outBack(seg(t, LOGO + 0.42, LOGO + 0.8), 2.4),
            sparkTurn: calm
              ? 0
              : -2.6 * (1 - outCubic(seg(t, LOGO + 0.42, LOGO + 0.8))),
            shine: lerp(-0.2, 1.6, seg(t, LOGO + 0.55, LOGO + 1.05)),
            gold: 0.5 * (1 - q),
            float: Math.sin(idle * 3) * 0.008,
          });
          const f = bump(seg(t, LOGO + 0.55, LOGO + 1));
          if (!calm) {
            const y = g.y + 0.26 * g.w * LA;
            glow(0.015 * g.w, y, 0, g.w * 0.75, f);
            rays(0.015 * g.w, y, 0, g.w * 0.95, f * 0.6, t);
          }
        }
      },
    };
  }

  /* ---------- Déroulé ---------- */
  // Joue la scène et prévient : « start » (première image dessinée), « open »
  // (la porte bouge), « enter » (on entre dans l'appli), « end ». Reçoit `ready(rect)` quand l'appli est
  // prête dessous, et `resize`.
  function play(options, tell) {
    const scene = create(options);
    if (!scene) return null;
    const {
      requestAnimationFrame: raf = (f) =>
        setTimeout(() => f(performance.now()), 16),
    } = self;
    const next = (f) => raf.call(self, f);
    let clock = 0,
      idle = 0,
      seen = 0,
      last = 0,
      slow = 0,
      quality = 1,
      ready = false,
      opened = false,
      entered = false,
      stopped = false;
    const step = (now) => {
      if (stopped) return;
      const gap = last ? now - last : 0;
      last = now;
      // Un gros accroc (page occupée) ne fait pas sauter la scène.
      const dt = Math.min(gap, 50) / 1000;
      // Appareil qui ne suit pas : image moins fine, mouvement fluide.
      if (gap > 24 && ++slow > 8 && quality > 0.5) {
        slow = 0;
        quality *= 0.75;
        scene.resize(quality);
      }
      idle += dt;
      clock += dt / scene.pace;
      if (ready && clock > scene.sight) seen = Math.min(1, seen + dt / 0.5);
      if (seen < 1) clock = Math.min(clock, scene.hold);
      if (!opened && clock > scene.open) {
        opened = true;
        tell("open");
      }
      if (!entered && clock > scene.hold) {
        entered = true;
        tell("enter");
      }
      scene.frame(clock, seen, idle);
      if (clock >= scene.end) return tell("end");
      next(step);
    };
    scene.frame(0, 0, 0);
    tell("start");
    next(step);
    return {
      ready(rect) {
        scene.aim(rect);
        ready = true;
      },
      resize(width, height) {
        scene.resize(quality, width, height);
      },
      stop() {
        stopped = true;
      },
    };
  }
  return { play };
})();

// Dans un worker : la page envoie la toile et les images, puis « ready ».
if (typeof document === "undefined") {
  let player = null;
  self.onmessage = ({ data }) => {
    if (data.type === "play") {
      try {
        player = IntroCoffre.play(data, (type) => self.postMessage(type));
      } catch {
        player = null;
      }
      if (!player) self.postMessage("fail");
    } else if (data.type === "ready") player?.ready(data.rect);
    else if (data.type === "resize") player?.resize(data.width, data.height);
  };
}
