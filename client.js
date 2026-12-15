const main = document.querySelector('main')
const drawer = document.querySelector('#drawer')
const opener = document.querySelector('#open')
const closer = document.querySelector('#close')
const mobile = matchMedia('(max-width: 760px)')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

function menu(open) {
  document.body.classList.toggle('menu-open', open)
  opener.setAttribute('aria-expanded', open)
  main.inert = open
  drawer.inert = !open
  if (open) drawer.scrollTop = 0
  ;(open ? closer : opener).focus({preventScroll: true})
}

if (drawer) {
  opener.onclick = () => menu(true)
  closer.onclick = () => menu(false)
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !drawer.inert) menu(false)
  })
  document.addEventListener('click', event => {
    if (!drawer.inert && !drawer.contains(event.target) && !opener.contains(event.target)) menu(false)
  })
}

function observeVideo(container, control) {
  let visible = false
  function update() {
    if (!visible || document.hidden) control(false)
    else if (!reduced.matches) control(true)
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (!visible || entry.intersectionRatio >= 0.25) update()
  }, {threshold: [0, 0.25]}).observe(container)
  document.addEventListener('visibilitychange', update)
  reduced.addEventListener('change', () => control(visible && !document.hidden && !reduced.matches))
  return () => visible && !document.hidden
}

for (const video of document.querySelectorAll('video.video')) {
  let pausedByUser = false
  let autoPaused = false
  video.addEventListener('play', () => { pausedByUser = false })
  video.addEventListener('pause', () => { pausedByUser = !autoPaused })
  observeVideo(video, play => {
    if (!play) {
      autoPaused = true
      video.pause()
    } else if (!pausedByUser) {
      autoPaused = false
      video.play().catch(() => { /* Native controls remain available if autoplay is blocked. */ })
    }
  })
}

for (const link of document.querySelectorAll('[data-player]')) {
  const container = link.parentElement
  const url = new URL(link.dataset.player)
  const vimeo = url.hostname === 'player.vimeo.com'
  let player
  const isVisible = observeVideo(container, control)

  function loadPlayer(automatic) {
    url.searchParams.set('playsinline', '1')
    url.searchParams.set('loop', '1')
    if (automatic) url.searchParams.set(vimeo ? 'muted' : 'mute', '1')
    if (!vimeo) {
      url.searchParams.set('playlist', url.pathname.split('/').pop())
      url.searchParams.set('enablejsapi', '1')
      url.searchParams.set('origin', location.origin)
    }
    player = document.createElement('iframe')
    player.title = link.getAttribute('aria-label')
    player.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media'
    player.src = url.href
    player.tabIndex = -1
    link.target = '_blank'
    link.rel = 'noopener'
    link.removeAttribute('data-player')
    link.onclick = null

    function reveal() {
      if (!isVisible()) control(false)
      player.removeAttribute('tabindex')
      const service = vimeo ? 'Vimeo' : 'YouTube'
      link.textContent = (document.documentElement.lang === 'ru' ? 'Открыть на\u00a0' : 'Watch on\u00a0') + service
      link.removeAttribute('aria-label')
      container.after(link)
      if (!automatic && isVisible()) player.focus({preventScroll:true})
    }

    function vimeoReady(event) {
      if (event.origin !== url.origin || event.source !== player.contentWindow) return
      let data = event.data
      if (typeof data === 'string') {
        try { data = JSON.parse(data) } catch { return }
      }
      if (data?.event !== 'ready' && data?.method !== 'ping') return
      window.removeEventListener('message', vimeoReady)
      reveal()
    }
    if (vimeo) {
      window.addEventListener('message', vimeoReady)
      player.onload = () => player.contentWindow.postMessage('{"method":"ping"}', url.origin)
    } else {
      player.onload = reveal
    }
    container.append(player)
  }

  function control(play) {
    if (!player) {
      if (play) loadPlayer(true)
      return
    }
    const command = vimeo
      ? {method: play ? 'play' : 'pause'}
      : {event: 'command', func: play ? 'playVideo' : 'pauseVideo', args: []}
    player.contentWindow.postMessage(JSON.stringify(command), url.origin)
  }

  link.onclick = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    loadPlayer(false)
  }
}

