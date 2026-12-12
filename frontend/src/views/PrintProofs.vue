<template>
  <section class="page">
    <header class="page-head">
      <div><h2>印制校样</h2><p class="page-desc">从题目来源交接文件导入校样，按来件逐题回核，核定后到印务窗口领取。</p></div>
    </header>

    <section class="proof-panel">
      <h3>导入题库来件</h3>
      <form class="filter-bar" @submit.prevent="importFile">
        <label class="filter-item">来件文件（JSON）
          <input ref="fileInput" data-testid="source-file" type="file" accept="application/json,.json" @change="pickFile">
        </label>
        <label class="filter-item">目标试卷号（可选）<input v-model.trim="importPaper" data-testid="import-paper" placeholder="留空用件内试卷号"></label>
        <label class="filter-item">导入用途
          <select v-model="importAudience" data-testid="import-audience"><option>考生</option><option>内部</option></select>
        </label>
        <button class="btn primary" data-testid="import-source" type="submit" :disabled="!pendingFile">导入来件</button>
      </form>
      <div class="page-actions">
        <button class="btn ghost" data-testid="demo-qinghe" type="button" @click="loadDemo('qinghe')">载入示例来件 A（云溪合成学校·教务处）</button>
        <button class="btn ghost" data-testid="demo-linxi" type="button" @click="loadDemo('linxi')">载入示例来件 B（云溪合成学校·教研组）</button>
      </div>
      <p class="hint">同一来件重复导入只恢复该来件自己的待办；另一份来件的已准印页不会被覆盖。</p>
    </section>

    <section class="proof-panel">
      <h3>手工登记校样</h3>
      <form class="filter-bar" @submit.prevent="register">
        <label class="filter-item">试卷号<input v-model.trim="manual.paper" required></label>
        <label class="filter-item">题号<input v-model.trim="manual.number" required></label>
        <label class="filter-item">用途
          <select v-model="manual.audience"><option>考生</option><option>内部</option></select>
        </label>
        <label class="filter-item">校样正文<textarea v-model="manual.body" required /></label>
        <label class="filter-item">内部备注<input v-model="manual.note"></label>
        <button class="btn primary" type="submit">登记校样</button>
      </form>
    </section>

    <p v-if="message" role="status">{{ message }}</p>

    <section class="proof-panel">
      <h3>校样列表</h3>
      <div class="table-scroll"><table class="data-table">
        <thead><tr><th>试卷号</th><th>题号</th><th>来源</th><th>用途</th><th>校样预览</th><th>内部备注</th><th>状态</th><th>办理</th></tr></thead>
        <tbody>
          <tr v-for="proof in proofs" :key="proof.id" :data-proof-id="proof.id" :class="{ conflict: proof.numberConflict }">
            <td>{{ proof.paper }}</td>
            <td>{{ proof.number }}<small v-if="proof.sourceNumber && proof.sourceNumber !== proof.number">（来件 {{ proof.sourceNumber }}）</small></td>
            <td>
              <span v-if="proof.source">来件「{{ proof.source.fileTitle }}」第 {{ proof.source.questionNumber }} 题</span>
              <span v-else>手工登记</span>
              <small v-if="proof.source?.sourceNote" class="source-note">{{ proof.source.sourceNote }}</small>
            </td>
            <td>{{ proof.audience }}</td>
            <td><div aria-label="校样预览" v-html="proofHTML(proof.body)" /></td>
            <td>{{ proof.note }}</td>
            <td>{{ proof.status }}
              <small v-if="proof.numberConflict" class="conflict-text">撞号：来件「{{ proof.conflictWith?.fileTitle }}」第 {{ proof.conflictWith?.questionNumber }} 题已准印</small>
            </td>
            <td class="row-actions">
              <button type="button" class="link" @click="decide(proof.id, '准印')">准印</button>
              <button type="button" class="link" @click="decide(proof.id, '退回')">退回</button>
              <button v-if="proof.numberConflict" type="button" class="link" @click="openReassign(proof.id)">改派题号</button>
            </td>
          </tr>
          <tr v-if="!proofs.length"><td colspan="8">暂无校样</td></tr>
        </tbody>
      </table></div>
      <form v-if="reassigning" class="filter-bar" @submit.prevent="submitReassign">
        <label class="filter-item">改派题号<input v-model.trim="reassignNumber" data-testid="reassign-number" required></label>
        <button class="btn primary" data-testid="reassign-submit" type="submit">确认改派</button>
        <button class="btn ghost" type="button" @click="reassigning = ''">取消</button>
      </form>
    </section>

    <section class="proof-panel">
      <h3>内部回单</h3>
      <p class="hint">按来件逐题回核可印格式。段落定位标签和来源说明只在本回单中可查，不进入考生签发件。</p>
      <div v-for="group in receipt.groups" :key="group.fileId" class="receipt-group">
        <h4>{{ group.fileTitle }}（{{ group.school }}）· {{ group.paper }}</h4>
        <p class="source-note">来源说明：{{ group.sourceNote || '—' }}；收件：{{ group.receivedAt || '未注明' }}<span v-if="group.handoffSlip">；交接纸单：{{ group.handoffSlip }}</span></p>
        <table class="data-table">
          <thead><tr><th>来件题号</th><th>当前题号</th><th>状态</th><th>段落定位</th><th>来源/备注</th><th>可印格式</th></tr></thead>
          <tbody>
            <tr v-for="line in group.questions" :key="line.proofId">
              <td>{{ line.sourceNumber }}</td>
              <td>{{ line.number }}</td>
              <td>{{ line.status }}<small v-if="line.conflict" class="conflict-text">{{ line.conflict }}</small></td>
              <td>{{ line.locators }}</td>
              <td>{{ [line.note, line.conflict].filter(Boolean).join('；') || '—' }}</td>
              <td><div v-html="line.body" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!receipt.groups.length" class="hint">尚无来件校样。</p>
      <h4>版面原位确认</h4>
      <table class="data-table">
        <thead><tr><th>试卷号</th><th>题号</th><th>来源</th><th>经手人</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="(item, index) in receipt.originals" :key="`${item.paper}-${item.number}-${index}`">
            <td>{{ item.paper }}</td><td>{{ item.number }}</td><td>{{ item.fileTitle }}</td>
            <td>{{ item.handler || '—' }}</td><td>{{ item.state }}</td>
          </tr>
          <tr v-if="!receipt.originals.length"><td colspan="5">暂无已准印原位</td></tr>
        </tbody>
      </table>
      <h4>已派排版任务</h4>
      <table class="data-table">
        <thead><tr><th>试卷号</th><th>题号</th><th>方式</th><th>状态</th><th>承办人</th><th>纸单补证</th></tr></thead>
        <tbody>
          <tr v-for="task in receipt.tasks" :key="task.id">
            <td>{{ task.paper }}</td><td>{{ task.number }}</td><td>{{ task.mode }}</td>
            <td>{{ task.status }}</td><td>{{ task.assignedTo }}</td><td>{{ task.evidence || '—' }}</td>
          </tr>
          <tr v-if="!receipt.tasks.length"><td colspan="6">暂无排版任务</td></tr>
        </tbody>
      </table>
      <button class="btn" type="button" @click="downloadReceipt">下载内部回单</button>
    </section>

    <section class="proof-panel">
      <h3>印务窗口</h3>
      <form class="filter-bar" @submit.prevent="claimResult">
        <label class="filter-item">试卷号
          <select v-model="issuePaper" required>
            <option disabled value="">选择试卷</option>
            <option v-for="paper in papers" :key="paper">{{ paper }}</option>
          </select>
        </label>
        <label class="filter-item">领取题目
          <select v-model="claimProofId" required>
            <option disabled value="">选择已核定题</option>
            <option v-for="proof in claimable" :key="proof.id" :value="proof.id">
              第 {{ proof.number }} 题（{{ proof.source?.fileTitle ?? '手工登记' }}）
            </option>
          </select>
        </label>
        <label class="filter-item">领取人<input v-model.trim="operator" placeholder="印务员"></label>
        <button class="btn primary" type="submit" :disabled="!claimable.length">领取结果</button>
        <button class="btn" type="button" :disabled="!available.length" @click="issue">下载考生校样</button>
      </form>
      <p aria-live="polite">{{ available.length }} 题可签发；{{ claimable.length }} 题可领取</p>
      <table class="data-table">
        <thead><tr><th>领取时间</th><th>试卷号</th><th>题号</th><th>来源</th><th>领取人</th><th>核对</th></tr></thead>
        <tbody>
          <tr v-for="claim in claims" :key="claim.id">
            <td>{{ claim.claimedAt.slice(0, 19).replace('T', ' ') }}</td>
            <td>{{ claim.paper }}</td>
            <td>{{ claim.number }}</td>
            <td>来件「{{ claim.fileTitle }}」第 {{ claim.questionNumber }} 题</td>
            <td>{{ claim.claimedBy }}</td>
            <td>{{ verifyClaim(claim).ok ? '与核定题一致' : verifyClaim(claim).reason }}</td>
          </tr>
          <tr v-if="!claims.length"><td colspan="6">暂无领取记录</td></tr>
        </tbody>
      </table>
    </section>

    <section class="proof-panel">
      <h3>排版派工（从原来件领排）</h3>
      <form class="filter-bar" @submit.prevent="claimLayout">
        <label class="filter-item">原来件
          <select v-model="layoutFileId" data-testid="layout-file" required @change="layoutQuestionId = ''">
            <option disabled value="">选择来件</option>
            <option v-for="file in sourceFiles" :key="file.fileId" :value="file.fileId">{{ file.title }}</option>
          </select>
        </label>
        <label class="filter-item">来件题
          <select v-model="layoutQuestionId" data-testid="layout-question" required>
            <option disabled value="">选择题目</option>
            <option v-for="question in layoutQuestions" :key="question.id" :value="question.id">
              第 {{ question.number }} 题
            </option>
          </select>
        </label>
        <label class="filter-item">办理方式
          <select v-model="layoutMode" data-testid="layout-mode">
            <option value="correction">同号更正（纸单补证，给原经手人）</option>
            <option value="independent">独立题待排（B 另立任务）</option>
          </select>
        </label>
        <label class="filter-item">领排人<input v-model.trim="operator" data-testid="layout-operator" placeholder="排版员"></label>
        <button class="btn primary" data-testid="layout-claim" type="submit">领取排版任务</button>
      </form>
      <p v-if="slipPreview" class="hint">{{ slipPreview }}</p>
      <table class="data-table">
        <thead><tr><th>试卷号</th><th>题号</th><th>来件</th><th>方式</th><th>状态</th><th>承办人</th><th>纸单补证</th></tr></thead>
        <tbody>
          <tr v-for="task in layoutTasks" :key="task.id">
            <td>{{ task.paper }}</td>
            <td>{{ task.questionNumber }}</td>
            <td>{{ task.fileTitle }}</td>
            <td>{{ task.mode === 'correction' ? '同号更正' : '独立题待排' }}</td>
            <td>{{ task.status }}</td>
            <td>{{ task.assignedTo }}</td>
            <td>{{ task.evidence ? `纸单 ${task.evidence.slipNumber}（${task.evidence.signedBy}）` : '—' }}</td>
          </tr>
          <tr v-if="!layoutTasks.length"><td colspan="7">暂无排版任务</td></tr>
        </tbody>
      </table>
      <h4>版面原位状态</h4>
      <table class="data-table">
        <thead><tr><th>试卷号</th><th>题号</th><th>来源</th><th>经手人</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="position in originals" :key="position.proofId">
            <td>{{ position.paper }}</td>
            <td>{{ position.number }}</td>
            <td>{{ position.fileTitle }}</td>
            <td>{{ position.handler || '—' }}</td>
            <td>{{ position.state }}</td>
          </tr>
          <tr v-if="!originals.length"><td colspan="5">暂无已准印原位</td></tr>
        </tbody>
      </table>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { proofHTML } from '@/proof/content'
