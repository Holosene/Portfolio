/**
 * Changement de langue sans rechargement : la page de l'autre langue (FR ⇄ EN, mêmes gabarits) est récupérée en
 * arrière-plan, et ses textes remplacent ceux de la page en place. Position, état, WebGL et animations sont conservés ;
 * l'adresse change (historique). Si la structure ne correspond pas exactement, chargement normal (jamais de page cassée).
 *
 * Correspondance : les éléments des deux pages sont parcourus en parallèle, dans l'ordre. Les éléments ajoutés par le
 * script (copies des cartes, bandes de flou, calques) sont ignorés ; les blocs découpés en mots (présentation, textes
 * des sections), dont le nombre de mots change d'une langue à l'autre, sont remplacés en entier.
 */
const SKIP = '.hl, .card--copy, .side, .fx, .gl-card, canvas, script, style, .loader, .copy-toast, iframe, [hidden]:not([id])'
const WHOLE = '[data-seq], [data-hwords], [data-sw]'
const ATTRS = ['aria-label', 'alt', 'title', 'href', 'hreflang', 'lang', 'data-copy', 'data-done', 'data-light', 'data-dark', 'content']

// classes d'un élément (aussi pour les SVG)
const classes = (e) => (e.getAttribute('class') || '').split(/\s+/).filter(Boolean)
// éléments « serveur » d'un sous-arbre, dans l'ordre, sans ceux ajoutés par le script ni l'intérieur des blocs entiers
function serverEls(root) {
  const out = []
  const walk = (el) => {
    for (const c of el.children) {
      if (c.matches(SKIP)) continue
      out.push(c)
      if (!c.matches(WHOLE)) walk(c)
    }
  }
  walk(root)
  return out
}
// textes directs (nœuds texte enfants) et attributs traduisibles d'un élément vers son équivalent
function copyOwn(from, to) {
  const ft = [...from.childNodes].filter((n) => n.nodeType === 3), tt = [...to.childNodes].filter((n) => n.nodeType === 3)
  if (ft.length !== tt.length) return false
  ft.forEach((n, i) => { if (tt[i].nodeValue !== n.nodeValue) tt[i].nodeValue = n.nodeValue })
  for (const a of ATTRS) { const v = from.getAttribute(a); if (v !== null && to.getAttribute(a) !== v) to.setAttribute(a, v) }
  return true
}

