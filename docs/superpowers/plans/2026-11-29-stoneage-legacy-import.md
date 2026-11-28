# 石器网页助手旧脚本导入 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Track RED/GREEN and task review in the ledger.

**Goal:** 让用户手里的可核验旧脚本能被本服识别、说明和逐步执行，复用已有网页动作，保留原文的行号与失败反馈。

**Architecture:** 导入识别与运行分开。旧 ASSA 裸命令先形成保留物理行号的指令，只有已确认的语义才映射为原生动作。复杂脚本共用当前会话、战斗和任务条件，不调用其他电脑或程序。

**Tech Stack:** TypeScript、Node 原生测试、当前任务运行器、原生地图/角色状态。

**Spec:** [PRD v1.1](../specs/2026-11-29-stoneage-web-assistant-design.md)

## Global Constraints

- Web runtime only uses this deployment, guest role and existing actions. File contents never run as browser JavaScript or send URLs. Incomplete files may be examined with a clear diagnostic, but execute only after supported parameters and control flow are validated.
- Keep SaSH subset and existing buttons working. Preserve physical source line numbers, original encodings, and bounds; mistakes before launch issue no character actions.
- Assess real ASSA sample counts but ship small original test fixtures only. For ambiguous opcode semantics or unreadable formats, record checked evidence and carry on with supported features.
- `node --test client/test/*.test.ts` is the baseline, with separate browser acceptance at task execution.

## Review Focus

- Embedded comment and punctuation do not silently change logical locations by dropping lines. A malformed encoding or token is distinguishable from a missing opcode.
- Unknown opcodes are reported with original line numbers. Static parsing by itself cannot enable execution.
- Relative target semantics are verified in the second phase against actual scripts and sample references. No speculative jump runtime or unbounded loops.

### Task 1: 真实 ASSA 文本格式、指令识别与行号

**Files:** Create `client/src/quest-assa.ts` and `client/test/quest-assa.test.ts` only.

**Interfaces:** `scanAssaScript(text: string): AssaScanResult` returns typed physical-line instructions and syntax/unknown-command diagnostics. `decodeAssaText(bytes: Uint8Array, encoding?: 'utf-8' | 'gb18030' | 'big5')` uses built-in browser decoding. Return exact documentation and tests of encoding selection, including user choice when legacy encodings cannot be inferred reliably.

- [ ] Verify first failures for common legacy CRLF/whitespace, uppercase names, quoting, actual conditional and wait comma columns, `label`/relative-jump tokens and diagnostics for malformed/unsupported lines. Exercise bounded large real scripts without shipping their contents.
- [ ] Build static parser/scan and compatibility summary. Document difference between recognized grammar, unsupported or ambiguous semantics, and executable subset. This phase does not replace native script loader.
- [ ] Run focused and complete client suites, statically probe all six locally cached samples, report file and opcode coverage (escrow raw files only in supplied cache), submit only owned files.

### Task 2: 用本服动作运行有语义证据的导入脚本

**Files:** `client/src/quest-runner.ts` / `quest-panel.ts` and matching focused tests after Foundation Task 4. Include lookup and guarded script step handling diagnosed by Task 1.

- [ ] Analyze wait, `ifitem`, label and relative-jump behavior with original docs/samples and tests; use existing native movement/interaction/click, Bag and Quest fields. Never assume identical maps or reward definitions across servers. Bounds and cancellation for loops; check native transition and final result.
- [ ] Keep supported ASSA decoding, unsupported instructions and line numbers in development tooling for adapting the package. Validate an ordinary-character route and result in a separate browser test. Count parsed, executable and in-game-completed separately.
- [ ] Continue additional SaSH/STW and battle/resources interactions as evidence supports, preserving one runner and no external traffic.

### Task 3: 本服预装任务库和一级入口

**Files:** `client/index.html`、`client/src/assistant.ts`、`client/src/main.ts`、`client/src/quest-panel.ts`、具体任务模块、路线服务与对应测试。

- [ ] 独立「任务」页可直接点击已验收任务，展示奖励、前置、当前进度和停止入口。测试桌面和窄屏，百科与任务页调用同一实例。玩家流程不出现文件选择。
- [ ] 从 99ds 8.0 包的文本和候选任务清单分别校对入口、条件、交付以及奖励。优先适配本服匹配的完整路线。继续调查其他包以覆盖 8.0 等已知缺项。
- [ ] 每条任务在普通角色独立存档用原生动作走完，核对奖励、完成状态与重登。只把通过验收的路线加入可执行清单。全部候选的适配状态保留在开发记录。
- [ ] 打包并发布离线版本，从局域网核对页面和实际入口。
