import {
  findSourceRecord,
  listProofs,
  listSourceRecords,
} from './records'
import type { HandoffSlip, Proof } from './records'

/** 印务窗口领取的一条已核定结果；正文与来源在领取时锁定。 */
export interface PrintClaim {
  id: string
  proofId: string
  paper: string
  number: string
  body: string
  fileId: string
  fileTitle: string
  questionNumber: string
  digest: string
  claimedBy: string
  claimedAt: string
}

export type LayoutMode = 'correction' | 'independent'
export type LayoutTaskStatus = '待核对' | '待排版'

/**
 * 排版派工任务。
 *
 * - correction：把 B 来件当作 A 原位的同号更正，纸单作为补证，原经手人拿到
 *   一笔可接办的「更正核对」任务；A 原位仍缺确认。
 * - independent：把 B 当作独立题另立待排任务；A 原任务仍由原经手人办理。
 */
export interface LayoutTask {
  id: string
  paper: string
  questionNumber: string
  fileId: string
  fileTitle: string
  questionId: string
  sourceProofId: string
  mode: LayoutMode
  status: LayoutTaskStatus
  /** correction 模式为原经手人；independent 模式为实际领排人。 */
  assignedTo: string
  claimedBy: string
  claimedAt: string
  originalProofId: string | null
  originalHandler: string
  evidence: {
    slipNumber: string
    signedBy: string
    taskRef: string
    verified: true
  } | null
  note: string
}

export interface SlipVerification {
  usable: boolean
  reason: string
  slip?: HandoffSlip
  originalProof?: Proof
  originalHandler: string
}

export interface ClaimLayoutInput {
  fileId: string
  questionId: string
  paper?: string
  mode: LayoutMode
  operator: string
  note?: string
}

const CLAIM_KEY = 'exam-proof-desk:print-claims-v1'
const TASK_KEY = 'exam-proof-desk:layout-tasks-v1'

function makeId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function readArray<T>(key: string): T[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const raw = window.localStorage.getItem(key)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed as T[] : []
  } catch {
    return []
  }
}

