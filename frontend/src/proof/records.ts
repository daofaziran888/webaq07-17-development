import { parseSourceFile } from './source'
import type { HandoffSlip, SourceFile, SourceQuestion } from './source'

export type Audience = '考生' | '内部'
export type ProofStatus = '待校' | '准印' | '退回'
export type ProofOrigin = '手工' | '来件'

/** 来件中某一道题的溯源信息；只供内部回单核对，不进入考生签发件。 */
export interface ProofSourceRef {
  fileId: string
  fileTitle: string
  school: string
  receivedAt: string
  questionId: string
  questionNumber: string
  sourceNote: string
}

export interface ProofInput {
  paper: string
  number: string
  body: string
  audience: Audience
  note: string
  sourceNumber?: string
  origin?: ProofOrigin
  source?: ProofSourceRef | null
}

export interface Proof extends ProofInput {
  id: string
  status: ProofStatus
  enteredAt: string
  /** 与同一试卷、同一用途下另一份来件撞号时置位，提示不得直接套用题号。 */
  numberConflict: boolean
  conflictWith: { proofId: string; fileId: string; fileTitle: string; questionNumber: string } | null
  /** 复核人手工改派过题号，重新导入时不再被来件题号覆盖。 */
  numberOverride: boolean
  reviewedBy: string
  decidedAt: string
  importRevision: number
}

/** 已导入并留存的来件，内部回单与重导都从这份原始来件读取。 */
export interface SourceRecord extends SourceFile {
  importedAt: string
  targetPaper: string
}

export interface ImportOptions {
  paper?: string
  audience?: Audience
  note?: string
  receivedAt?: string
}

export interface ImportResult {
  file: SourceRecord
  created: Proof[]
  restored: Proof[]
  skipped: Proof[]
  conflicts: Proof[]
}

const PROOF_KEY = 'exam-proof-desk:print-proof-v1'
const SOURCE_KEY = 'exam-proof-desk:source-files-v1'

