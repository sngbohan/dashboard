/*
 * Ladebildschirm „Punktmatrix“ für die Startseite.
 *
 * Beim Warten läuft eine Lichtwelle durch ein Punktraster und schreibt „BOCUS“ Punkt für Punkt an.
 * Ist die Seite da, lösen sich die Punkte und setzen sich zum Wochenscore zusammen, genau an dessen Platz.
 * Die Schrift entsteht auf dieselbe Weise wie die Punktziffern des Wochenscores; die Zielpunkte werden aus
 * der echten Seite gelesen.
 *
 * Zum Löschen: diese Datei entfernen und in app/page.tsx die zwei markierten Zeilen.
 * Läuft einmal pro Sitzung; mit /?ladescreen erneut ansehen. Bei „Bewegung reduzieren“ bleibt er aus.
 */
(() => {
  "use strict";

  const KEY = "bocus-ladescreen";
  if (location.pathname !== "/dashboard/" || window.self !== window.top || !localStorage.getItem("bocus-github")) return;
  const again = /[?&]ladescreen\b/.test(location.search);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  try {
    if (!again && sessionStorage.getItem(KEY)) return;
  } catch {}
  const probe = document.createElement("canvas").getContext("webgl2");
  if (!probe) return;
  probe.getExtension("WEBGL_lose_context")?.loseContext();
  try { sessionStorage.setItem(KEY, "1"); } catch {}

  const LIFT = 0.36;       // so spät nach dem Abflug kommt die Seite zum Vorschein: erst fliegen die Punkte auf ruhigem Grund (s)
  const MIN_WAIT = 1.08;   // so lange steht mindestens das Raster, damit „BOCUS“ fertig geschrieben ist (s)

  /* ═════════ Zeichenwerk: läuft im Hintergrund-Thread, damit beim Laden nichts ruckelt ═════════ */

  function makeEngine(canvas, post) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl) return null;

    const full = `#version 300 es
out vec2 vUv;
void main(){ vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); vUv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

    /* Das Raster: jeder Punkt liegt genau auf dem Gitter der Buchstaben */
    const gridFrag = `#version 300 es
precision highp float;
uniform vec2 uView, uOrigin, uMid, uReach;
uniform float uDpr, uPitch, uT, uFade, uDark;
uniform vec3 uWave;                  /* Startpunkt, Tempo, Abstand zweier Wellen (px, px/s, s) */
uniform vec3 uRest, uCrest;
out vec4 o;
/* vorn scharf, hinten weich auslaufend */
float crest(float x, float front){ float d = x - front; return d > 0. ? exp(-d * d / 900.) : exp(-d * d / 12000.); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uView.y * uDpr - gl_FragCoord.y) / uDpr;
  vec2 id = floor((p - uOrigin) / uPitch);
  vec2 c = uOrigin + (id + .5) * uPitch;
  vec2 q = (c - uMid) / uReach;
  float near = exp(-dot(q, q) * 1.2);
  float x = c.x + (c.y - uMid.y) * .22;
  float w = 0.;
  for (int i = 0; i < 2; i++) {
    float age = mod(uT, uWave.z) + float(i) * uWave.z;
    if (age <= uT + .001) w = max(w, crest(x, uWave.x + uWave.y * age));
  }
  w *= near * (.78 + .22 * fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453));
  float r = max(1.15, uPitch * .112) + uPitch * .135 * w;
  float a = (uDark > .5 ? .15 : .17) * (.12 + .88 * near);
  vec3 col = mix(uRest, uCrest, min(1., w * 1.3));
  a = mix(a, uDark > .5 ? .8 : .62, w);
  float cover = clamp((r - length(p - c)) * uDpr + .5, 0., 1.) * a * uFade * smoothstep(0., .22, uT);
  o = vec4(col * cover, cover);
}`;

    /* Die Punkte: runde Scheiben, in Flugrichtung leicht gestreckt (Bewegungsunschärfe) */
    const dotVert = `#version 300 es
