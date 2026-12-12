/**
 * 题库来件（题目来源交接文件）的格式与解析。
 *
 * 来件是复核与印务的唯一依据：导入后每一道题都保留来件编号、来件题号、
 * 来源说明和交接纸单信息，内部回单据此逐题回核，考生签发件不得携带这些
 * 内部信息。
 */

export interface SourceQuestion {
  /** 来件内部稳定标识，同一来件内不可重复。 */
  id: string
  /** 来件上的题号，例如 "3"。 */
  number: string
  /** 校样正文，允许段落、强调与有序/无序列表。 */
  body: string
  /** 可选：该题单独指定的试卷号，优先于来件试卷号。 */
  paper?: string
  /** 来源说明，只在内部回单中可查。 */
  sourceNote?: string
}

export interface HandoffSlip {
  /** 交接纸单编号。 */
  slipNumber: string
  /** 纸单所写的题号。 */
  questionNumber: string
  /** 签认的排版员（原经手人）。 */
  signedBy: string
  /** 可选：纸单指向的排版任务号。 */
  taskRef?: string
}

export interface SourceFile {
  fileId: string
  title: string
  school: string
  /** 来件注明的试卷号；允许为空，此时导入时必须填写目标试卷号。 */
  paper: string
  receivedAt: string
  /** 整份来件的来源说明。 */
  sourceNote: string
  questions: SourceQuestion[]
  /** 来件随附的交接纸单（可选）。 */
  handoffSlip?: HandoffSlip
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function firstText(source: Record<string, unknown>, names: string[]): string {
  for (const name of names) {
    const value = text(source[name])
    if (value) return value
  }
  return ''
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}格式不正确`)
  }
  return value as Record<string, unknown>
}

function parseQuestion(value: unknown, index: number): SourceQuestion {
  const raw = asRecord(value, `第 ${index + 1} 道来件题`)
  const id = firstText(raw, ['id', 'questionId', 'question_id', '题目标识', '来件题标识', '序号'])
  const number = firstText(raw, ['number', '题号', 'questionNumber', 'question_number'])
  const body = firstText(raw, ['body', '正文', 'content', '校样正文', '题目正文'])
  if (!number) throw new Error(`第 ${index + 1} 道来件题缺少题号`)
  if (!body) throw new Error(`来件第 ${number} 题缺少正文`)
  return {
    id: id || `q${index + 1}`,
    number,
    body,
    paper: firstText(raw, ['paper', '试卷号', '目标试卷号']) || undefined,
    sourceNote: firstText(raw, ['sourceNote', 'source_note', '来源说明', 'note']) || undefined,
  }
}

function parseSlip(value: unknown): HandoffSlip | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const slipNumber = firstText(raw, ['slipNumber', 'slip_number', '纸单编号', '交接纸单编号', 'number'])
  const questionNumber = firstText(raw, ['questionNumber', 'question_number', '题号'])
  const signedBy = firstText(raw, ['signedBy', 'signed_by', '签认人', '排版员', '签认排版员'])
  if (!slipNumber || !questionNumber) return undefined
  return {
    slipNumber,
    questionNumber,
    signedBy: signedBy || '未签认',
    taskRef: firstText(raw, ['taskRef', 'task_ref', '任务号', '排版任务号']) || undefined,
  }
}

/** 解析一份题目来源交接文件（JSON 对象或 JSON 文本）。 */
export function parseSourceFile(input: unknown): SourceFile {
  const raw = typeof input === 'string'
    ? (() => {
        try {
          return JSON.parse(input) as unknown
        } catch {
          throw new Error('来件不是有效的 JSON 文件')
        }
      })()
    : input
  const root = asRecord(raw, '来件')

  const fileId = firstText(root, ['fileId', 'file_id', '来件编号', 'id'])
  if (!fileId) throw new Error('来件缺少来件编号')
  const questionsRaw = root.questions ?? root.items ?? root['题目']
  if (!Array.isArray(questionsRaw) || questionsRaw.length === 0) {
    throw new Error('来件没有可导入的题目')
  }
  const questions = questionsRaw.map(parseQuestion)
  const seen = new Set<string>()
  for (const question of questions) {
    if (seen.has(question.id)) throw new Error(`来件内题目标识重复：${question.id}`)
    seen.add(question.id)
  }

  return {
    fileId,
    title: firstText(root, ['title', 'name', '来件名称', '文件名']) || fileId,
    school: firstText(root, ['school', '学校', '来源学校']) || '未注明学校',
    paper: firstText(root, ['paper', '试卷号', '目标试卷号']),
    receivedAt: firstText(root, ['receivedAt', 'received_at', '来件日期', 'date']) || '',
    sourceNote: firstText(root, ['sourceNote', 'source_note', '来源说明', 'note']),
    questions,
    handoffSlip: parseSlip(root.handoffSlip ?? root['交接纸单'] ?? root.slip),
  }
}
