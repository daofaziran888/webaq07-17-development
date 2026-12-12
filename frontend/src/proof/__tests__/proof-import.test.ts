// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import sourceA from '../../../fixtures/source-qinghe-a.json'
import sourceB from '../../../fixtures/source-linxi-b.json'

import { paragraphLocators, proofHTML } from '@/proof/content'
import {
  assignProofNumber,
  importSourceFile,
  listProofs,
  listSourceRecords,
  markProof,
  registerProof,
} from '@/proof/records'
import { buildInternalReceipt, buildInternalReceiptDocument } from '@/proof/receipt'
import { buildPrintDocument, printableProofs } from '@/proof/printing'
import {
  claimLayoutTask,
  claimPrintResult,
  claimableResults,
  listLayoutTasks,
  listPrintClaims,
  originalPositions,
  verifyHandoffSlip,
  verifyPrintClaim,
} from '@/proof/dispatch'

function reset(): void {
  window.localStorage.clear()
}

function byFile(fileId: string) {
  return listProofs().filter((proof) => proof.source?.fileId === fileId)
}

describe('题库来件导入校样', () => {
  beforeEach(reset)

  it('导入 A 来件后逐题保留来件题号、来源说明与可印格式', () => {
    const result = importSourceFile(JSON.stringify(sourceA))
    expect(result.created).toHaveLength(2)
    expect(result.conflicts).toHaveLength(0)
    const proofs = byFile('SRC-YUNXI-A')
    expect(proofs.map((proof) => proof.number)).toEqual(['3', '4'])
    expect(proofs.every((proof) => proof.origin === '来件')).toBe(true)
    expect(proofs[0].source?.sourceNote).toContain('读书节')
    expect(proofs[0].paper).toBe('YH-2026-01')
  })

  it('预览保留段落、强调和有序列表', () => {
    importSourceFile(sourceA)
    const body = byFile('SRC-YUNXI-A')[0].body
    const html = proofHTML(body)
    expect(html).toContain('<p>')
    expect(html).toContain('<strong>')
    expect(html).toContain('<em>')
    expect(html).toContain('<ol>')
    expect(html).toContain('<li>')
  })

  it('内部回单给出段落定位标签与来源，考生签发件没有这些内部信息', () => {
    importSourceFile(sourceA)
    const proof = byFile('SRC-YUNXI-A')[0]
    markProof(proof.id, '准印', '复核人甲')

    const receipt = buildInternalReceipt('YH-2026-01')
    const group = receipt.groups.find((item) => item.fileId === 'SRC-YUNXI-A')!
    expect(group.questions[0].locators).toContain('¶1')
    expect(group.school).toContain('云溪合成学校')
    expect(group.sourceNote).toContain('教务处题库第 3 版来件')
    expect(buildInternalReceiptDocument('YH-2026-01')).toContain('¶1')

    const issued = buildPrintDocument(listProofs(), 'YH-2026-01')
    expect(issued).toContain('<strong>')
    expect(issued).toContain('<ol>')
    expect(issued).not.toContain('¶1')
    expect(issued).not.toContain('选用自校刊')
    expect(issued).not.toContain('教务处题库第 3 版来件')
    expect(issued).not.toContain('读书节命题材料')
    expect(issued).not.toMatch(/来件/)
  })

  it('只在内部回单中出现的段落标签，考生件只含准印考生题', () => {
    importSourceFile(sourceA)
    const proofs = byFile('SRC-YUNXI-A')
    const locators = paragraphLocators(proofs[0].body)
    expect(locators.length).toBeGreaterThan(1)
    expect(printableProofs(listProofs(), 'YH-2026-01')).toHaveLength(0)
    markProof(proofs[0].id, '准印')
    expect(printableProofs(listProofs(), 'YH-2026-01')).toHaveLength(1)
  })
})