import {
  assignProofNumber,
  importSourceFile,
  listProofs,
  listSourceRecords,
  markProof,
  registerProof,
  type ProofInput,
  type ProofStatus,
} from '@/proof/records'
import { buildInternalReceipt, buildInternalReceiptDocument } from '@/proof/receipt'
import {
  claimPrintResult,
  claimableResults,
  claimLayoutTask,
  listLayoutTasks,
  listPrintClaims,
  originalPositions,
  verifyHandoffSlip,
  verifyPrintClaim,
  type LayoutMode,
  type PrintClaim,
} from '@/proof/dispatch'
import { downloadPrintDocument, printableProofs } from '@/proof/printing'
import demoQinghe from '../../fixtures/source-qinghe-a.json'
import demoLinxi from '../../fixtures/source-linxi-b.json'

const proofs = ref(listProofs())
const message = ref('')
const issuePaper = ref('')
const operator = ref('')
const claims = ref<PrintClaim[]>(listPrintClaims())
const layoutTasks = ref(listLayoutTasks())
const sourceFiles = ref(listSourceRecords())
const originals = ref(originalPositions())
const receipt = ref(buildInternalReceipt())

const pendingFile = ref<{ name: string; text: string } | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const importPaper = ref('')
const importAudience = ref<'考生' | '内部'>('考生')