const gallery = document.querySelector('.gallery')
const columns = [...document.querySelectorAll('.column')]
const pause = document.querySelector('#pause')
let paused = false
if (gallery) {
  const cycles = columns.map(column => column.firstElementChild)
  const desktop = cycles.map(cycle => [...cycle.children])
  const links = new Map(desktop.flat().map(a => [a.dataset.key, a]))
  const single = gallery.dataset.mobile.split(' ').map(key => links.get(key))
  const pauseLabel = pause.textContent
  const tracks = columns.map((column,i) => {
    const observer = new IntersectionObserver(entries => {
      for (const {target, isIntersecting} of entries) {
        if (!isIntersecting) continue
        observer.unobserve(target)
        const template = target.querySelector('template')
        if (template) target.replaceChildren(template.content)
      }
    }, {root:column, rootMargin:'250px 0px'})
    return {column, cycle:cycles[i], direction:i ? -1 : 1, observer}
  })
  let frame
  let previous

  function layout() {
    cycles.forEach((cycle, i) => {
      cycle.replaceChildren(...(mobile.matches ? (i ? [] : single) : desktop[i]))
    })
    resize()
  }

  function wrap(y, height) {
    return (y % height + height) % height
  }

  function resize() {
    for (const track of tracks) {
      const {column, cycle, height, observer} = track
      observer.disconnect()
      const offset = height ? wrap(column.scrollTop, height) : column.scrollTop
      while (cycle.nextElementSibling) cycle.nextElementSibling.remove()
      track.height = reduced.matches ? 0 : cycle.getBoundingClientRect().height
      if (track.height) {
        // Keep one accessible set of links and fill the viewport across the seam.
        for (let filled = 0; filled < column.clientHeight; filled += track.height) {
          const copy = cycle.cloneNode(true)
          copy.setAttribute('aria-hidden', 'true')
          for (const link of copy.children) link.tabIndex = -1
          column.append(copy)
        }
      }
      column.scrollTop = offset
      for (const template of column.querySelectorAll('template')) observer.observe(template.parentElement)
    }
    update()
  }

  function tick(now) {
    const elapsed = previous === undefined ? 0 : Math.min(now - previous, 64) / 1000
    previous = now
    for (const track of tracks) {
      const {column, direction, height} = track
      if (!height) continue
      const speed = direction * height / (mobile.matches ? 142 : 109)
      // Follow manual scrolling without losing fractional animation steps to pixel rounding.
      if (Math.abs(column.scrollTop - track.y) > 1) track.y = column.scrollTop
      track.y = wrap(track.y + speed * elapsed, height)
      column.scrollTop = track.y
    }
    frame = requestAnimationFrame(tick)
  }

  function update() {
    cancelAnimationFrame(frame)
    pause.textContent = paused ? pause.dataset.play : pauseLabel
    if (paused || reduced.matches || document.hidden || gallery.matches(':focus-within')) return
    for (const track of tracks) track.y = track.column.scrollTop
    previous = undefined
    frame = requestAnimationFrame(tick)
  }

  pause.onclick = () => { paused = !paused; update() }
  gallery.onpointerdown = event => {
    if (event.pointerType !== 'mouse') { paused = true; update() }
  }
  gallery.onfocusin = update
  gallery.onfocusout = () => queueMicrotask(update)
  document.addEventListener('visibilitychange', update)
  reduced.addEventListener('change', layout)
  mobile.addEventListener('change', layout)
  new ResizeObserver(resize).observe(gallery)
  layout()
}

const scrollAreas = [...document.querySelectorAll('.sidebar, .materials, .resume, .column, #drawer')]
document.querySelectorAll('.language').forEach(link => {
  link.onclick = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    sessionStorage.setItem('language-switch', JSON.stringify({
      path: link.pathname, y: scrollY, areas: scrollAreas.map(area => area.scrollTop),
      open: main.inert, paused
    }))
  }
})
const state = JSON.parse(sessionStorage.getItem('language-switch'))
sessionStorage.removeItem('language-switch')
if (state?.path === location.pathname) {
  // Keep the restored position when the web font replaces the fallback.
  document.documentElement.style.overflowAnchor = 'none'
  if (drawer && state.open) menu(true)
  if (state.paused && pause) pause.click()
  scrollAreas.forEach((area, i) => area.scrollTop = state.areas[i])
  scrollTo(0, state.y)
}
