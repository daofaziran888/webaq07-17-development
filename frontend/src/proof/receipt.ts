import { paragraphLocators, proofHTML } from './content'
import { listProofs, listSourceRecords } from './records'
import type { Proof, SourceRecord } from './records'
import { listLayoutTasks, originalPositions } from './dispatch'

export interface ReceiptQuestionLine {
  proofId: string
  number: string
  sourceNumber: string
  status: string
  conflict: string
  note: string
  locators: string
  body: string
}

export interface ReceiptFileGroup {
  fileId: string
  fileTitle: string
  school: string
  paper: string
  receivedAt: string
  sourceNote: string
  handoffSlip: string
  questions: ReceiptQuestionLine[]
}

export interface InternalReceipt {
  generatedAt: string
  groups: ReceiptFileGroup[]
  originals: {
    paper: string
    number: string
    fileId: string
    fileTitle: string
    handler: string
    state: string
  }[]
  tasks: {
    id: string
    paper: string
    number: string
    mode: string
    status: string
    assignedTo: string
    evidence: string
  }[]
}

function groupForPaper(paper: string, proofs: Proof[], records: SourceRecord[]): ReceiptFileGroup[] {
  const files = new Map<string, ReceiptFileGroup>()
  for (const proof of proofs) {
    if (proof.origin !== '来件' || !proof.source) continue
    if (paper && proof.paper !== paper) continue
    const source = proof.source
    let group = files.get(source.fileId)
    if (!group) {
      const record = records.find((item) => item.fileId === source.fileId)
      const slip = record?.handoffSlip
      group = {
        fileId: source.fileId,
        fileTitle: source.fileTitle,
        school: source.school,
        paper: proof.paper,
        receivedAt: source.receivedAt,
        // 整份来件的来源说明与逐题说明分开记录，回单两组都保留。
        sourceNote: record?.sourceNote || source.sourceNote || '',
        handoffSlip: slip
          ? `${slip.slipNumber} / 第 ${slip.questionNumber} 题 / 签认：${slip.signedBy}${slip.taskRef ? ` / 任务：${slip.taskRef}` : ''}`
          : '',
        questions: [],
      }
      files.set(source.fileId, group)
    }
    group.questions.push({
      proofId: proof.id,
      number: proof.number,
      sourceNumber: proof.sourceNumber ?? proof.number,
      status: proof.status,
      conflict: proof.numberConflict
        ? `撞号：与来件「${proof.conflictWith?.fileTitle ?? '未知'}」题号 ${proof.conflictWith?.questionNumber ?? proof.number} 的准印页同号`
        : '',
      note: proof.note,
      locators: paragraphLocators(proof.body).map((item) => `${item.label} ${item.tag}`).join('，'),
      body: proofHTML(proof.body),
    })
  }
  return [...files.values()].sort((a, b) => a.fileTitle.localeCompare(b.fileTitle, 'zh-Hans-CN'))
}

/** 生成内部回单：按来件逐题回核可印格式，来源说明与段落标签只在这里出现。 */
export function buildInternalReceipt(paper = ''): InternalReceipt {
  const proofs = listProofs()
  const records = listSourceRecords()
  const tasks = listLayoutTasks()
  return {
    generatedAt: new Date().toISOString(),
    groups: groupForPaper(paper, proofs, records),
    originals: originalPositions(paper).map((item) => ({
      paper: item.paper,
      number: item.number,
      fileId: item.fileId,
      fileTitle: item.fileTitle,
      handler: item.handler,
      state: item.state,
    })),
    tasks: tasks
      .filter((task) => !paper || task.paper === paper)
      .map((task) => ({
        id: task.id,
        paper: task.paper,
        number: task.questionNumber,
        mode: task.mode === 'correction' ? '同号更正（纸单补证）' : '独立题待排',
        status: task.status,
        assignedTo: task.assignedTo,
        evidence: task.evidence
          ? `纸单 ${task.evidence.slipNumber}，签认：${task.evidence.signedBy}`
          : '',
      })),
  }
}

/** 内部回单导出为可归档的 HTML。含来源与定位信息，禁止对外发放。 */
export function buildInternalReceiptDocument(paper = ''): string {
  const receipt = buildInternalReceipt(paper)
  const doc = document.implementation.createHTMLDocument(`内部回单 ${paper || '全部'}`)
  const heading = document.createElement('h1')
  heading.textContent = `内部回单 ${paper || '全部试卷'}`
  const warning = document.createElement('p')
  warning.textContent = '仅内部回核使用，不得随考生签发件发放。'
  doc.body.append(heading, warning)
  for (const group of receipt.groups) {
    const section = document.createElement('section')
    const title = document.createElement('h2')
    title.textContent = `${group.fileTitle}（${group.school}）`
    const meta = document.createElement('p')
    meta.textContent = [
      `来件试卷号：${group.paper}`,
      `收件日期：${group.receivedAt || '未注明'}`,
      group.sourceNote ? `来源说明：${group.sourceNote}` : '',
      group.handoffSlip ? `交接纸单：${group.handoffSlip}` : '',
    ].filter(Boolean).join('；')
    section.append(title, meta)
    const table = document.createElement('table')
    table.innerHTML = '<thead><tr><th>来件题号</th><th>当前题号</th><th>状态</th><th>段落定位</th><th>来源/备注</th><th>可印格式</th></tr></thead>'
    const tbody = document.createElement('tbody')
    for (const question of group.questions) {
      const row = document.createElement('tr')
      for (const cell of [question.sourceNumber, question.number, question.status, question.locators,
        [question.note, question.conflict].filter(Boolean).join('；'), '']) {
        const td = document.createElement('td')
        td.textContent = cell
        row.append(td)
      }
      const bodyCell = document.createElement('td')
      bodyCell.innerHTML = question.body
      row.append(bodyCell)
      tbody.append(row)
    }
    table.append(tbody)
    section.append(table)
    doc.body.append(section)
  }
  doc.documentElement.lang = 'zh-CN'
  return '<!doctype html>\n' + doc.documentElement.outerHTML
}