const reassigning = ref('')
const reassignNumber = ref('')

const layoutFileId = ref('')
const layoutQuestionId = ref('')
const layoutMode = ref<LayoutMode>('correction')

const papers = computed(() => Array.from(new Set(proofs.value.map(proof => proof.paper))))
const available = computed(() => printableProofs(proofs.value, issuePaper.value))
const claimable = computed(() => claimableResults(issuePaper.value, proofs.value))
const claimProofId = ref('')
watch(claimable, (items) => {
  if (!items.some(item => item.id === claimProofId.value)) claimProofId.value = ''
})
const layoutQuestions = computed(() =>
  sourceFiles.value.find(file => file.fileId === layoutFileId.value)?.questions ?? [],
)
const slipPreview = computed(() => {
  if (!layoutFileId.value || !layoutQuestionId.value) return ''
  const question = layoutQuestions.value.find(item => item.id === layoutQuestionId.value)
  if (!question) return ''
  const paper = importPaper.value || sourceFiles.value.find(file => file.fileId === layoutFileId.value)?.targetPaper || ''
  const check = verifyHandoffSlip(layoutFileId.value, paper, question.number)
  if (!check.slip) return check.reason
  const slip = check.slip
  const usable = check.usable ? '可补证' : '不可补证'
  return `纸单 ${slip.slipNumber}（签认：${slip.signedBy}）${usable}：${check.reason}`
})