function makeId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID()
  return `proof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback
  const raw = window.localStorage.getItem(key)
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(key, JSON.stringify(value))
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function normalizeProof(raw: Proof): Proof {
  const source = raw.source && typeof raw.source === 'object'
    ? {
        fileId: text(raw.source.fileId),
        fileTitle: text(raw.source.fileTitle),
        school: text(raw.source.school),
        receivedAt: text(raw.source.receivedAt),
        questionId: text(raw.source.questionId),
        questionNumber: text(raw.source.questionNumber),
        sourceNote: text(raw.source.sourceNote),
      }
    : null
  return {
    ...raw,
    id: text(raw.id) || makeId(),
    paper: text(raw.paper),
    number: text(raw.number),
    sourceNumber: text(raw.sourceNumber) || text(raw.number),
    body: String(raw.body ?? ''),
    audience: raw.audience === '内部' ? '内部' : '考生',
    note: String(raw.note ?? ''),
    origin: raw.origin === '来件' || source ? '来件' : '手工',
    source,
    status: raw.status === '准印' || raw.status === '退回' ? raw.status : '待校',
    numberConflict: Boolean(raw.numberConflict),
    conflictWith: raw.conflictWith ?? null,
    numberOverride: Boolean(raw.numberOverride),
    reviewedBy: text(raw.reviewedBy),
    decidedAt: text(raw.decidedAt),
    importRevision: Number(raw.importRevision) || 0,
    enteredAt: text(raw.enteredAt) || new Date().toISOString(),
  }
}

export function listProofs(): Proof[] {
  const raw = readJson<Proof[]>(PROOF_KEY, [])
  return Array.isArray(raw) ? raw.map(normalizeProof) : []
}

function saveProofs(proofs: Proof[]): void {
  writeJson(PROOF_KEY, proofs)
}

export function listSourceRecords(): SourceRecord[] {
  const raw = readJson<SourceRecord[]>(SOURCE_KEY, [])
  return Array.isArray(raw) ? raw : []
}

export function findSourceRecord(fileId: string): SourceRecord | undefined {
  return listSourceRecords().find((record) => record.fileId === fileId)
}

export function findHandoffSlip(fileId: string): HandoffSlip | undefined {
  return findSourceRecord(fileId)?.handoffSlip
}

function saveSourceRecords(records: SourceRecord[]): void {
  writeJson(SOURCE_KEY, records)
}

export function describeProofSource(proof: Proof): string {
  if (!proof.source) return '手工登记校样'
  return `来件「${proof.source.fileTitle}」第 ${proof.source.questionNumber} 题`
}

function sameSourceQuestion(a: Proof, b: Proof): boolean {
  return Boolean(
    a.source &&
    b.source &&
    a.source.fileId === b.source.fileId &&
    a.source.questionId === b.source.questionId,
  )
}

/** 同一试卷、用途下，另一份来源的校样已经准印在同一题号上。 */
export function approvedNumberConflict(proofs: Proof[], proof: Proof): Proof | undefined {
  return proofs.find((other) =>
    other.id !== proof.id &&
    other.paper === proof.paper &&
    other.audience === proof.audience &&
    other.number === proof.number &&
    other.status === '准印' &&
    !sameSourceQuestion(other, proof),
  )
}

function withConflicts(proofs: Proof[]): Proof[] {
  return proofs.map((proof) => {
    if (proof.status === '准印') {
      return { ...proof, numberConflict: false, conflictWith: null }
    }
    const other = approvedNumberConflict(proofs, proof)
    return other
      ? {
          ...proof,
          numberConflict: true,
          conflictWith: {
            proofId: other.id,
            fileId: other.source?.fileId ?? '',
            fileTitle: other.source?.fileTitle ?? '手工登记',
            questionNumber: other.source?.questionNumber ?? other.number,
          },
        }
      : { ...proof, numberConflict: false, conflictWith: null }
  })
}

function validateBody(paper: string, number: string, body: string): void {
  if (!paper || !number || !body.trim()) {
    throw new Error('请输入试卷号、题号和校样正文')
  }
}

export function registerProof(input: ProofInput): Proof {
  const proof: Proof = normalizeProof({
    ...input,
    paper: input.paper.trim(),
    number: input.number.trim(),
    body: input.body,
    sourceNumber: input.sourceNumber?.trim() || input.number.trim(),
    origin: input.origin ?? '手工',
    source: input.source ?? null,
    id: makeId(),
    status: '待校',
    enteredAt: new Date().toISOString(),
    numberConflict: false,
    conflictWith: null,
    numberOverride: false,
    reviewedBy: '',
    decidedAt: '',
    importRevision: 0,
  })
  validateBody(proof.paper, proof.number, proof.body)
  saveProofs(withConflicts([...listProofs(), proof]))
  return proof
}

/**
 * 从题目来源交接文件导入校样。
 *
 * - 以「来件编号 + 来件题目标识 + 目标试卷」识别同一道题，重复导入只恢复该来件
 *   自己的待办，不会覆盖另一份来件的已准印页。
 * - 已准印的来件题保持原正文与题号，重导只做跳过记录。
 * - 与另一份来件的已准印页撞号时打上 numberConflict，等待复核人改派题号。
 */
export function importSourceFile(input: SourceFile | string | unknown, options: ImportOptions = {}): ImportResult {
  const file = parseSourceFile(input)
  const proofs = listProofs()
  const created: Proof[] = []
  const restored: Proof[] = []
  const skipped: Proof[] = []
  const touchedIds = new Set<string>()
  let targetPaper = options.paper?.trim() || file.paper.trim()

  const records = listSourceRecords()
  const recordIndex = records.findIndex((record) => record.fileId === file.fileId)
  const record: SourceRecord = {
    ...file,
    importedAt: new Date().toISOString(),
    targetPaper,
  }
  if (recordIndex >= 0) records[recordIndex] = { ...records[recordIndex], ...record }
  else records.push(record)
  saveSourceRecords(records)

  for (const question of file.questions) {
    const paper = options.paper?.trim() || question.paper?.trim() || file.paper.trim()
    if (!paper) {
      throw new Error(`来件「${file.title}」未注明试卷号，请填写目标试卷号`)
    }
    if (!targetPaper) targetPaper = paper

    const source: ProofSourceRef = {
      fileId: file.fileId,
      fileTitle: file.title,
      school: file.school,
      receivedAt: options.receivedAt?.trim() || file.receivedAt,
      questionId: question.id,
      questionNumber: question.number,
      sourceNote: question.sourceNote || file.sourceNote,
    }

    const existingIndex = proofs.findIndex((proof) =>
      proof.source?.fileId === file.fileId &&
      proof.source?.questionId === question.id &&
      proof.paper === paper,
    )

    if (existingIndex < 0) {
      const proof = normalizeProof({
        paper,
        number: question.number,
        sourceNumber: question.number,
        body: question.body,
        audience: options.audience ?? '考生',
        note: options.note ?? '',
        origin: '来件',
        source,
        id: makeId(),
        status: '待校',
        enteredAt: new Date().toISOString(),
        numberConflict: false,
        conflictWith: null,
        numberOverride: false,
        reviewedBy: '',
        decidedAt: '',
        importRevision: 1,
      })
      validateBody(proof.paper, proof.number, proof.body)
      proofs.push(proof)
      created.push(proof)
      touchedIds.add(proof.id)
      continue
    }

    const current = proofs[existingIndex]
    if (current.status === '准印') {
      skipped.push(current)
      continue
    }
    const updated: Proof = {
      ...current,
      source,
      body: question.body,
      sourceNumber: question.number,
      number: current.numberOverride ? current.number : question.number,
      note: options.note ?? current.note,
      status: '待校',
      decidedAt: '',
      reviewedBy: '',
      importRevision: current.importRevision + 1,
    }
    proofs[existingIndex] = updated
    restored.push(updated)
    touchedIds.add(updated.id)
  }

  const resolved = withConflicts(proofs)
  saveProofs(resolved)
  const touched = resolved.filter((proof) => touchedIds.has(proof.id))
  return {
    file: { ...record, targetPaper },
    created: resolved.filter((proof) => created.some((item) => item.id === proof.id)),
    restored: resolved.filter((proof) => restored.some((item) => item.id === proof.id)),
    skipped: resolved.filter((proof) => skipped.some((item) => item.id === proof.id)),
    conflicts: touched.filter((proof) => proof.numberConflict),
  }
}

export function markProof(id: string, status: Exclude<ProofStatus, '待校'>, reviewer = ''): Proof {
  const proofs = listProofs()
  const index = proofs.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('找不到该份校样')
  const proof = proofs[index]
  if (status === '准印') {
    const other = approvedNumberConflict(proofs, proof)
    if (other) {
      throw new Error(
        `题号「${proof.number}」已由${describeProofSource(other)}准印，不能把本题号直接套用到已准印页；请先改派本题题号`,
      )
    }
    proof.status = '准印'
    proof.numberConflict = false
    proof.conflictWith = null
  } else {
    proof.status = '退回'
  }
  proof.reviewedBy = reviewer.trim()
  proof.decidedAt = new Date().toISOString()
  saveProofs(withConflicts(proofs))
  return proof
}

/** 复核人为撞号来件改派题号；不能在已准印页上直接覆盖同号。 */
export function assignProofNumber(id: string, number: string): Proof {
  const nextNumber = number.trim()
  if (!nextNumber) throw new Error('请输入改派后的题号')
  const proofs = listProofs()
  const index = proofs.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('找不到该份校样')
  const proof = proofs[index]
  const collision = proofs.find((other) =>
    other.id !== proof.id &&
    other.paper === proof.paper &&
    other.audience === proof.audience &&
    other.number === nextNumber &&
    other.status === '准印',
  )
  if (collision) {
    throw new Error(`题号「${nextNumber}」已有准印页，请换一个题号`)
  }
  proof.number = nextNumber
  proof.numberOverride = true
  proof.numberConflict = false
  proof.conflictWith = null
  saveProofs(withConflicts(proofs))
  return proof
}

export function findProof(id: string): Proof | undefined {
  return listProofs().find((proof) => proof.id === id)
}

export type { HandoffSlip, SourceFile, SourceQuestion }
