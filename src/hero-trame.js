/**
 * Fond de l'accueil (.hero__bg, un canvas) : le montage des projets en trame de points grise, comme les vignettes.
 * Choix de Johann (03/12/2026) : seulement la trame noir et blanc, plus de vidéo en clair ni de variante couleur, et
 * rien d'affiché tant que la vidéo n'est pas chargée et en lecture (pas d'image fixe, pas de vidéo arrêtée à l'écran).
 * La source est une petite vidéo grise déjà réglée plan par plan (media/accueil-trame.mp4, 480 × 300, ≈ 2,4 Mo) :
 * la trame ne compte qu'environ 300 points de large, une plus grande image n'apporterait rien.
 * Le canvas porte la vignette, le fondu d'arrivée (styles.css) et l'effacement au défilement (main.js : filter, visibility).
 */
const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }'
// même dessin que halftoneS (gl-shaders.js) pour une image : un point par cellule, sa taille suit la lumière
const FRAG = `precision mediump float;
uniform sampler2D uTex;
uniform vec2 uRes;    // taille du canvas (px CSS)
uniform vec2 uImg;    // taille de la vidéo
uniform float uCell;  // pas de la trame (px CSS)
uniform float uDpr;
uniform float uLight; // 1 en mode clair
uniform vec4 uLogo;   // gros logo : centre, hauteur (px CSS), force de l'effacement derrière lui
vec2 cover(vec2 p) {
  float s = max(uRes.x / uImg.x, uRes.y / uImg.y);
  vec2 size = uImg * s;
  return clamp((p - (uRes - size) * 0.5) / size, 0.001, 0.999);
}
float seg(vec2 p, vec2 a, vec2 b) { vec2 v = b - a; return length(p - a - v * clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0)); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;   // px CSS, y vers le bas
  vec2 c = (floor(p / uCell) + 0.5) * uCell;
  float l = texture2D(uTex, cover(c)).g;   // vidéo déjà en niveaux de gris, réglée plan par plan
  // le logo se détache toujours (blanc sur noir, noir sur papier) : la trame s'allège derrière lui seulement, en fondu doux
  vec2 m = (c - uLogo.xy) / uLogo.z;   // 1 = hauteur du logo ; distance au tracé du S et au « o » (repères relevés sur le logo)
  float dl = min(min(seg(m, vec2(0.08, -0.45), vec2(-0.31, -0.19)), seg(m, vec2(-0.31, -0.19), vec2(-0.08, 0.13))),
                 min(seg(m, vec2(-0.08, 0.13), vec2(-0.16, 0.41)), seg(m, vec2(-0.16, 0.41), vec2(0.08, 0.45))));
  dl = min(dl, length(m - vec2(0.22, 0.08)) - 0.1);
  float k = uLogo.w * (1.0 - smoothstep(0.03, 0.42, dl));
  // mode clair : la lumière de la vidéo devient de l'encre sombre sur le papier (des points blancs y seraient invisibles)
  if (uLight > 0.5) l = pow(l, 0.95);
  l *= 1.0 - k;
  // blanc complet : dans les plus hautes lumières les points grossissent jusqu'à se rejoindre
  float r = uCell * (0.49 * sqrt(clamp(l * 1.2, 0.0, 1.0)) + 0.25 * clamp((l - 0.83) / 0.17, 0.0, 1.0));
  float aa = 0.9 / uDpr;
  float a = (1.0 - smoothstep(r - aa, r + aa, length(p - c))) * clamp(r / aa, 0.0, 1.0);
  if (uLight > 0.5) { gl_FragColor = vec4(vec3(0.08) * a, a); return; }
  gl_FragColor = vec4(vec3(mix(0.12, 1.0, clamp(l * 1.1, 0.0, 1.0))) * a, a);
}`

/**
 * @param {HTMLCanvasElement|null} canvas  .hero__bg, avec data-src (la petite vidéo)
 * @param {{ reduced: boolean, covered: () => boolean }} o  covered : fiche ouverte (rien ne joue)
 * @returns {(on: boolean) => void}  lecture voulue ou non (main.js : visible, sans fiche, après l'intro)
 */