describe('两份来件同号与重导', () => {
  beforeEach(reset)

  it('B 来件第 3 题撞上 A 已准印第 3 题时提示撞号，不无提示套用题号', () => {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    markProof(a3.id, '准印', '复核人甲')

    const result = importSourceFile(sourceB)
    expect(result.conflicts).toHaveLength(1)
    const b3 = result.conflicts[0]
    expect(b3.number).toBe('3')
    expect(b3.numberConflict).toBe(true)
    expect(b3.conflictWith?.fileId).toBe('SRC-YUNXI-A')
    expect(b3.conflictWith?.questionNumber).toBe('3')
    // A 的准印正文不被替换
    const a3After = listProofs().find((proof) => proof.id === a3.id)!
    expect(a3After.status).toBe('准印')
    expect(a3After.body).toContain('云溪合成学校的读书节')
    expect(a3After.paper).toBe('YH-2026-01')
  })

  it('未经改派不能把 B 第 3 题准印到 A 的题号上', () => {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    markProof(a3.id, '准印')
    const b3 = importSourceFile(sourceB).conflicts[0]
    expect(() => markProof(b3.id, '准印')).toThrow(/已由/)
    expect(listProofs().find((proof) => proof.id === b3.id)!.status).toBe('待校')
  })

  it('复核人改派题号后，B 可以独立准印，A 仍保留原号原正文', () => {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    markProof(a3.id, '准印')
    const b3 = importSourceFile(sourceB).conflicts[0]
    assignProofNumber(b3.id, '3B')
    markProof(b3.id, '准印')
    const proofs = listProofs()
    expect(proofs.find((proof) => proof.id === b3.id)!.number).toBe('3B')
    expect(proofs.find((proof) => proof.id === a3.id)!.number).toBe('3')
    expect(proofs.find((proof) => proof.id === a3.id)!.body).toContain('云溪合成学校的读书节')
  })

  it('重导已核定来件只恢复自己的待办，另一份来件的准印页不受影响', () => {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    markProof(a3.id, '准印')
    const b = importSourceFile(sourceB)
    const b3 = b.conflicts[0]
    assignProofNumber(b3.id, '3B')
    markProof(b3.id, '退回')

    const again = importSourceFile(sourceB)
    expect(again.restored).toHaveLength(2)
    expect(again.skipped).toHaveLength(0)
    const b3After = listProofs().find((proof) => proof.id === b3.id)!
    expect(b3After.status).toBe('待校')
    expect(b3After.number).toBe('3B')
    const a3After = listProofs().find((proof) => proof.id === a3.id)!
    expect(a3After.status).toBe('准印')
    expect(a3After.number).toBe('3')
  })

  it('重导同一来件不会重复建题，只恢复未定稿的待办', () => {
    importSourceFile(sourceA)
    const again = importSourceFile(sourceA)
    expect(again.created).toHaveLength(0)
    expect(again.restored).toHaveLength(2)
    expect(byFile('SRC-YUNXI-A')).toHaveLength(2)
    expect(listSourceRecords()).toHaveLength(1)

    const a3 = byFile('SRC-YUNXI-A')[0]
    markProof(a3.id, '准印')
    const third = importSourceFile(sourceA)
    expect(third.skipped).toHaveLength(1)
    expect(third.restored).toHaveLength(1)
  })
})

