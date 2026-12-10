# RadishMind 当前推进焦点

更新时间：2026-12-08（收尾复核完成，下一次建议联验单 Agent 交付包冷恢复）

## 文档职责

本文只回答当前目标、下一动作、阻塞和停止线。产品范围见[产品范围与目标](radishmind-product-scope.md)，实现事实见[能力矩阵](radishmind-capability-matrix.md)与[功能专题](features/README.md)，阶段选择见[路线图](radishmind-roadmap.md)，历史证据见[周志](devlogs/README.md)。

正文默认中文，代码标识符、路径、配置键和状态锚点保留原文。

## 当前结论（默认读取到本节结束）

- 2026-11-14 已停用 Pencil。单 Agent 已确认的六幅稿继续用于阶段 1，新 UI 任务按[代表设计协作模型](features/user-workspace/radishmind-family-ui-productization-v1.md#代表设计协作模型)评审。

- **阶段 1 的正式 Web 单 Agent 技术交付已验收，当前停在真实单 Agent 价值复核的进入条件。** 阶段 0 四项退出条件已通过，正式采用冻结的 OpenHands SDK `1.59.0+radishmind.1` 作为固定 Go 单 Agent 的受限编码执行层。公开合同、范围与 A 级画板已获项目所有者确认。[阶段 0 结论](task-cards/development-task-probe-v1-plan.md#2026-11-25-sdk-接收确认与阶段-0-采用复评)
- [本机持久工作台](features/user-workspace/local-persistent-workbench-delivery-v1.md)继续作为交付基座。macOS 宿主机、`linux/arm64` 容器、OrbStack 仿真的 `linux/amd64` 容器与 Windows 11 ARM64 PowerShell 已有技术证据。原生 Linux x86-64 宿主仍待验收，独立用户试用按要求暂不安排。
- 成熟度保持**内部开发者预览**。本机交付、真实任务效果与按需共享 / 业务接入的顺序保持；跨版本回归审查仍为候选。真实模型试用继续暂停，固定响应执行需显式配置。

<a id="next-actions"></a>
<a id="接下来事项2026-11-05"></a>
<a id="接下来事项2026-10-31"></a>

<a id="接下来事项2026-11-12"></a>

<a id="接下来事项2026-11-18"></a>

<a id="接下来事项2026-11-19"></a>

<a id="接下来事项2026-11-21"></a>

<a id="接下来事项2026-11-25"></a>

## 接下来事项（2026-12-08）

**下一次本机验证建议。** 在 macOS 隔离目录复用既有固定响应联调夹具，用一个代表任务串起「显式保存交付包 → 停服冷备份 → 恢复至新目录 → 按原标识重读和导出」。核对恢复前后的包标识和包摘要，确认测试记录仍指向同一候选摘要，并用既有 `ParseExport` 验证 JSON。确认重读沿用原记录，执行配置需在恢复后显式选定。以一份备份和一个恢复目标为上限，通过后记录结果，可复现的断点才进入修复。需要服务或容器运行窗口时按既有规则确认。[工作台冷恢复](platform/local-persistent-workbench-operations-v1.md#冷备份升级和恢复) · [单 Agent 公开交付合同](contracts/development-task-delivery-v1.md)

**所有者选定的 Gateway 历史请求只读轨迹首批已交付。** 在原请求详情按顺序查看当次路由计划、主备尝试、回退依据与请求结果，明确旧记录和派发证据缺口。进一步扩展按实际审查需要确认。[历史轨迹首批](features/gateway/gateway-routing-decision-explanation-attempt-trace-v1.md#historical-request-trace)

受控开发的有限真实单 Agent 价值复核等待获准模型窗口。窗口恢复后，先用可信宿主的 `ConnectDevelopmentNativeHTTP` 核对一个精确提供方和模型的非流式工具往返、实报用量和派发前完整输入上界。资格核对通过后，确认真实任务接线，以现有合成三文件 Go 任务为首个样本，记录质量、干预、失败与成本，据此决定团队投入。[价值复核点](features/workflow/controlled-software-development-team/implementation-and-evaluation-plan-v1.md#single-agent-value-review)

日常开发在本机 macOS 完善工作台和单 Agent 功能，受限执行所需的 Docker 容器按任务使用。功能完善、准备正式发布并转入长期维护时，再集中开展 Linux / Windows 宿主兼容。届时在原生 Linux x86-64 宿主沿 `./start.sh workbench` 验证构建、初始化、Prompt / Workflow 固定响应与显式保存、运行中拒绝备份、停服、冷重启和新目录恢复。[工作台运行指南](platform/local-persistent-workbench-operations-v1.md#宿主机准备与启动)

开发只用本机 macOS，优先完成当前可做的功能。本机不再提供 Windows / Linux UTM 虚拟机，待相应机器到位后再做原生兼容验收。特殊验证可用 Docker，移动端可复用本机已有的 Android / iOS 模拟器。每轮先检查可用空间，结束或中止后清理本轮容器、测试卷、绑定挂载目录中的测试数据，以及模拟器里的测试应用、数据和临时文件。保留共享卷、宿主原文件和已有模拟器。

Windows 11 ARM64 的 `pwsh ./start.ps1 workbench` 已验证同一技术链和正式 Web 静态分发。修复了 SQLite 盘符 URI 导致的初始化失败。[Windows ARM64 验收记录](devlogs/2026-W50.md#windows-arm64-acceptance)

工作台已接入公开合同的 16 个路由，包括尝试事件分页、临时候选预览和显式保存。隔离测试覆盖断线重读、序号断档、撤权、终止未确认、快照缺失或过期、摘要变化、幂等保存与重启后精确重读。执行仍需显式配置。[公开 HTTP 合同](contracts/development-task-delivery-v1.md#公开-http-面)

授权的 `linux/arm64` 工作台验收已用 Chrome、冻结 SDK 和真实 Docker 贯通固定响应 Go 任务。已验证候选与同摘要的受保护测试证据、显式保存和 JSON 导出、运行中取消与资源回收，以及冷重启后按原标识重读。[阶段 1 验收记录](devlogs/2026-W49.md#2026-12-01-正式工作台固定响应与隔离运行验收)

已有原生 HTTP 固定上游技术条件、SDK 工具往返与联合任务证据保持，只有候选 / 配置变化或相关失败触发复验。真实厂商资格、完整输入计量和费用窗口仍未验收，真实模型暂停、通道默认关闭。

[来源裁决](features/workflow/controlled-software-development-team/framework-and-gateway-integration-v1.md#closeout-decision)分别标清实际使用 / 交付依据、既定来源要求、额外复现研究；不是把全部未知自动叠成同一门槛，也不自动豁免已接受要求。下一批须明确投入上限、复核点和结束决定；路径不成立就改选或等待，不维护多个候选，不继续派生来源链或通用构建体系。

阶段 1 只用固定三文件 Go、单模型串行工具、一次尝试、受保护测试和显式保存；通用 Git、任意命令 / 依赖、团队 / 群聊返修、额外数据库 / 平台、完整路由解释 / 回放与自动合入后置。运行详情仅交付合同必需且可追溯的信息；未知值和未确认终止不得伪装为成功。

本机工作台已补齐仿真 `linux/amd64` 容器的固定响应、冷重启和新目录恢复证据。原生 Linux x86-64 宿主仍待验收，独立用户首次与持续使用按所有者要求暂缓。[AMD64 验收记录](devlogs/2026-W49.md#2026-12-01-linuxamd64-工作台技术验收)

## 阶段顺位与进入条件

| 顺位 | 目标 | 完成或进入条件 |
| --- | --- | --- |
| 下一次本机验证建议 | 单 Agent 已保存交付包冷恢复 | 同一份合成交付包经新目录恢复后精确重读，核对候选、测试证据和导出 |
| 已交付 | Gateway 历史请求只读轨迹首批 | 现有详情可逐步查看已记录的 v3 计划、尝试、回退依据和结果 |
| 下一受控开发阶段，待模型窗口 | 真实单 Agent 价值复核 | 恢复获准模型窗口，核对精确模型资格和完整输入上界，再记录有限任务的质量、干预、失败与成本 |
| 发布准备期兼容性验收 | 原生 Linux x86-64 本机工作台 | 进入发布准备期后在目标宿主上，验证固定响应运行、显式保存、冷重启与新目录恢复 |
| 已完成技术验收 | Windows 11 ARM64 PowerShell 本机工作台 | 固定响应、显式保存、并发备份拒绝、冷重启与新目录恢复已验证 |
| 交付待办，暂缓 | 本机持久工作台独立使用 | 后续按指南验证独立用户首次与持续使用 |
| 已完成 | 受控软件开发团队阶段 0 | 四项退出条件复评通过，冻结 SDK 在已确认的范围正式采用 |
| 已完成 | 阶段 1 单 Agent 隔离开发交付 | 固定响应技术出口已通过正式工作台验收，覆盖确认、运行中取消、审阅、保存、导出和冷重启重读 |
| 后续团队与完整比较 | 固定团队及阶段 4 效果比较 | 单 Agent 价值复核支持继续投入并确认团队范围后才推进；完整比较沿原可比基线 |
| 按需求选择 | 团队共享或业务接入 | 实际用户 / 环境 / 负责人或上层挂载点明确；选一个目标交付，不同时铺开 |
| 候选 | 跨版本回归审查等增强 | 有持续使用证据，能说明现有手工路径的具体阻塞与收益 |

外部条件提前齐备时可以明确重排下一窗口；不自动并行开多条主线。真实故障与安全问题优先处理，具体条件见[路线图](radishmind-roadmap.md#后续开发方向2026-10-26)。

开发运行详情扩展、基于完整事件源的回放和策略优化留待具体需求。应用观测仍为 `no_entry`。[Gateway 功能专题](features/gateway/gateway-routing-decision-explanation-attempt-trace-v1.md#历史轨迹回放与使用边界)

## 已完成范围与剩余边界

- 邀请治理、中英国际化、定时回归、Workflow 模板与 Action Safety 保持关闭；工程 R2 至 R6、身份策略首个切片与既有双数据库回归不派生续批。实现事实从[功能入口](features/README.md)追溯。
- 2026-10-15 RAG 晋级列表失败已修复并完成本地复验；2026-10-21 Prompt / Workflow 编辑与恢复、10 月 26 日首次使用指引及悬停修正均保持完成。分窗口证据见 [W42](devlogs/2026-W42.md)、[W43](devlogs/2026-W43.md)、[W44](devlogs/2026-W44.md)，不合称全站或真实用户验收。
- 本地控制台保持 `local usable / read-only close`，不再默认继续补同类只读 console 小切片；production secret backend、process supervisor、部署环境隔离和 console production packaging 仍为 `not_satisfied`。正式 Web 的本机交付不默认扩展旧 Console 或授予生产能力。
- 现有评测比较运行元数据；同计划版本批次配对不等于跨版本审查，也不判断答案质量。结果正文按 Session / Result Artifact 的既有显式保留规则处理。

## 保持关闭的边界

- 邀请不发送邮件、不搜索目录，不邀请 `workspace_admin`；邀请码不直接授予权限，认领仍由既有身份 / 成员 / 角色负责模块原子处理。
- 真实 Radish OIDC 联调保持 `real_radish_integration_deferred`。本地会话、开发身份头、签名测试成员断言和回环地址签发方不能作为生产授权证据。
- 生产密钥后端、生产认证、生产 API 密钥 / 配额 / 计费、真实模型提供方故障回退、生产工作进程、进程监管和生产交付继续未满足准入条件。
- 通用自治智能体循环、无限制工具、写方法工具、业务写回、自动确认提交、自动发布、重试 / 重放扩围继续关闭。Action Safety 不开放 `write_allowed_by_policy`。工作台的开发任务执行限于显式配置的固定三文件 Go 单 Agent 档案。通用仓库、真实模型、团队协同和旧 Agent / Copilot 的通用执行权限仍关闭。
- [应用运行观测与用量归因](features/user-workspace/application-operations-observability-usage-attribution-v1.md)后续仍为 `no_entry`：没有首分页窗口阻塞真实任务的证据时，不创建服务端汇总、跨存储库关联查询或计费账本。
- 普通 UI、文案、布局和只读证据整理复用既有测试与门禁；不恢复准入 / 审查 / 刷新历史尾链，不因专题关闭派生新任务卡或检查器。
- 未明确授权不启动常驻服务、Docker、真实模型长跑、模型或数据下载、生图后端、发布部署；不跨外部项目工作区写入。
- API key、token、DSN、一次性凭据、未经脱敏的真实敏感输入和模型提供方原始错误不得进入公开日志、URL 或已提交资产。

## 读取与验证

历史索引：[R6 文档与检查器收敛](platform/engineering-health-productization-remediation-v1.md#r6文档checker-与资产收敛)、[用户工作区应用目录与生命周期（开发/测试态）v1](features/user-workspace/application-catalog-lifecycle-dev-test-v1.md)保持关闭，不提供执行顺位。

1. 先读本文件与当前交付专题；架构、身份、存储和使用指南只按任务需要读取。历史任务卡与周志用于追溯，不决定排期。
2. 日常验证使用 `./scripts/check-repo.sh --fast`，Windows 使用 `pwsh ./scripts/check-repo.ps1 -Fast`；变更真相源、阶段或治理口径时补跑全量检查。
3. 依赖准备、服务、模型与外部操作按[协作规则](agent-collaboration.md)落实范围；不因文档规划自动执行。
