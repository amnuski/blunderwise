type Child = Node | string | number | false | null | undefined
type Props = Record<string, unknown>

/** Small element builder. Text always goes in as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false || value === null) continue
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value as EventListener)
    else if (key in el && key !== 'list' && key !== 'role') (el as any)[key] = value
    else el.setAttribute(key, value === true ? '' : String(value))
  }
  el.append(...children.filter((c) => c !== false && c !== null && c !== undefined).map((c) => c instanceof Node ? c : String(c)))
  return el
}

/** For our own static SVG strings only. */
export function svg(markup: string): SVGSVGElement {
  const t = document.createElement('template')
  t.innerHTML = markup.trim()
  return t.content.firstElementChild as SVGSVGElement
}