describe('印务窗口领取独立结果', () => {
  beforeEach(reset)

  it('核定 A 第 3 题后印务窗口有独立结果可领，领取后可回核', () => {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    expect(claimableResults('YH-2026-01')).toHaveLength(0)
    markProof(a3.id, '准印', '复核人甲')
    const claimable = claimableResults('YH-2026-01')
    expect(claimable).toHaveLength(1)
    expect(claimable[0].id).toBe(a3.id)

    const claim = claimPrintResult(a3.id, '印务员乙')
    expect(claim.number).toBe('3')
    expect(claim.fileId).toBe('SRC-YUNXI-A')
    expect(listPrintClaims()).toHaveLength(1)
    expect(verifyPrintClaim(claim)).toEqual({ ok: true, reason: '与核定题一致' })
  })

  it('未核定题不能领取', () => {
    importSourceFile(sourceA)
    const a4 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '4')!
    expect(() => claimPrintResult(a4.id, '印务员乙')).toThrow(/准印/)
  })

  it('两份来件都是同一试卷时，改派后的 B 与 A 各自出件、各自检查正文', () => {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    markProof(a3.id, '准印')
    const bImport = importSourceFile(sourceB)
    const b3 = bImport.conflicts[0]
    assignProofNumber(b3.id, '3B')
    markProof(b3.id, '准印')

    const issued = buildPrintDocument(listProofs(), 'YH-2026-01')
    // A 原题的准印页正文保持 A 来件的内容
    const a3After = listProofs().find((proof) => proof.id === a3.id)!
    expect(a3After.body).toContain('云溪合成学校的读书节')
    expect(a3After.body).not.toContain('教研组提供的第 3 题')
    // B 以独立题号进入同一签发件，正文来自 B
    const b3After = listProofs().find((proof) => proof.id === b3.id)!
    expect(b3After.body).toContain('教研组提供的第 3 题')
    expect(issued).toContain('云溪合成学校的读书节')
    expect(issued).toContain('教研组提供的第 3 题')
    expect(issued).toContain('第 3 题')
    expect(issued).toContain('第 3B 题')

    const claims = [
      claimPrintResult(a3.id, '印务员乙'),
      claimPrintResult(b3.id, '印务员乙'),
    ]
    expect(claims.map((claim) => claim.fileId).sort()).toEqual(['SRC-YUNXI-A', 'SRC-YUNXI-B'])
    expect(claims.every((claim) => verifyPrintClaim(claim).ok)).toBe(true)
  })

  it('两份来件分属不同试卷时，出件互不串卷', () => {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    markProof(a3.id, '准印')
    importSourceFile(sourceB, { paper: 'YH-2026-02' })
    const b3 = listProofs().find((proof) => proof.source?.fileId === 'SRC-YUNXI-B' && proof.number === '3')!
    expect(b3.paper).toBe('YH-2026-02')
    expect(b3.numberConflict).toBe(false)
    markProof(b3.id, '准印')

    const issuedA = buildPrintDocument(listProofs(), 'YH-2026-01')
    const issuedB = buildPrintDocument(listProofs(), 'YH-2026-02')
    expect(issuedA).toContain('云溪合成学校的读书节')
    expect(issuedA).not.toContain('教研组提供的第 3 题')
    expect(issuedB).toContain('教研组提供的第 3 题')
    expect(issuedB).not.toContain('云溪合成学校的读书节')
    expect(verifyPrintClaim(claimPrintResult(b3.id, '印务员乙')).ok).toBe(true)
  })
})

