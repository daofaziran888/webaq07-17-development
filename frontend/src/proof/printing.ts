import { proofHTML } from './content'
import type { Proof } from './records'

export function printableProofs(proofs: Proof[], paper: string): Proof[] {
  return proofs.filter((proof) => proof.paper === paper && proof.audience === '考生' && proof.status === '准印')
}

/**
 * 考生签发件：只含该卷用途为考生且已准印的题。
 * 来源说明、内部备注、段落定位标签都不进入签发件。
 */
export function buildPrintDocument(proofs: Proof[], paper: string): string {
  const document = window.document.implementation.createHTMLDocument(`考生校样 ${paper}`)
  const heading = document.createElement('h1')
  heading.textContent = `考生校样 ${paper}`
  document.body.append(heading)
  for (const proof of printableProofs(proofs, paper)) {
    const section = document.createElement('section')
    const number = document.createElement('h2')
    number.textContent = `第 ${proof.number} 题`
    const body = document.createElement('div')
    body.innerHTML = proofHTML(proof.body)
    section.append(number, body)
    document.body.append(section)
  }
  document.documentElement.lang = 'zh-CN'
  return '<!doctype html>\n' + document.documentElement.outerHTML
}

export function downloadPrintDocument(proofs: Proof[], paper: string): void {
  const url = URL.createObjectURL(new Blob([buildPrintDocument(proofs, paper)], { type:'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `proof-${paper}.html`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