export function heroTrame(canvas, { reduced, covered }) {
  // « réduire les animations » : pas de fond du tout (pas d'image fixe à la place, choix de Johann)
  if (!canvas?.getContext || !canvas.dataset.src || reduced) return () => {}
  const root = document.documentElement
  let gl = null, U = null, video = null, failed = false, want = false, raf = 0, w = 0, h = 0, dpr = 1, lastT = -1
  let veille = 0, vu = -1, fige = 0   // surveillance de la lecture

  const hide = () => { if (canvas.classList.contains('is-on')) canvas.classList.add('is-back'); canvas.classList.remove('is-on') }   // is-back : le retour se fait en fondu court (styles.css)

  const initGl = () => {
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false })
    if (!gl) return false
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o }
    const pr = gl.createProgram()
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(pr)
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return false
    gl.useProgram(pr)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    U = Object.fromEntries(['uRes', 'uImg', 'uCell', 'uDpr', 'uLogo', 'uLight'].map((n) => [n, gl.getUniformLocation(pr, n)]))
    return true
  }

  const init = () => {
    if (!initGl()) return false
    // carte graphique reprise par le navigateur : la trame se cache, puis se reconstruit
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); hide() })
    canvas.addEventListener('webglcontextrestored', () => { lastT = -1; if (!initGl()) failed = true })
    video = document.createElement('video')
    Object.assign(video, { muted: true, loop: true, playsInline: true, preload: 'auto' })
    video.setAttribute('aria-hidden', 'true')
    video.src = new URL(canvas.dataset.src, location.href).href
    // la trame ne s'affiche que pendant la lecture : cachée (fondu) si la vidéo attend des données ou s'arrête
    video.addEventListener('waiting', hide); video.addEventListener('pause', hide); video.addEventListener('error', () => { failed = true; hide() })
    return true
  }

  const draw = () => {
    const r = canvas.getBoundingClientRect()
    const d = Math.min(devicePixelRatio || 1, 1.5), cw = Math.round(r.width * d), ch = Math.round(r.height * d)
    if (cw !== w || ch !== h || d !== dpr) { w = canvas.width = cw; h = canvas.height = ch; dpr = d; lastT = -1 }
    if (!w || !h || video.readyState < 2 || !video.videoWidth || video.paused || video.currentTime === lastT || gl.isContextLost()) return
    lastT = video.currentTime
    gl.viewport(0, 0, w, h)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video)
    // même pas que les vignettes (gl.js) : un cran plus fin sur ordinateur, proportionnel à la largeur d'écran
    const W = innerWidth
    gl.uniform2f(U.uRes, r.width, r.height); gl.uniform2f(U.uImg, video.videoWidth, video.videoHeight)
    gl.uniform1f(U.uCell, 7 * (W >= 769 ? 1 / 1.15 : 1) * Math.min(1, Math.max(0.45, W / 1100)))
    gl.uniform1f(U.uDpr, dpr)
    // même taille et même place que le gros logo à l'arrivée (gl.js : bigOf, markXf)
    const light = root.dataset.theme === 'light'
    const vw = r.width, vh = r.height, big = Math.min(420, vh * (vw < 760 ? 0.34 : 0.46), vw * (vw < 760 ? 0.38 : 0.6) * 1000 / 816)
    gl.uniform4f(U.uLogo, vw / 2, vh / 2 - 0.077 * big, big, light ? 0.85 : 0.64)
    gl.uniform1f(U.uLight, light ? 1 : 0)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    // une image neuve est dessinée pendant la lecture : la trame peut apparaître (fondu, styles.css)
    canvas.classList.add('is-on')
  }

  const loop = () => {
    raf = 0
    if (!want || failed) return
    if (canvas.style.visibility !== 'hidden') draw()
    raf = requestAnimationFrame(loop)
  }

  const play = () => video.play().then(() => { if (!want) video.pause() }, () => {})

  // lecture voulue mais arrêtée par le navigateur, ou figée sur une image (Safari) : cachée puis relancée
  const surveille = () => {
    if (failed || document.hidden) return
    if (video.paused) { fige = 0; play(); return }
    if (video.currentTime !== vu || video.readyState < 3) { vu = video.currentTime; fige = 0; return }
    if (++fige < 2) return
    hide()
    if (fige % 4 === 0) video.load(); else video.pause()
    play()
  }

  // chargement dès l'arrivée, pendant l'animation du logo : sinon Safari ne demandait la vidéo qu'à la fin de l'intro.
  // Lecture muette lancée puis arrêtée à la première image : la vidéo est déjà décodée quand elle doit apparaître
  if (!covered()) {
    if (init()) video.play().then(() => { if (!want) { video.pause(); video.currentTime = 0 } }, () => {})
    else failed = true
  }

  return (on) => {
    want = on = on && !covered() && root.classList.contains('intro-done')
    if (on && !gl && !failed && !init()) failed = true
    if (failed || !video) return
    if (on) {
      if (video.paused) play()
      if (!raf) raf = requestAnimationFrame(loop)
      if (!veille) { vu = -1; fige = 0; veille = setInterval(surveille, 500) }
    } else {
      clearInterval(veille); veille = 0
      if (!video.paused) video.pause()
    }
  }
}