describe('从原来件实际承接同号更正', () => {
  beforeEach(reset)

  function seedApprovedA() {
    importSourceFile(sourceA)
    const a3 = byFile('SRC-YUNXI-A').find((proof) => proof.number === '3')!
    markProof(a3.id, '准印', '复核人甲')
    return a3
  }

  it('纸单可补证 A 原位：给原经手人一笔更正核对任务，A 正文不变', () => {
    const a3 = seedApprovedA()
    importSourceFile(sourceB)
    const b3 = listProofs().find((proof) => proof.source?.fileId === 'SRC-YUNXI-B' && proof.number === '3')!

    const check = verifyHandoffSlip('SRC-YUNXI-B', 'YH-2026-01', '3')
    expect(check.usable).toBe(true)
    expect(check.originalHandler).toBe('周排版')

    const task = claimLayoutTask({
      fileId: 'SRC-YUNXI-B',
      questionId: b3.source!.questionId,
      paper: 'YH-2026-01',
      mode: 'correction',
      operator: '排版员丙',
    })
    expect(task.mode).toBe('correction')
    expect(task.status).toBe('待核对')
    expect(task.assignedTo).toBe('周排版')
    expect(task.evidence?.slipNumber).toBe('SLIP-YH-3-R1')
    expect(task.evidence?.verified).toBe(true)
    // A 已排版题正文不变
    const a3After = listProofs().find((proof) => proof.id === a3.id)!
    expect(a3After.body).toContain('云溪合成学校的读书节')
    expect(a3After.body).not.toContain('教研组提供的第 3 题')
    // A 原位缺确认
    const position = originalPositions().find((item) => item.proofId === a3.id)!
    expect(position.state).toBe('缺确认')

    const receipt = buildInternalReceipt()
    expect(receipt.tasks[0].mode).toContain('同号更正')
    expect(receipt.originals.find((item) => item.fileId === 'SRC-YUNXI-A' && item.number === '3')?.state).toBe('缺确认')
  })

  it('把 B 当作独立题：A 原任务不变，B 另立待排任务', () => {
    const a3 = seedApprovedA()
    importSourceFile(sourceB)
    const b3 = listProofs().find((proof) => proof.source?.fileId === 'SRC-YUNXI-B' && proof.number === '3')!
    const task = claimLayoutTask({
      fileId: 'SRC-YUNXI-B',
      questionId: b3.source!.questionId,
      paper: 'YH-2026-01',
      mode: 'independent',
      operator: '排版员丁',
    })
    expect(task.mode).toBe('independent')
    expect(task.status).toBe('待排版')
    expect(task.assignedTo).toBe('排版员丁')
    expect(task.originalProofId).toBeNull()

    const a3After = listProofs().find((proof) => proof.id === a3.id)!
    expect(a3After.status).toBe('准印')
    expect(a3After.body).toContain('云溪合成学校的读书节')
    expect(originalPositions().find((item) => item.proofId === a3.id)!.state).toBe('已排版')
    // B 正文没有塞进 A 已排版的题
    expect(a3After.body).not.toContain('教研组提供的第 3 题')
  })

  it('重复领取同一来件题不会重复派工', () => {
    seedApprovedA()
    importSourceFile(sourceB)
    const b3 = listProofs().find((proof) => proof.source?.fileId === 'SRC-YUNXI-B' && proof.number === '3')!
    const first = claimLayoutTask({ fileId: 'SRC-YUNXI-B', questionId: b3.source!.questionId, paper: 'YH-2026-01', mode: 'independent', operator: '排版员丁' })
    const second = claimLayoutTask({ fileId: 'SRC-YUNXI-B', questionId: b3.source!.questionId, paper: 'YH-2026-01', mode: 'independent', operator: '排版员丁' })
    expect(second.id).toBe(first.id)
    expect(listLayoutTasks()).toHaveLength(1)
  })

  it('纸单题号不符时不能作为 A 原位补证', () => {
    seedApprovedA()
    importSourceFile(sourceB)
    const b5 = listProofs().find((proof) => proof.source?.fileId === 'SRC-YUNXI-B' && proof.number === '5')!
    expect(() => claimLayoutTask({
      fileId: 'SRC-YUNXI-B',
      questionId: b5.source!.questionId,
      paper: 'YH-2026-01',
      mode: 'correction',
      operator: '排版员丙',
    })).toThrow(/不符/)
  })

  it('未导入的来件不能凭空领排', () => {
    seedApprovedA()
    expect(() => claimLayoutTask({
      fileId: 'SRC-YUNXI-B',
      questionId: 'B-3',
      mode: 'independent',
      operator: '排版员丁',
    })).toThrow(/先从原来件导入/)
  })
})

describe('手工登记校样兼容', () => {
  beforeEach(reset)

  it('手工登记的校样照常准印与签发，不影响来件溯源', () => {
    const proof = registerProof({
      paper: 'MANUAL-01',
      number: '1',
      body: '<p>手工题面</p>',
      audience: '考生',
      note: '手工备注',
    })
    expect(proof.origin).toBe('手工')
    markProof(proof.id, '准印')
    const issued = buildPrintDocument(listProofs(), 'MANUAL-01')
    expect(issued).toContain('手工题面')
    expect(issued).not.toContain('手工备注')
  })
})
