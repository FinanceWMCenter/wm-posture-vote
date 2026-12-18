// Pembuat elemen kecil. Teks SELALU lewat textContent (AGENTS.md: tanpa innerHTML untuk data DB).

type Attrs = Record<string, string | boolean | undefined | ((e: Event) => void)>;
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

/** Placeholder materi (mis. "{{PERTANYAAN_VOTING}}") dianggap kosong sampai materi diterima. */
export function isPlaceholder(text: string | null | undefined): boolean {
  return !text || /^\s*\{\{[^}]*\}\}\s*$/.test(text);
}
