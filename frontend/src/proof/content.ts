const PAPER_TAGS = new Set(['P', 'BR', 'EM', 'STRONG', 'B', 'I', 'OL', 'UL', 'LI'])
const BLOCK_TAGS = new Set(['P', 'OL', 'UL'])

/** 校样正文允许的排版：段落、换行、强调、有序/无序列表。其余标签只保留文字。 */
export function proofBody(source: string): DocumentFragment {
  const input = document.createElement('template')
  input.innerHTML = source

  function copy(parent: Node, output: Node): void {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        output.appendChild(document.createTextNode(node.textContent ?? ''))
        continue
      }
      if (!(node instanceof Element)) continue
      if (PAPER_TAGS.has(node.tagName)) {
        const element = document.createElement(node.tagName.toLowerCase())
        copy(node, element)
        output.appendChild(element)
      } else {
        copy(node, output)
      }
    }
  }

  const safe = document.createDocumentFragment()
  copy(input.content, safe)
  return safe
}

export function proofHTML(source: string): string {
  const wrapper = document.createElement('div')
  wrapper.append(proofBody(source))
  return wrapper.innerHTML
}

export interface ParagraphLocator {
  /** 校对定位用的段落标签，例如 ¶1。只在内部回单出现。 */
  label: string
  tag: string
  text: string
}

function cleanText(value: string, limit = 42): string {
  const normalized = value.replace(/\s+/g, ' ').trim()
  return normalized.length > limit ? `${normalized.slice(0, limit)}…` : normalized
}

/**
 * 按校样可印格式生成段落定位标签。
 * 这些标签只随内部回单发放，考生签发件与预览都不带。
 */
export function paragraphLocators(source: string): ParagraphLocator[] {
  const body = proofBody(source)
  const locators: ParagraphLocator[] = []
  for (const node of body.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = (node.textContent ?? '').trim()
      if (value) {
        locators.push({ label: `¶${locators.length + 1}`, tag: 'TEXT', text: cleanText(value) })
      }
      continue
    }
    if (!(node instanceof Element)) continue
    if (BLOCK_TAGS.has(node.tagName)) {
      locators.push({
        label: `¶${locators.length + 1}`,
        tag: node.tagName,
        text: cleanText(node.textContent ?? ''),
      })
      continue
    }
    // 顶层行内元素（如裸强调）也算一段，便于校对对齐。
    if (node.tagName !== 'BR') {
      locators.push({
        label: `¶${locators.length + 1}`,
        tag: node.tagName,
        text: cleanText(node.textContent ?? ''),
      })
    }
  }
  return locators
}