function refresh(): void {
  proofs.value = listProofs()
  claims.value = listPrintClaims()
  layoutTasks.value = listLayoutTasks()
  sourceFiles.value = listSourceRecords()
  originals.value = originalPositions()
  receipt.value = buildInternalReceipt()
  if (!papers.value.includes(issuePaper.value) && papers.value.length) {
    issuePaper.value = papers.value[0]
  }
}

function pickFile(event: Event): void {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    pendingFile.value = { name: file.name, text: String(reader.result ?? '') }
    message.value = `已选择来件：${file.name}`
  }
  reader.readAsText(file, 'utf-8')
}

function loadDemo(which: 'qinghe' | 'linxi'): void {
  const payload = which === 'qinghe' ? demoQinghe : demoLinxi
  pendingFile.value = { name: `${payload.fileId}.json`, text: JSON.stringify(payload) }
  message.value = `已载入示例来件：${payload.title}`
}

function importFile(): void {
  if (!pendingFile.value) return
  try {
    const result = importSourceFile(pendingFile.value.text, {
      paper: importPaper.value || undefined,
      audience: importAudience.value,
    })
    message.value = `来件「${result.file.title}」导入完成：新增 ${result.created.length} 题，恢复 ${result.restored.length} 题，跳过已准印 ${result.skipped.length} 题${result.conflicts.length ? `，撞号 ${result.conflicts.length} 题` : ''}`
    pendingFile.value = null
    if (fileInput.value) fileInput.value.value = ''
    refresh()
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

function decide(id: string, status: Exclude<ProofStatus, '待校'>): void {
  try {
    markProof(id, status, operator.value)
    message.value = `校样已${status}`
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
  refresh()
}

function openReassign(id: string): void {
  reassigning.value = id
  reassignNumber.value = ''
}

function submitReassign(): void {
  try {
    assignProofNumber(reassigning.value, reassignNumber.value)
    message.value = `已改派题号：${reassignNumber.value}`
    reassigning.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
  refresh()
}

function claimResult(): void {
  try {
    const claim = claimPrintResult(claimProofId.value, operator.value)
    message.value = `已领取第 ${claim.number} 题结果（${claim.fileTitle}）`
    claimProofId.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
  refresh()
}

function verifyClaim(claim: PrintClaim) {
  return verifyPrintClaim(claim)
}

function claimLayout(): void {
  try {
    const task = claimLayoutTask({
      fileId: layoutFileId.value,
      questionId: layoutQuestionId.value,
      mode: layoutMode.value,
      operator: operator.value,
    })
    message.value = task.mode === 'correction'
      ? `已给原经手人 ${task.assignedTo} 派生更正核对任务，A 原位仍缺确认`
      : `已把第 ${task.questionNumber} 题作为独立题派生待排任务，承办人 ${task.assignedTo}`
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
  refresh()
}

function issue(): void {
  const latest = listProofs()
  if (!printableProofs(latest, issuePaper.value).length) {
    proofs.value = latest
    message.value = '当前试卷没有可签发考生校样'
    return
  }
  downloadPrintDocument(latest, issuePaper.value)
  message.value = '已下载考生校样'
}

function downloadReceipt(): void {
  const html = buildInternalReceiptDocument()
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'internal-receipt.html'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

// 手工登记校样：保留原有入口，与来件校样同表核对。
const manual = ref<ProofInput>({ paper: '', number: '', body: '', audience: '考生', note: '' })
function register(): void {
  try {
    const proof = registerProof(manual.value)
    refresh()
    issuePaper.value = proof.paper
    manual.value = { paper: '', number: '', body: '', audience: '考生', note: '' }
    message.value = '校样已登记'
  } catch (error) {
    message.value = error instanceof Error ? error.message : String(error)
  }
}

// 初始化试卷选择。
refresh()
</script>

<style scoped>
.proof-panel { margin: 18px 0; padding: 14px 16px; background: #fff; border: 1px solid var(--border); border-radius: 10px; }
.proof-panel h3 { margin: 0 0 10px; font-size: 15px; }
.receipt-group { margin: 12px 0 18px; }
.receipt-group h4 { margin: 0 0 6px; }
.hint { color: var(--muted); font-size: 12px; }
.source-note { display: block; color: var(--muted); font-size: 12px; }
.conflict { background: #fff8e6; }
.conflict-text { display: block; color: #b54708; font-size: 11px; }
</style>