function writeArray(key: string, value: unknown[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(key, JSON.stringify(value))
}

/** FNV-1a：用来确认领到的正文仍是核定时的正文。 */
export function contentDigest(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

export function listPrintClaims(): PrintClaim[] {
  return readArray<PrintClaim>(CLAIM_KEY)
}

export function listLayoutTasks(): LayoutTask[] {
  return readArray<LayoutTask>(TASK_KEY)
}

/** 印务窗口可领取的已核定考生题。每道核定题是一份独立结果。 */
export function claimableResults(paper = '', proofs: Proof[] = listProofs()): Proof[] {
  return proofs
    .filter((proof) => proof.status === '准印' && proof.audience === '考生')
    .filter((proof) => !paper || proof.paper === paper)
    .slice()
    .sort((a, b) => a.number.localeCompare(b.number, 'zh-Hans-CN', { numeric: true }))
}

/** 领取一道已核定题；若该题未准印则拒绝。 */
export function claimPrintResult(proofId: string, operator: string): PrintClaim {
  const proof = listProofs().find((entry) => entry.id === proofId)
  if (!proof) throw new Error('找不到该份校样')
  if (proof.status !== '准印') throw new Error('只有已准印的考生题能进印务窗口领取')
  if (proof.audience !== '考生') throw new Error('内部用途校样不能进印务窗口领取')
  const claim: PrintClaim = {
    id: makeId(),
    proofId: proof.id,
    paper: proof.paper,
    number: proof.number,
    body: proof.body,
    fileId: proof.source?.fileId ?? '',
    fileTitle: proof.source?.fileTitle ?? '手工登记',
    questionNumber: proof.source?.questionNumber ?? proof.number,
    digest: contentDigest(proof.body),
    claimedBy: operator.trim() || '印务员',
    claimedAt: new Date().toISOString(),
  }
  writeArray(CLAIM_KEY, [...listPrintClaims(), claim])
  return claim
}

/** 复核领到的结果是否仍对应实际核定的那道题。 */
export function verifyPrintClaim(
  claim: PrintClaim,
): { ok: boolean; reason: string } {
  const proof = listProofs().find((entry) => entry.id === claim.proofId)
  if (!proof) return { ok: false, reason: '核定题已不存在' }
  if (proof.status !== '准印') return { ok: false, reason: '该题已不是准印状态' }
  if (proof.paper !== claim.paper || proof.number !== claim.number) {
    return { ok: false, reason: '题号或试卷号已被改动' }
  }
  if (proof.source && proof.source.fileId !== claim.fileId) {
    return { ok: false, reason: '来源来件与领取记录不符' }
  }
  if (contentDigest(proof.body) !== claim.digest) {
    return { ok: false, reason: '正文与领取时不一致' }
  }
  return { ok: true, reason: '与核定题一致' }
}

/** 核实 B 来件随附的纸单能否补证 A 原位。 */
export function verifyHandoffSlip(fileId: string, paper: string, number: string): SlipVerification {
  const record = findSourceRecord(fileId)
  const slip = record?.handoffSlip
  if (!slip) return { usable: false, reason: '该来件没有随附交接纸单', originalHandler: '' }
  if (slip.questionNumber !== number) {
    return {
      usable: false,
      reason: `纸单写的是第 ${slip.questionNumber} 题，与本次第 ${number} 题不符`,
      slip,
      originalHandler: slip.signedBy,
    }
  }
  const originalProof = listProofs().find((proof) =>
    proof.paper === paper &&
    proof.number === number &&
    proof.status === '准印' &&
    proof.source?.fileId !== fileId,
  )
  if (!originalProof) {
    return {
      usable: false,
      reason: '没有可核实的已排版同号题，纸单不能补证',
      slip,
      originalHandler: slip.signedBy,
    }
  }
  const taskRef = slip.taskRef ?? ''
  const matchesTask = !taskRef || [
    originalProof.id,
    originalProof.source?.questionId ?? '',
    originalProof.source?.questionNumber ?? '',
  ].includes(taskRef)
  if (!matchesTask) {
    return {
      usable: false,
      reason: `纸单任务号「${taskRef}」核实不到对应的排版任务`,
      slip,
      originalProof,
      originalHandler: slip.signedBy,
    }
  }
  return {
    usable: true,
    reason: `纸单与 ${
      originalProof.source ? `来件「${originalProof.source.fileTitle}」` : '原题'
    }第 ${originalProof.number} 题的排版任务相符`,
    slip,
    originalProof,
    originalHandler: slip.signedBy,
  }
}

/**
 * 从原来件实际领排。
 *
 * 两种模式都不会把来件 B 的正文写入 A 已排版的题：
 * - correction 只给原经手人补一笔「更正核对」任务，A 原位标记缺确认；
 * - independent 只给 B 立一笔独立待排任务。
 */
export function claimLayoutTask(input: ClaimLayoutInput): LayoutTask {
  const paper = input.paper?.trim() || ''
  const proofs = listProofs()
  const proof = proofs.find((entry) =>
    entry.source?.fileId === input.fileId &&
    entry.source?.questionId === input.questionId &&
    (!paper || entry.paper === paper),
  )
  if (!proof) throw new Error('请先从原来件导入该题，再领取排版任务')
  if (proof.status === '准印') throw new Error('该题已准印，不能再作为待排来件领取')
  // 同号与否不影响领排：来件 B 可能与 A 已准印页同号，这正是需要纸单补证或
  // 另立独立题的情形。领排只落排版任务，绝不改动 A 的已排版题。

  const existing = listLayoutTasks().find((task) =>
    task.sourceProofId === proof.id && task.fileId === input.fileId,
  )
  if (existing) return existing

  const record = findSourceRecord(input.fileId)
  if (!record) throw new Error('找不到该题的原来件，不能凭空领排')

  const operator = input.operator.trim()
  if (!operator) throw new Error('请填写领排人')

  const slipCheck = verifyHandoffSlip(input.fileId, proof.paper, proof.number)
  const base = {
    id: makeId(),
    paper: proof.paper,
    questionNumber: proof.number,
    fileId: input.fileId,
    fileTitle: record.title,
    questionId: input.questionId,
    sourceProofId: proof.id,
    claimedBy: operator,
    claimedAt: new Date().toISOString(),
    note: input.note?.trim() ?? '',
  }

  let task: LayoutTask
  if (input.mode === 'correction') {
    if (!slipCheck.usable || !slipCheck.originalProof || !slipCheck.slip) {
      throw new Error(slipCheck.reason || '纸单不能作为原位补证')
    }
    const original = slipCheck.originalProof
    task = {
      ...base,
      mode: 'correction',
      status: '待核对',
      assignedTo: slipCheck.originalHandler || slipCheck.slip.signedBy,
      originalProofId: original.id,
      originalHandler: slipCheck.slip.signedBy,
      evidence: {
        slipNumber: slipCheck.slip.slipNumber,
        signedBy: slipCheck.slip.signedBy,
        taskRef: slipCheck.slip.taskRef ?? '',
        verified: true,
      },
    }
  } else {
    task = {
      ...base,
      mode: 'independent',
      status: '待排版',
      assignedTo: operator,
      originalProofId: null,
      originalHandler: slipCheck.originalHandler,
      evidence: null,
    }
  }

  writeArray(TASK_KEY, [...listLayoutTasks(), task])
  return task
}

export type OriginalPositionState = '缺确认' | '已排版'

export interface OriginalPosition {
  proofId: string
  paper: string
  number: string
  fileId: string
  fileTitle: string
  handler: string
  state: OriginalPositionState
  correctionTaskId: string | null
}

/** 版面原位的确认状态：有未办更正核对任务的已排版题即为「缺确认」。 */
export function originalPositions(paper = ''): OriginalPosition[] {
  const tasks = listLayoutTasks()
  return listProofs()
    .filter((proof) => proof.status === '准印')
    .filter((proof) => !paper || proof.paper === paper)
    .map((proof) => {
      const openCorrection = tasks.find((task) =>
        task.mode === 'correction' && task.originalProofId === proof.id,
      )
      // 已排版的原位优先由原纸单上的签认人承办；没有纸单则保留原任务经办人。
      const ownSlip = proof.source ? findSourceRecord(proof.source.fileId)?.handoffSlip : undefined
      const slipHandler = ownSlip && ownSlip.questionNumber === proof.number ? ownSlip.signedBy : ''
      return {
        proofId: proof.id,
        paper: proof.paper,
        number: proof.number,
        fileId: proof.source?.fileId ?? '',
        fileTitle: proof.source?.fileTitle ?? '手工登记',
        handler: openCorrection?.originalHandler ?? openCorrection?.assignedTo ?? slipHandler,
        state: openCorrection ? '缺确认' : '已排版',
        correctionTaskId: openCorrection?.id ?? null,
      }
    })
}

export function listSourceFiles() {
  return listSourceRecords()
}
