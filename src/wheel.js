// A number you turn with a finger, like the iPhone's own picker: a native
// scroller that snaps to one row.
const ROW = 22

export function wheel(el, { values, value, label, unit, onTick, onChange }) {
  el.className = 'wheel'
  el.innerHTML = '<div class="roll" tabindex="0" role="spinbutton"></div><span class="unit"></span>'
  const roll = el.firstChild
  el.lastChild.textContent = unit
  roll.setAttribute('aria-label', label)
  roll.append(...values.map((v) => {
    const row = document.createElement('div')
    row.textContent = v.text
    return row
  }))
  let at = Math.max(0, values.findIndex((v) => v.value === value))
  const mark = () => {
    for (const row of roll.querySelectorAll('.on')) row.classList.remove('on')
    roll.children[at]?.classList.add('on')
    roll.setAttribute('aria-valuenow', values[at].value)
    roll.setAttribute('aria-valuetext', `${values[at].text} ${unit}`)
  }
  const go = (i, smooth = true) => roll.scrollTo({ top: i * ROW, behavior: smooth ? 'smooth' : 'instant' })
  // Only his finger (or a key) changes the number. When the browser moves the row by itself, while
  // the screen is still being laid out, it goes back to its place.
  let his = false, back = 0
  for (const what of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'focus']) roll.addEventListener(what, () => { his = true }, { passive: true })
  roll.addEventListener('scroll', () => {
    const i = Math.max(0, Math.min(values.length - 1, Math.round(roll.scrollTop / ROW)))
    if (i === at) return
    if (!his) { if (back++ < 20) go(at, false); return }
    at = i
    mark()
    onTick?.()
    onChange(values[at].value)
  }, { passive: true })
  roll.addEventListener('click', (e) => {
    const i = [...roll.children].indexOf(e.target)
    if (i >= 0) go(i)
  })
  roll.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[e.key]
    if (!by) return
    e.preventDefault()
    go(Math.max(0, Math.min(values.length - 1, at + by)), false)
  })
  mark()
  go(at, false)
  return { get value() { return values[at].value } }
}