layout(location=0) in vec4 aPos;     /* jetzt, eben noch */
layout(location=1) in vec2 aSize;    /* Radius, Deckkraft */
layout(location=2) in vec3 aColor;
layout(location=3) in vec3 aGlow;
uniform vec2 uView;
uniform float uGlowPass;
out vec2 vP, vA, vB;
out vec4 vColor;
out float vR;
void main(){
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec2 along = aPos.xy - aPos.zw;
  float len = length(along);
  vec2 u = len > .001 ? along / len : vec2(1., 0.);
  vec2 v = vec2(-u.y, u.x);
  float pad = aSize.x + 2.5;
  vec2 p = (corner.x < 0. ? aPos.zw - u * pad : aPos.xy + u * pad) + v * corner.y * pad;
  vP = p; vA = aPos.zw; vB = aPos.xy; vR = aSize.x;
  vColor = vec4(uGlowPass > .5 ? aGlow : aColor, aSize.y * (2. * aSize.x + 1.) / (2. * aSize.x + 1. + len * .3));
  gl_Position = vec4(p.x / uView.x * 2. - 1., 1. - p.y / uView.y * 2., 0., 1.);
}`;

    const dotFrag = `#version 300 es
precision highp float;
uniform float uPx;                   /* Bildpunkte je CSS-Pixel im Ziel */
in vec2 vP, vA, vB;
in vec4 vColor;
in float vR;
out vec4 o;
void main(){
  vec2 ab = vB - vA, ap = vP - vA;
  float h = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-4), 0., 1.);
  float a = clamp((vR - length(ap - ab * h)) * uPx + .5, 0., 1.) * vColor.a;
  o = vec4(vColor.rgb * a, a);
}`;

    const blurFrag = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uStep;
uniform float uSigma, uAmount;
in vec2 vUv;
out vec4 o;
void main(){
  vec4 s = texture(uTex, vUv);
  float total = 1.;
  if (uSigma > 0.) {
    int n = int(ceil(uSigma * 2.6));
    for (int i = 1; i <= n; i++) {
      float w = exp(-float(i * i) / (2. * uSigma * uSigma));
      s += w * (texture(uTex, vUv + uStep * float(i)) + texture(uTex, vUv - uStep * float(i)));
      total += 2. * w;
    }
  }
  o = s / total * uAmount;
}`;

    function program(vs, fs, names) {
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(p, sh);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      for (const n of names) u[n] = gl.getUniformLocation(p, n);
      return { p, u };
    }

    function target(w, h) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fb, w, h };
    }

    const STRIDE = 12;
    let grid, dot, blur, dotVao, emptyVao, buffer, half, halfB, quarter, quarterB;
    let S, data, raf = 0, t = 0, last = 0, frames = 0, worst = 0, stopped = false;
    let flight = null, go = 1e9, saidGo = false, saidLand = false, shift = [0, 0];

    const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
    const mix = (a, b, k) => a + (b - a) * k;
    const rnd = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

    /* Flugkurve: löst sich zögernd, schießt los, landet weich (cubic-bezier .54 0 .18 1) */
    function ease(s) {
      if (s <= 0) return 0;
      if (s >= 1) return 1;
      const bez = (u, a, b) => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
      let lo = 0, hi = 1, u = s;
      for (let i = 0; i < 18; i++) { if (bez(u, 0.54, 0.18) < s) lo = u; else hi = u; u = (lo + hi) / 2; }
      return bez(u, 0, 1);
    }
    const curve = (a, b, c, d, k) => { const m = 1 - k; return m * m * m * a + 3 * m * m * k * b + 3 * m * k * k * c + k * k * k * d; };

    /* Farbverlauf über den Farbkreis (OKLCH): unterwegs bleibt die Farbe leuchtend, statt ins Braune zu kippen */
    function ramp(from, to) {
      const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
      const srgb = (v) => clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
      const lch = ([r, g, b]) => {
        const R = lin(r), G = lin(g), B = lin(b);
        const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
        const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
        const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
        const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, C = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
        return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, C), Math.atan2(C, A)];
      };
      const a = lch(from), b = lch(to);
      let turn = b[2] - a[2];
      if (turn > Math.PI) turn -= 2 * Math.PI;
      if (turn < -Math.PI) turn += 2 * Math.PI;
      return Array.from({ length: 25 }, (_, i) => {
        const k = i / 24, L = mix(a[0], b[0], k), C = mix(a[1], b[1], k), h = a[2] + turn * k;
        const A = C * Math.cos(h), B = C * Math.sin(h);
        const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
        const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
        const s = Math.pow(L - 0.0894841775 * A - 1.291485548 * B, 3);
        return [
          srgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
          srgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
          srgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
        ];
      });
    }

    /* Wann die erste Welle einen Punkt erreicht */
    const reached = (x, y) => (x + (y - S.mid[1]) * 0.22 - S.wave[0]) / S.wave[1];
    function crestAt(x, y) {
      let w = 0;
      const X = x + (y - S.mid[1]) * 0.22;
      for (let i = 0; i < 2; i++) {
        const age = (t % S.wave[2]) + i * S.wave[2];
        if (age > t + 0.001) continue;
        const d = X - S.wave[0] - S.wave[1] * age;
        w = Math.max(w, Math.exp((-d * d) / (d > 0 ? 900 : 12000)));
      }
      return w;
    }

    /* Ein Punkt des Schriftzugs, solange er wartet: flackert an wie eine LED, atmet mit jeder Welle */
    function waiting(k, x, y) {
      const u = t - reached(x, y) - rnd(k, 1) * 0.09;
      if (u < 0) return null;
      let a, r = 1;
      if (rnd(k, 2) < 0.38) a = u < 0.035 ? 1 : u < 0.075 ? 0.12 : u < 0.11 ? 0.8 : u < 0.145 ? 0.3 : mix(0.75, 1, smooth(0.145, 0.3, u));
      else a = smooth(0, 0.11, u);
      r = 1 + 0.42 * Math.exp(-u * 17) - 0.45 * (1 - smooth(0, 0.07, u));
      const w = crestAt(x, y) * smooth(0.25, 0.5, u);
      return { a, r: r * (1 + 0.11 * w), w };
    }

    /* Zuordnung Schriftzug → Zahl in schmalen Streifen: links bleibt links, oben bleibt oben. So kreuzt sich nichts
       und der Schwarm behält unterwegs seine Form. Jeder Zielpunkt bekommt einen Führungspunkt; die übrigen
       fliegen dicht daneben mit und lösen sich unterwegs auf. */
    function plan(to) {
      const n = S.word.length / 2, m = to.length / 2;
      const byX = (p) => (a, b) => p[a * 2] - p[b * 2] || p[a * 2 + 1] - p[b * 2 + 1];
      const byY = (p) => (a, b) => p[a * 2 + 1] - p[b * 2 + 1] || p[a * 2] - p[b * 2];
      const from = [...Array(n).keys()].sort(byX(S.word));
      const goal = [...Array(m).keys()].sort(byX(to));
      const list = new Array(n);
      if (!m) {                                                   // keine Zahl zu sehen: von links nach rechts auflösen
        const wide = (S.mid[0] - S.origin[0]) * 2;
        for (let k = 0; k < n; k++) list[k] = { gone: (0.2 * (S.word[k * 2] - S.origin[0])) / wide + 0.07 * rnd(k, 4) };
        return { list, end: 0.56 };
      }
      const strips = Math.min(20, m);
      const part = (all, total, i) => all.slice(Math.floor((i * total) / strips), Math.floor(((i + 1) * total) / strips));
      let end = 0;
      for (let i = 0; i < strips; i++) {
        const src = part(from, n, i).sort(byY(S.word)), dst = part(goal, m, i).sort(byY(to));
        let previous = -1;
        src.forEach((k, r) => {
          const g = Math.floor((r * dst.length) / src.length), j = dst[g], lead = g !== previous;
          previous = g;
          const x = S.word[k * 2], y = S.word[k * 2 + 1];
          const tx = to[j * 2], ty = to[j * 2 + 1], dx = tx - x, dy = ty - y;
          const dist = Math.hypot(dx, dy) || 1;
          let nx = -dy / dist, ny = dx / dist;
          if (ny > 0) { nx = -nx; ny = -ny; }                       // alle Bögen wölben sich nach oben
          const amp = Math.min(130, dist * 0.17);
          const delay = 0.09 * (i / strips) + (lead ? 0 : 0.004);
          const dur = 0.76;
          list[k] = {
            lead, delay, dur, tx, ty,
            c1x: x + dx * 0.12 + nx * amp, c1y: y + dy * 0.12 + ny * amp,
            c2x: tx - dx * 0.16 + nx * amp * 0.55, c2y: ty - dy * 0.16 + ny * amp * 0.55,
          };
          if (lead) end = Math.max(end, delay + dur);
        });
      }
      return { list, end };
    }

    function step() {
      const n = S.word.length / 2;
      let count = 0;
      const put = (x, y, px, py, r, a, color, glow) => {
        if (a < 0.004 || r < 0.05) return;
        const o = count++ * STRIDE;
        data[o] = x; data[o + 1] = y; data[o + 2] = px; data[o + 3] = py;
        data[o + 4] = r; data[o + 5] = a;
        data[o + 6] = color[0]; data[o + 7] = color[1]; data[o + 8] = color[2];
        data[o + 9] = glow[0]; data[o + 10] = glow[1]; data[o + 11] = glow[2];
      };
      const home = S.cell * 0.4;
      for (let k = 0; k < n; k++) {
        const x = S.word[k * 2], y = S.word[k * 2 + 1];
        const f = flight?.list[k];
        const since = t - go;
        if (!f || since < (f.gone ?? f.delay)) {
          const d = waiting(k, x, y);
          if (!d) continue;
          const lift = f && f.delay !== undefined ? smooth(0, f.delay, since) : 0;
          const color = d.w > 0.02 ? S.color.map((c, i) => mix(c, S.spark[i], d.w * 0.55)) : S.color;
          put(x, y, x, y, home * d.r * (1 + 0.08 * lift), d.a, color, S.glow);
          continue;
        }
        if (f.gone !== undefined) {                                 // lösen sich, sinken Richtung Score und verlöschen
          const s = clamp((since - f.gone) / 0.3), drop = s * s * (30 + 26 * rnd(k, 11)), side = s * (rnd(k, 12) - 0.5) * 10;
          put(x + side, y + drop, x + side * 0.9, y + drop * 0.86, home * (1 - 0.55 * s), 1 - smooth(0, 1, s), S.color, S.glow);
          continue;
        }
        const s = clamp((since - f.delay) / f.dur), e = ease(s), before = ease(s - 0.006 / f.dur);
        const tx = f.tx + shift[0], ty = f.ty + shift[1];
        const at = (q) => [curve(x, f.c1x, f.c2x + shift[0], tx, q), curve(y, f.c1y, f.c2y + shift[1], ty, q)];
        const p = at(e), pp = at(before);
        const tint = Math.round(smooth(0.1, 0.7, s) * 24);
        const color = flight.ramp[tint], glow = flight.halo[tint];
        let r = mix(home * 1.08, flight.radius, smooth(0, 0.85, s)) * (1 + 0.16 * Math.sin(Math.PI * e));
        let a = 1;
        const len = Math.hypot(p[0] - pp[0], p[1] - pp[1]), most = r * 1.1;     // Bewegungsunschärfe nur angedeutet
        if (len > most) { pp[0] = p[0] + ((pp[0] - p[0]) * most) / len; pp[1] = p[1] + ((pp[1] - p[1]) * most) / len; }
        if (f.lead) {
          const q = since - f.delay - f.dur;                        // Einrasten: ein kurzer Puls
          if (q > 0) r = flight.radius * (1 + 0.17 * Math.sin(Math.min(1, q / 0.2) * Math.PI) * (1 - smooth(0, 0.2, q)));
        } else {
          a = 1 - smooth(0.16, 0.54, s);
          r *= 1 - 0.45 * smooth(0.04, 0.54, s);
        }
        put(p[0], p[1], pp[0], pp[1], r, a, color, glow);
      }
      return count;
    }

    function pass(to, w, h) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to);
      gl.viewport(0, 0, w, h);
    }
    function paint(tex, stepX, stepY, sigma, amount) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform2f(blur.u.uStep, stepX, stepY);
      gl.uniform1f(blur.u.uSigma, sigma);
      gl.uniform1f(blur.u.uAmount, amount);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function draw() {
      const count = step();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * STRIDE);
      const dots = (glow, px) => {
        gl.useProgram(dot.p);
        gl.uniform2f(dot.u.uView, S.view[0], S.view[1]);
        gl.uniform1f(dot.u.uGlowPass, glow);
        gl.uniform1f(dot.u.uPx, px);
        gl.bindVertexArray(dotVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      };

      /* 1) Schein: wie der doppelte drop-shadow der echten Punktziffern, eng (2 px) und weit (7 px) */
      pass(half.fb, half.w, half.h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      dots(1, half.w / S.view[0]);
      gl.useProgram(blur.p);
      gl.bindVertexArray(emptyVao);
      gl.disable(gl.BLEND);
      const s2 = (2 * half.w) / S.view[0], s7 = (7 * quarter.w) / S.view[0];
      pass(quarter.fb, quarter.w, quarter.h); paint(half.tex, 0, 0, 0, 1);
      pass(halfB.fb, half.w, half.h); paint(half.tex, 1 / half.w, 0, s2, 1);
      pass(half.fb, half.w, half.h); paint(halfB.tex, 0, 1 / half.h, s2, 1);
      pass(quarterB.fb, quarter.w, quarter.h); paint(quarter.tex, 1 / quarter.w, 0, s7, 1);
      pass(quarter.fb, quarter.w, quarter.h); paint(quarterB.tex, 0, 1 / quarter.h, s7, 1);
      gl.enable(gl.BLEND);

      /* 2) Raster, Schein, Punkte */
      pass(null, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const fade = 1 - smooth(go - 0.05, go + 0.4, t);
      if (fade > 0) {
        gl.useProgram(grid.p);
        const u = grid.u;
        gl.uniform2f(u.uView, S.view[0], S.view[1]);
        const pitch = S.cell * (S.cell < 4.5 ? 3 : 2);        // liegt auf dem Gitter der Buchstaben
        gl.uniform2f(u.uOrigin, S.origin[0] - (pitch - S.cell) / 2, S.origin[1] - (pitch - S.cell) / 2);
        gl.uniform2f(u.uMid, S.mid[0], S.mid[1]);
        gl.uniform2f(u.uReach, S.reach[0], S.reach[1]);
        gl.uniform1f(u.uDpr, S.dpr);
        gl.uniform1f(u.uPitch, pitch);
        gl.uniform1f(u.uT, t);
        gl.uniform1f(u.uFade, fade);
        gl.uniform1f(u.uDark, S.dark);
        gl.uniform3fv(u.uWave, S.wave);
        gl.uniform3fv(u.uRest, S.rest);
        gl.uniform3fv(u.uCrest, S.crest);
        gl.bindVertexArray(emptyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.useProgram(blur.p);
      gl.bindVertexArray(emptyVao);
      paint(quarter.tex, 0, 0, 0, S.dark ? 0.85 : 0.7);
      paint(half.tex, 0, 0, 0, S.dark ? 0.9 : 0.8);
      dots(0, canvas.width / S.view[0]);
    }

    function frame(now) {
      if (stopped) return;
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.max(0, (now - last) / 1000) : 0;
      last = now;
      t += Math.min(dt, 0.05);              // nie springen, auch wenn ein Bild einmal spät kommt
      if (dt > worst && frames > 3) worst = dt;
      if (++frames === 1) post({ type: "up" });
      draw();
      if (flight && !saidGo && t >= go) { saidGo = true; post({ type: "go" }); }
      if (flight && !saidLand && t >= go + flight.end + 0.07) {
        saidLand = true;
        post({ type: "land", frames, worst: Math.round(worst * 1000), count: S.word.length / 2 });
      }
    }

    return {
      init(m) {
        try {
          grid = program(full, gridFrag, ["uView", "uOrigin", "uMid", "uReach", "uDpr", "uPitch", "uT", "uFade", "uDark", "uWave", "uRest", "uCrest"]);
          dot = program(dotVert, dotFrag, ["uView", "uGlowPass", "uPx"]);
          blur = program(full, blurFrag, ["uTex", "uStep", "uSigma", "uAmount"]);
        } catch (err) {
          post({ type: "fail", why: String(err) });
          return;
        }
        S = m;
        canvas.width = Math.round(S.view[0] * S.dpr);
        canvas.height = Math.round(S.view[1] * S.dpr);
        data = new Float32Array((S.word.length / 2) * STRIDE);
        dotVao = gl.createVertexArray();
        gl.bindVertexArray(dotVao);
        buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
        for (const [loc, size, offset] of [[0, 4, 0], [1, 2, 4], [2, 3, 6], [3, 3, 9]]) {
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
          gl.vertexAttribDivisor(loc, 1);
        }
        emptyVao = gl.createVertexArray();
        const hw = Math.max(1, canvas.width >> 1), hh = Math.max(1, canvas.height >> 1);
        half = target(hw, hh);
        halfB = target(hw, hh);
        quarter = target(Math.max(1, hw >> 1), Math.max(1, hh >> 1));
        quarterB = target(quarter.w, quarter.h);
        gl.clearColor(0, 0, 0, 0);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        raf = requestAnimationFrame(frame);
      },
      exit(m) {
        flight = { ...plan(m.to), ramp: ramp(S.color, m.color), halo: ramp(S.glow, m.glow), radius: m.radius };
        go = t + 0.02;
      },
      move(m) { shift = m.by; },
      stop() {
        stopped = true;
        cancelAnimationFrame(raf);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      },
    };
  }

  /* ═════════ Punktschrift: dasselbe Verfahren wie beim Wochenscore ═════════ */

  /* Schriftform auf ein Raster übertragen: ein Punkt, wo ein Feld zu fast der Hälfte gefüllt ist */
  function glyph(char, cols) {
    const q = 10, rows = 20;
    const c = document.createElement("canvas");
    c.width = cols * q;
    c.height = rows * q;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.font = `700 ${q * 25.4}px -apple-system,system-ui,sans-serif`;
    const m = x.measureText(char), left = m.actualBoundingBoxLeft, right = m.actualBoundingBoxRight, up = m.actualBoundingBoxAscent;
    x.fillText(char, (c.width - (left + right)) / 2 + left, up + (c.height - up - m.actualBoundingBoxDescent) / 2);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const out = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      let a = 0;
      for (let v = 0; v < q; v++) for (let u = 0; u < q; u++) a += d[((j * q + v) * c.width + i * q + u) * 4 + 3];
      if (a / (255 * q * q) > 0.46) out.push([i, j]);
    }
    return out;
  }

  function wordmark(text, gap) {
    const dots = [];
    let at = 0, top = 99, bottom = 0;
    for (const char of text) {
      const g = glyph(char, 26);
      if (!g.length) return null;
      const min = Math.min(...g.map((p) => p[0])), max = Math.max(...g.map((p) => p[0]));
      for (const [i, j] of g) { dots.push([at + i - min, j]); top = Math.min(top, j); bottom = Math.max(bottom, j); }
      at += max - min + 1 + gap;
    }
    return { dots, cols: at - gap, top, rows: bottom - top + 1 };
  }

  /* ═════════ Aufbau der Ebene ═════════ */

  const root = document.documentElement;
  let mode = "light";
  try { mode = JSON.parse(localStorage.getItem("bocus-ansicht") || "{}").theme || "light"; } catch {}
  const hour = new Date().getHours();
  const dark = mode === "dark" || (mode === "auto" && (hour >= 20 || hour < 7));
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);

  const name = wordmark("BOCUS", 3);
  if (!name) return;
  /* Punktabstand wie beim Wochenscore (7 px), auf schmalen Bildschirmen so, dass das Wort passt;
     immer auf ganze Bildpunkte, damit jeder Punkt gleich scharf ist */
  const cell = W < 700
    ? Math.max(2, Math.floor(((W * 0.84) / name.cols) * dpr)) / dpr
    : Math.round(Math.min(7, Math.max(4.5, (W * 0.42) / name.cols)) * dpr) / dpr;
  const origin = [Math.round((W - name.cols * cell) / 2 * dpr) / dpr, Math.round((H * 0.47 - (name.rows * cell) / 2) * dpr) / dpr];
  const word = new Float32Array(name.dots.length * 2);
  name.dots.forEach(([i, j], k) => {
    word[k * 2] = origin[0] + (i + 0.5) * cell;
    word[k * 2 + 1] = origin[1] + (j - name.top + 0.5) * cell;
  });
  const wide = name.cols * cell;
  const mid = [origin[0] + wide / 2, origin[1] + (name.rows * cell) / 2];

  const rgb = (hex) => {
    let h = hex.trim().replace("#", "");
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  };
  const look = dark
    ? { color: "#8FB0FF", glow: "#7FA6FF", spark: "#E9E2FF", rest: "#BEAFFF", crest: "#9C7BFF" }
    : { color: "#2F62E8", glow: "#7FA6FF", spark: "#8A5CF6", rest: "#2A2C5E", crest: "#6A6CFF" };

  const style = document.createElement("style");
  style.id = "ls-style";
  style.textContent = `html[data-ls] #app{opacity:0}
html[data-ls-score] #app .sc>.pz{visibility:hidden}
html[data-ls]{scrollbar-color:transparent transparent}
#ladescreen{position:fixed;left:0;top:0;width:100vw;height:100vh;height:100lvh;z-index:2147483647;overflow:hidden}
#ladescreen i{position:absolute;inset:0;transition:opacity .56s cubic-bezier(.4,0,.2,1) ${LIFT}s;background:
  radial-gradient(46vmax 36vmax at 56% 42%,${dark ? "rgba(74,31,110,.55)" : "rgba(220,211,250,.75)"},transparent 72%),
  radial-gradient(40vmax 38vmax at 30% 70%,${dark ? "rgba(58,42,154,.34)" : "rgba(255,220,198,.55)"},transparent 72%),
  radial-gradient(40vmax 34vmax at 80% 24%,${dark ? "rgba(36,29,102,.55)" : "rgba(207,221,251,.75)"},transparent 74%),
  ${dark ? "#0C0817" : "#F0F1F6"}}
#ladescreen canvas{position:absolute;left:0;top:0;width:${W}px;height:${H}px}
#ladescreen.fliegt{pointer-events:none}
#ladescreen.weg{opacity:0;transition:opacity .24s cubic-bezier(.3,0,.4,1);pointer-events:none}`;
  const layer = document.createElement("div");
  layer.id = "ladescreen";
  layer.setAttribute("aria-hidden", "true");
  const fog = document.createElement("i");
  const canvas = document.createElement("canvas");
  layer.append(fog, canvas);
  root.setAttribute("data-ls", "");
  root.setAttribute("data-ls-score", "");
  root.append(style, layer);

  let engine = null, worker = null, ended = false, watching = 0, fallback = 0;
  let upAt = 0, sent = null, flying = false;
  const held = new Set();

  function send(type, data) {
    if (worker) worker.postMessage({ type, ...data });
    else engine?.[type](data);
  }

  function hear(m) {
    if (m.type === "up") upAt = performance.now();
    else if (m.type === "go") reveal();
    else if (m.type === "land") land(m);
    else if (m.type === "fail") { console.warn("Ladescreen übersprungen:", m.why); leave(); }
  }

  function start() {
    const init = {
      view: [W, H], dpr, dark: dark ? 1 : 0, cell, origin, mid, word,
      reach: [wide * 0.8, Math.max(name.rows * cell * 2.2, H * 0.23)],
      /* die erste Welle schreibt den Namen in gut 0,6 s, danach folgt alle 1,25 s die nächste */
      wave: [origin[0] - 70, (wide + 70) / 0.62, 1.25],
      color: rgb(look.color), glow: rgb(look.glow), spark: rgb(look.spark), rest: rgb(look.rest), crest: rgb(look.crest),
    };
    if (window.Worker && canvas.transferControlToOffscreen) {
      try {
        const source = `const make=${makeEngine.toString()};let engine;onmessage=(e)=>{const m=e.data;if(m.type==="init"){engine=make(m.canvas,(x)=>postMessage(x));if(!engine){postMessage({type:"fail"});return}engine.init(m)}else engine?.[m.type](m)};`;
        const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
        worker.onmessage = (e) => hear(e.data);
        worker.onerror = (e) => hear({ type: "fail", why: e.message });
        const off = canvas.transferControlToOffscreen();
        worker.postMessage({ type: "init", ...init, canvas: off }, [off]);
        return;
      } catch {
        worker?.terminate();
        worker = null;
      }
    }
    engine = makeEngine(canvas, (m) => queueMicrotask(() => hear(m)));
    if (!engine) return leave();
    engine.init(init);
  }

  /* ═════════ Die Seite dahinter ═════════ */

  /* Ihre Auftritte warten, bis die Punkte losfliegen, und spielen dann wie gewohnt. Was nicht warten kann
     (rollende Ziffern, Buchstaben der Überschrift), steht sofort fertig da. */
  function hold() {
    for (const a of document.getAnimations()) {
      const target = a.effect?.target;
      if (!target?.closest?.("#app") || a instanceof CSSTransition) continue;
      if (a.effect.getComputedTiming().iterations === Infinity) continue;
      if (target.closest(".pd,.od,.odw,.wrt")) { try { a.finish(); } catch {} continue; }
      if (flying || held.has(a) || a.playState === "finished") continue;
      a.pause();
      a.currentTime = 0;
      held.add(a);
    }
  }

  function release() {
    for (const a of held) { try { a.play(); } catch {} }
    held.clear();
  }

  /* Wo die Punkte der echten Zahl liegen, wenn die Seite fertig aufgebaut ist (nurLage: bloß die Ecke der ersten Ziffer) */
  function score(nurLage) {
    const pz = document.querySelector("#app .sc>.pz");
    if (!pz) return null;
    /* Kästen, die noch auftreten, für einen Augenblick an ihren Endplatz stellen */
    const moved = [];
    for (const a of document.getAnimations()) {
      const target = a.effect?.target;
      if (!target || target === pz || !target.contains(pz)) continue;
      const end = a.effect.getComputedTiming().endTime;
      if (!Number.isFinite(end)) continue;
      moved.push([a, a.currentTime]);
      a.currentTime = end;
    }
    const to = [];
    let radius = 0, first = null;
    for (const digit of pz.querySelectorAll(".pd")) {
      const box = digit.getBoundingClientRect();
      const svg = digit.firstElementChild?.lastElementChild;      // beim Rollen steht die richtige Ziffer unten
      if (!svg || !box.width) continue;
      first ||= box;
      radius = (0.4 * box.width) / 16;
      if (nurLage) break;
      for (const c of svg.querySelectorAll("circle")) to.push(box.left + (+c.getAttribute("cx") / 16) * box.width, box.top + (+c.getAttribute("cy") / 20) * box.height);
    }
    for (const [a, was] of moved) a.currentTime = was;
    if (!first || first.bottom > H || first.top < 0) return null;   // nicht zu sehen (kleiner Bildschirm, andere Ansicht)
    const css = getComputedStyle(pz);
    return { to: new Float32Array(to), radius, at: [first.left, first.top], color: rgb(css.getPropertyValue("--b")), glow: rgb(css.getPropertyValue("--g")) };
  }

  /* warten, bis die Seite steht: Inhalt da, Schriften geladen, kurz keine Änderung mehr */
  let size = -1, since = 0, shown = 0;
  function watch(now) {
    if (ended) return;
    watching = requestAnimationFrame(watch);
    hold();
    if (sent) {                                                  // verschiebt sich die Seite noch, fliegen die Punkte mit
      const s = sent.at && score(true);
      if (s) send("move", { by: [s.at[0] - sent.at[0], s.at[1] - sent.at[1]] });
      return;
    }
    const main = document.querySelector("#app #main"), rail = document.querySelector("#app #rail");
    if (!upAt || !main?.children.length || !rail?.children.length || main.offsetHeight < 80) return;
    shown ||= now;
    const length = main.innerHTML.length;
    const late = now - shown > 1500;                             // ändert sich ständig etwas oder fehlt eine Schrift: trotzdem weiter
    if (length !== size) { size = length; since = now; if (!late) return; }
    if (!late && (now - since < 80 || document.fonts.status !== "loaded")) return;
    if (now - upAt < MIN_WAIT * 1000) return;
    const s = score();
    if (!s && now - shown < 600) return;
    sent = s || { to: new Float32Array(0), color: rgb(look.color), glow: rgb(look.glow), radius: cell * 0.4 };
    send("exit", sent);
  }

  /* ═════════ Ende ═════════ */

  /* die Punkte fliegen los; kurz darauf kommt die Seite darunter zum Vorschein und empfängt sie */
  function reveal() {
    if (ended) return;
    flying = true;
    layer.classList.add("fliegt");
    root.removeAttribute("data-ls");
    const lift = sent?.to.length ? LIFT : 0;                     // ohne sichtbare Zahl kommt die Seite sofort
    fog.style.transitionDelay = `${lift}s`;
    fog.style.opacity = "0";
    setTimeout(release, lift * 1000);
  }

  function remove() {
    layer.remove();
    style.remove();
    send("stop", {});
    if (worker) setTimeout(() => worker.terminate(), 60);
  }

  function finish() {
    ended = true;
    cancelAnimationFrame(watching);
    clearTimeout(fallback);
    for (const [type, fn] of guards) removeEventListener(type, fn, true);
    root.removeAttribute("data-ls");
    root.removeAttribute("data-ls-score");        // die echte Zahl steht deckungsgleich unter den gelandeten Punkten
    release();
    layer.classList.add("weg");
    setTimeout(remove, 280);
  }

  function land(stats) {
    if (ended) return;
    root.dataset.lsStats = `${stats.count}/${stats.frames}/${stats.worst}`;
    finish();
  }

  /* wer scrollt, tippt oder klickt, will sofort zur Seite: alles steht dann gleich fertig da */
  function leave() {
    if (ended) return;
    for (const a of held) { try { a.finish(); } catch {} }
    held.clear();
    finish();
  }

  const guards = [
    ["resize", () => { if (innerWidth !== W || Math.abs(innerHeight - H) > 120) leave(); }],
    ["wheel", () => leave()],
    ["touchmove", () => leave()],
    ["pointerdown", () => leave()],
    ["keydown", () => leave()],
  ];
  for (const [type, fn] of guards) addEventListener(type, fn, true);

  start();
  if (!ended) {
    watching = requestAnimationFrame(watch);
    fallback = setTimeout(leave, 9000);
  }
})();