const URL_ATTRS = ['poster', 'data-dark', 'data-light', 'data-dark-poster', 'data-light-poster', 'data-book', 'data-src']
const abs = (v) => { try { return /^(data:|blob:|#)/.test(v) ? v : new URL(v, location.href).href } catch { return v } }
function absolutize() {
  const set = (el, at, v) => { if (v && v !== el.getAttribute(at)) el.setAttribute(at, v) }
  for (const at of URL_ATTRS) for (const el of document.querySelectorAll(`[${at}]`)) set(el, at, abs(el.getAttribute(at)))
  // src : seulement ce qui n'est pas encore chargé (réécrire le src d'une vidéo la relancerait)
  for (const el of document.querySelectorAll('[src]')) {
    if ((el.tagName === 'IMG' && el.complete && el.naturalWidth) || (el.tagName === 'VIDEO' && el.readyState > 0) || el.tagName === 'SCRIPT') continue
    set(el, 'src', abs(el.getAttribute('src')))
  }
  for (const el of document.querySelectorAll('[srcset]')) set(el, 'srcset', el.getAttribute('srcset').split(',').map((c) => { const [u, ...d] = c.trim().split(/\s+/); return [abs(u), ...d].join(' ') }).join(', '))
  for (const el of document.head.querySelectorAll('link[href]')) set(el, 'href', abs(el.getAttribute('href')))
}

// page de l'autre langue récupérée d'avance (survol du bouton FR/EN, ou moment calme après l'arrivée) : au clic, le
// changement est immédiat au lieu d'attendre le réseau. Une seule requête par adresse ; un échec sera retenté au clic
const pages = new Map()
export function prefetchLanguage(url) {
  if (!pages.has(url)) {
    const p = fetch(url, { credentials: 'same-origin' }).then((res) => { if (!res.ok) throw new Error('page introuvable'); return res.text() })
    p.catch(() => pages.delete(url))
    pages.set(url, p)
  }
  return pages.get(url)
}

export async function swapLanguage(url, { onWhole, onDone }) {
  const html = await prefetchLanguage(url)
  pages.delete(url)   // l'autre langue sera redemandée (ou reprise du cache du navigateur) au prochain aller-retour
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const a = serverEls(doc.body), all = serverEls(document.body)
  // la page en place peut contenir des éléments en plus (ajoutés par une extension du navigateur, un traducteur, un
  // gestionnaire de mots de passe…) : on aligne dans l'ordre, en sautant ce qui n'existe pas dans la page de l'autre
  // langue ; seul un élément du site introuvable fait abandonner (chargement normal)
  // même balise, et toutes les classes de la page de l'autre langue présentes (le script en ajoute : hl-on, on, tr-on…)
  const same = (x, y) => x.tagName === y.tagName && classes(x).every((c) => y.classList.contains(c))
  const b = []
  for (let i = 0, j = 0; i < a.length; i++) {
    while (j < all.length && !same(a[i], all[j])) j++
    if (j >= all.length) throw new Error('structure différente')
    b.push(all[j++])
  }
  // tout vérifier avant de toucher à la page
  for (let i = 0; i < a.length; i++) {
    const ft = [...a[i].childNodes].filter((n) => n.nodeType === 3).length, tt = [...b[i].childNodes].filter((n) => n.nodeType === 3).length
    if (!a[i].matches(WHOLE) && ft !== tt) throw new Error('textes différents')
  }
  // adresses relatives des médias (src, poster, data-dark…) et des icônes : écrites en absolu avant que l'adresse de la page
  // change (FR /portfolio/ ⇄ EN /portfolio/en/), sinon les images pas encore chargées (fiches, livre, version sombre)
  // seraient demandées sous /en/media/… (404). Les liens <a>, eux, prennent ceux de l'autre page (copyOwn).
  absolutize()
  for (let i = 0; i < a.length; i++) {
    if (a[i].matches(WHOLE)) { b[i].innerHTML = a[i].innerHTML; for (const at of ATTRS) { const v = a[i].getAttribute(at); if (v !== null) b[i].setAttribute(at, v) } onWhole?.(b[i]) }
    else copyOwn(a[i], b[i])
  }
  // copies des cartes (pistes en boucle) : mêmes textes que leur carte d'origine
  for (const strip of document.querySelectorAll('.work__strip')) {
    const originals = [...strip.querySelectorAll('.card:not(.card--copy)')]
    const copies = [...strip.querySelectorAll('.card--copy')]
    copies.forEach((c, i) => {
      const o = originals[i % originals.length]
      const ea = [o, ...o.querySelectorAll('*')], eb = [c, ...c.querySelectorAll('*')].filter((e) => e === c || (!e.matches(SKIP) && !e.closest('.gl-card')))
      if (ea.length === eb.length) ea.forEach((e, k) => copyOwn(e, eb[k]))
    })
  }
  // FR/EN : sa couleur, son flou et sa lueur changent d'un coup avec la langue, sans fondu en retard sur le texte
  // (styles.css, .lang-swap) ; le fondu du survol revient deux images plus tard
  const top = document.documentElement
  top.classList.add('lang-swap')
  top.lang = doc.documentElement.lang
  requestAnimationFrame(() => requestAnimationFrame(() => top.classList.remove('lang-swap')))
  document.title = doc.title
  for (const m of doc.querySelectorAll('meta[name="description"], meta[property^="og:"]')) {
    const sel = m.name ? `meta[name="${m.name}"]` : `meta[property="${m.getAttribute('property')}"]`
    document.querySelector(sel)?.setAttribute('content', m.getAttribute('content'))
  }
  onDone?.()
}
