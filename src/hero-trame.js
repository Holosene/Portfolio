/**
 * Essai (Johann, 03/12/2026) : la vidéo de fond de l'accueil en trame de points, comme les vignettes des projets.
 * Touche T : vidéo d'origine → trame grise → trame en couleur → vidéo d'origine.
 * La trame est dessinée dans un canvas posé juste après la vidéo, avec la même classe (.hero__bg) : même place, même
 * vignette, même fondu d'arrivée et d'effacement au défilement (filter et visibility recopiés de la vidéo à chaque image).
 * Plus léger : la trame ne compte qu'environ 300 points de large, elle lit donc une petite copie du montage
 * (media/accueil-trame.mp4, 480 × 300, ≈ 1 Mo) au lieu du flux en 1200p. Pendant la trame, la grande vidéo est
 * arrêtée (main.js la compte comme cachée) et ne se télécharge plus ; on reprend au même instant en sortant.
 */
const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }'
// même dessin que halftoneS (gl-shaders.js) pour une image : un point par cellule, sa taille suit la lumière
const FRAG = `precision mediump float;
uniform sampler2D uTex;
uniform vec2 uRes;    // taille du canvas (px CSS)
uniform vec2 uImg;    // taille de la vidéo
uniform float uCell;  // pas de la trame (px CSS)
uniform float uDpr;
uniform float uColor; // 0 : points gris (vignettes au repos), 1 : couleur de l'image
vec2 cover(vec2 p) {
  float s = max(uRes.x / uImg.x, uRes.y / uImg.y);
  vec2 size = uImg * s;
  return clamp((p - (uRes - size) * 0.5) / size, 0.001, 0.999);
}
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;   // px CSS, y vers le bas
  vec2 c = (floor(p / uCell) + 0.5) * uCell;
  vec3 col = texture2D(uTex, cover(c)).rgb;
  // niveaux fixes : les plans de nuit sont sombres, on les étire (le plus clair de la vidéo touche le blanc)
  float l = clamp((lum(col) - 0.02) / 0.6, 0.0, 1.0);
  float r = uCell * 0.49 * sqrt(clamp(l * 1.2, 0.0, 1.0));
  float aa = 0.9 / uDpr;
  float a = (1.0 - smoothstep(r - aa, r + aa, length(p - c))) * clamp(r / aa, 0.0, 1.0);
  vec3 dc = mix(vec3(mix(0.2, 0.95, clamp(l * 1.1, 0.0, 1.0))), min(col * 1.25, 1.0), uColor);
  gl_FragColor = vec4(dc * a, a);
}`

/**
 * @param {HTMLVideoElement|null} video  la vidéo de l'accueil (.hero__bg)
 * @param {{ reduced: boolean, covered: () => boolean, sync: () => void }} o
 *   covered : fiche ouverte (rien ne joue) ; sync : redemande à main.js de lancer ou d'arrêter la grande vidéo
 * @returns {() => boolean}  vrai pendant la trame (la grande vidéo doit alors rester arrêtée)
 */
export function heroTrame(video, { reduced, covered, sync }) {
  if (!video || !video.play) return () => false
  const root = document.documentElement
  let mode = 0, canvas = null, small = null, gl = null, U = null, raf = 0, w = 0, h = 0, dpr = 1, lastT = -1

  const init = () => {
    canvas = document.createElement('canvas')
    canvas.className = 'hero__bg hero__trame'
    canvas.setAttribute('aria-hidden', 'true')
    video.after(canvas)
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
    U = Object.fromEntries(['uRes', 'uImg', 'uCell', 'uDpr', 'uColor'].map((n) => [n, gl.getUniformLocation(pr, n)]))
    // petite copie du montage, à côté de l'image d'attente (même dossier media/, quelle que soit la langue)
    small = document.createElement('video')
    Object.assign(small, { muted: true, loop: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous' })
    small.src = new URL('accueil-trame.mp4', new URL(video.getAttribute('poster'), location.href)).href
    return true
  }

  const draw = () => {
    const r = canvas.getBoundingClientRect()
    const d = Math.min(devicePixelRatio || 1, 1.5), cw = Math.round(r.width * d), ch = Math.round(r.height * d)
    if (cw !== w || ch !== h || d !== dpr) { w = canvas.width = cw; h = canvas.height = ch; dpr = d; lastT = -1 }
    if (!w || !h || small.readyState < 2 || !small.videoWidth) return
    if (small.currentTime === lastT) return   // image inchangée (vidéo en pause ou même image)
    lastT = small.currentTime
    gl.viewport(0, 0, w, h)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, small)
    // même pas que les vignettes (gl.js) : un cran plus fin sur ordinateur, proportionnel à la largeur d'écran
    const W = innerWidth
    gl.uniform2f(U.uRes, r.width, r.height); gl.uniform2f(U.uImg, small.videoWidth, small.videoHeight)
    gl.uniform1f(U.uCell, 7 * (W >= 769 ? 1 / 1.15 : 1) * Math.min(1, Math.max(0.45, W / 1100)))
    gl.uniform1f(U.uDpr, dpr); gl.uniform1f(U.uColor, mode === 2 ? 1 : 0)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  const loop = () => {
    raf = 0
    if (!mode) return
    // même effacement que la vidéo au défilement (main.js écrit filter et visibility sur la vidéo)
    if (canvas.style.filter !== video.style.filter) canvas.style.filter = video.style.filter
    if (canvas.style.visibility !== video.style.visibility) canvas.style.visibility = video.style.visibility
    // la petite vidéo joue quand la grande jouerait : visible, sans fiche ouverte, après l'intro, sans « réduire les animations »
    const on = !reduced && video.style.visibility !== 'hidden' && !covered() && root.classList.contains('intro-done')
    if (on && small.paused) small.play().catch(() => {})
    else if (!on && !small.paused) small.pause()
    if (video.style.visibility !== 'hidden') draw()
    raf = requestAnimationFrame(loop)
  }

  addEventListener('keydown', (e) => {
    if (e.key !== 't' && e.key !== 'T') return
    if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return
    if (!canvas && !init()) { canvas?.remove(); canvas = null; return }
    const was = mode
    mode = (mode + 1) % 3
    root.classList.toggle('hero-trame', mode > 0)
    lastT = -1
    // on garde l'instant du montage d'une vidéo à l'autre
    if (!was && mode) {
      const t = video.currentTime, seek = () => { try { small.currentTime = t % (small.duration || Infinity) } catch {} }
      if (small.readyState >= 1) seek(); else small.addEventListener('loadedmetadata', seek, { once: true })
    }
    if (was && !mode) { small.pause(); try { video.currentTime = small.currentTime } catch {} }
    sync()   // la grande vidéo s'arrête (trame) ou reprend (retour à la vidéo)
    if (mode && !raf) raf = requestAnimationFrame(loop)
  })
  return () => mode > 0
}
