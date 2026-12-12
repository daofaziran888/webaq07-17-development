# 试卷审校编辑台

编辑试卷题目，标注审校意见与修改痕迹，保存后可按版本对比审校过程。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 题目编辑 | `question` | 题目编辑 | 题目标题、题目正文、试卷编号 |
| 选项编排 | `option` | 选项编排 | 题目编号、选项编号、选项内容 |
| 答案设置 | `answer` | 答案设置 | 题目编号、正确答案、评分规则 |
| 审校意见 | `correction` | 审校意见 | 题目编号、意见类型、意见内容 |
| 知识点标注 | `knowledge` | 知识点标注 | 题目编号、知识点名称、认知层次 |
| 难度等级 | `difficulty` | 难度等级 | 题目编号、预估难度、区分度指标 |
| 试卷组合 | `paper` | 试卷组合 | 试卷编号、组卷方案、总分值 |
| 修改痕迹 | `trace` | 修改痕迹 | 题目编号、修改前文本、修改后文本 |
| 题目来源 | `origin` | 题目来源 | 题目编号、来源年份、原始出处 |
| 复核记录 | `review` | 复核记录 | 题目编号、复核结论、复核日期 |
| 题型分类 | `type` | 题型分类 | 分类名称、答题方式、计分规则 |
| 版面排布 | `layout` | 版面排布 | 试卷编号、题目顺序、页面对应 |
| 密封信息 | `seal` | 密封信息 | 试卷编号、密级标签、启用时间 |
| 印制登记 | `print` | 印制登记 | 试卷编号、印刷数量、领用单位 |
| 回收记录 | `recall` | 回收记录 | 试卷编号、回收数量、销毁日期 |
| 审校交接 | `handover` | 审校交接 | 试卷编号、交出审校员、接手审校员 |
| 统计报表 | `report` | 统计报表 | 试卷编号、审校通过率、平均难度 |
| 质量稽核 | `audit` | 质量稽核 | 试卷编号、稽核结论、稽核日期 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `exam-proof-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 印制校样与构建交付

在「印制校样」登记试卷号、题号、正文和用途。校样预览保留段落、强调和列表，按题准印或退回。选择签发试卷后，下载的考生校样只包含该卷用途为考生且已准印的题目，内部备注保留在本地工作台。

### 题目来源交接文件导入

「印制校样」可从题库来件导入校样。来件为 JSON，字段示例见
`frontend/fixtures/source-qinghe-a.json`（来件 A）与
`frontend/fixtures/source-linxi-b.json`（来件 B）：

```jsonc
{
  "fileId": "SRC-YUNXI-A",
  "title": "云溪合成学校题库来件 A（教务处）",
  "school": "云溪合成学校",
  "paper": "YH-2026-01",
  "receivedAt": "2026-11-02",
  "sourceNote": "整份来件的来源说明",
  "questions": [
    { "id": "A-3", "number": "3", "body": "<p>…</p>", "sourceNote": "逐题来源说明" }
  ],
  "handoffSlip": {
    "slipNumber": "SLIP-YH-3", "questionNumber": "3",
    "signedBy": "周排版", "taskRef": "A-3"
  }
}
```

- 导入后逐题保留来件编号、来件题号与来源说明；可印正文支持段落、强调与有序/无序列表。
- 同一来件重复导入以「来件编号 + 来件题目标识 + 目标试卷」识别同一道题，只恢复该来件
  自己的待办，已准印题不被覆盖。
- 两份来件把不同试题编成同一试卷的同一题号时，后导入题标出撞号；复核人须先「改派题号」
  才能准印，不会无提示地把另一份来件的编号套用到已准印页上。
- 校对定位用的段落标签（`¶1` 等）、来源说明与内部备注只出现在「内部回单」，考生签发件
  不含这些内部信息。
- 复核人核定后，印务窗口可逐题领取该核定结果，领取记录锁定来源与正文摘要，并可回核仍
  对应实际核定的题目。

### 从原来件实际承接同号更正

「排版派工」按来件题领取实际排版任务。两种方式都不会把新来件正文塞进已排版的原位题：

- **同号更正（纸单补证）**：来件随附的交接纸单若能核实原位的排版任务，给原经手人派生
  一笔「待核对」的更正核对任务，原位状态显示「缺确认」。
- **独立题待排**：把来件题另立为「待排版」任务，原任务仍由原经手人办理，原位保持「已排版」。

验收可用两份合成学校来件依次导入，核对预览、内部回单、考生签发件，在印务窗口领取已核定
题，再对未核定来件走一次领排。`npm test` 含对应验收用例（jsdom）。

维护人员在 `frontend` 目录执行 `INTERNAL_DEBUG=1 npm run build`，然后执行 `npm run publish-proof -- EDITION-01` 生成一次印次交付。部署只使用 `proof-releases/EDITION-01/public`。同一印次的 `private` 保存构建调试资料和签发回执，应留在维护端。已签发印次目录不会被同名指令覆盖。维护人员可以执行 `npm run locate-proof -- proof-releases/EDITION-01 assets/<脚本名>.js <行号> <列号>`，按签发回执核对脚本和调试资料并定位源码。
