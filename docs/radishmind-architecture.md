# RadishMind 系统架构

更新时间：2026-12-08

## 架构职责

按模块浏览归属、上下游、交付阶段与验收依据，见[交互式架构与进度图](architecture/architecture-map.html)。

本文描述当前进程、模块、请求流与数据归属，并区分实现事实、逻辑职责和后续收敛方向。能力成熟度见[能力矩阵](radishmind-capability-matrix.md)，执行顺位见[当前推进焦点](radishmind-current-focus.md)，功能细节见[功能设计入口](features/README.md)。

RadishMind 是 AI 工具、工作流、模型网关和 Copilot 集成平台，不是上层业务真相源。RadishMind 本地账户、角色与工作区成员关系是平台内部真相；Radish 自身身份、组织成员关系和业务数据仍由 Radish 负责。

## 本机交付目标与架构约束

[本机持久工作台交付](features/user-workspace/local-persistent-workbench-delivery-v1.md)已按确认范围实现统一配置、Web 接线和数据生命周期。macOS 宿主机浏览器、`linux/arm64` 容器、OrbStack 仿真的 `linux/amd64` 容器和 Windows 11 ARM64 PowerShell 均已有固定响应技术证据。原生 Linux x86-64 宿主和 Windows 浏览器交互安排在发布准备期验收，独立用户试用和真实模型效果验证暂缓。工作台组合正式 Web、Go Platform、Python Runtime、本地 Session 和共享 SQLite，既有 PostgreSQL 开发测试能力继续可用。

由现有 Go 服务提供正式 Web 静态资源、严格的公开运行时配置和既有 API，形成单一浏览器来源；Python 仍为受控工作进程。宿主机与一个工作台容器共用运行档，默认只公开回环地址 `4100`，不增加 Node、反向代理、Auth 或数据库服务。首次初始化、日常启动、显式升级及冷备份恢复分开，复用已有 SQLite 迁移和身份 bootstrap，不复制领域实现。实现落点为 `internal/workbench`、平台 `workbench` 子命令及 Web `src/runtime/workbenchConfiguration.ts`；SQLite 迁移集合统一由 `migrations/sqlite` 导出，领域 SQL 不变。恢复副本在目标目录锁内完成文件校验和数据库复验后，才发布到工作台读取的路径。Session / Run / Result Artifact 保持各自数据职责，重启读取不自动恢复执行或重放；开发身份头不用于共享网络认证。本机交付不授予生产能力，也不以全量拆包或通用协议重写为前提。[工作台指南](platform/local-persistent-workbench-operations-v1.md)

## 当前进程与代码映射

| 组件 | 当前落点 | 职责与边界 |
| --- | --- | --- |
| 产品 Web | `apps/radishmind-web/` | React + Vite + TypeScript；应用、Workflow、Gateway 和管理端用户流程 |
| 本地运维 Console | `apps/radishmind-console/` | 平台发现、诊断与只读证据；不代替正式产品 Web |
| Go 平台服务 | `services/platform/` | HTTP、身份与权限、领域编排、持久化、配额、路由、运行与审计 |
| 工作区策略 | `services/platform/internal/workspacepolicy/` | 标准库依赖的权限目录、版本化内建角色、固定摘要与独立策略测试，v3 含 `workspace_developer`。由 HTTP、身份服务和既有仓储直接消费 |
| 桥接层 | `services/platform/internal/bridge/` | 默认四个受控 Python 标准输入输出工作进程；健康握手、有界排队、取消、超时、崩溃重建、优雅关闭和请求隔离 |
| Python 网关与运行时 | `services/gateway/`、`services/runtime/` | 规范请求分发、提供方适配、模型推理、规则与响应构建；`process_per_request` 保留显式回滚 |
| 契约 | `contracts/`、`contracts/typescript/` | 规范 schema、产品资源协议和跨语言消费合同 |
| 评测与实验 | `datasets/`、`scripts/eval/`、`training/` | 固定任务、候选记录、离线回归与模型路线证据 |

当前大量领域、存储与执行逻辑仍在 `services/platform/internal/httpapi/` 同包，产品工作区状态也部分集中在 `App.tsx` 和 `features/control-plane-read/`。下文的逻辑职责不表示已经完成 Go 包拆分、前端目录迁移或独立服务部署。

Web 国际化沿现有页面边界按需加载资源。主壳的应用 / 定义详情、状态示例与概览由 `workflowReadEvidencePanels.tsx` 承接，场景审查由 `workflowScenarioEvidencePanel.tsx` 承接，均从 `src/app/App.tsx` 延迟挂载。固定解释使用稳定消息键与参数，渲染时按界面语言翻译；语言偏好不进入业务请求或替代服务端状态，用户原文和协议值保持。该拆分用于保持既有构建预算，不表示整个工作区状态已完成拆分。范围与验收见[国际化专题](features/web-internationalization-zh-en-v1.md)。

Prompt 应用调用在 Python 运行时中由 `prompt_application_inference.py` 解包 Go 已渲染的有序消息，并将答案原文封装回既有规范响应；Go 继续负责精确运行权限、输出契约和结果保存。该适配不是新进程或公开协议，具体边界见[Prompt 提供方适配](features/user-workspace/prompt-application-template-version-review-controlled-invocation-dev-test-v1.md#真实-provider-的消息与输出适配)。

## 四个产品面与逻辑职责

- `User Workspace`：应用、草案、运行、结果和评测的用户入口；页面消费领域状态，不复制服务端授权或发布资格。
- `Admin Control Plane`：账户、租户、工作区成员、角色、API 密钥、提供方档案、路由、配额、价格策略和运行审计；配置与执行保持明确交接。
- `Model Gateway / API Distribution`：北向协议翻译、模型发现、请求准入、提供方调用和脱敏请求历史；不用兼容协议建立第二套业务真相。
- `Workflow / Agent Runtime`：按明确执行档案编排 Definition、RAG、Prompt、Agent / Copilot 与受控 HTTP Tool，记录 run record、状态流转和失败边界。

核心逻辑层继续是 Client Adapters & Context Packers（客户端适配与上下文打包）、Copilot Gateway / Task Router（Copilot 网关与任务路由）、Retrieval & Tool Layer（检索与工具）、Model Runtime Layer（模型运行时）、Rule Validation & Response Builder（规则校验与响应构建）、Data / Evaluation / Training Pipeline（数据、评测与训练流水线）。它们是职责划分，不要求每次请求依次经过所有层；检索与工具仅在对应执行档案允许时发生。

## 请求与执行边界

```text
Web / SDK / 上层项目
  → HTTP 请求解析与协议适配
  → 验证身份、工作区成员资格、资源作用域和操作权限
  → 对应领域服务重读精确版本、资格与执行配置
  → Gateway 请求准入 / quota / 固定路由与价格快照
  → Go bridge → Python worker → Provider
  → 规则与响应构建 → 运行 / 请求 / 审计记录
  → 严格消费者与对应用户工作区
```

- 北向已有 `/v1/chat/completions`、`/v1/responses`、`/v1/messages`、`/v1/models` 兼容接口；内部 Copilot 链使用 `CopilotRequest / CopilotResponse / CopilotGatewayEnvelope`。产品管理资源有各自规范契约，不强行归一为模型请求。
- Go 负责请求准入与领域执行边界，Python 负责模型和 AI 生态适配。一次运行可能产生多个明确的提供方调用尝试；作用域、权限与配额不能由模型输出决定。
- 默认重试与回退继续关闭或由调用方管理；已实现的开发测试态回退仅在独立门禁、允许的 API 密钥非流式请求、冻结路由和符合回退条件的类型化失败同时成立时执行。流式请求、非 API 密钥请求与生产态不自动继承此能力。
- Web 的 Gateway 历史轨迹只读取当前请求详情中的已保存路由计划、尝试和结果。步进在当前页面内完成，保留历史版本与派发证据缺口。[历史轨迹首批](features/gateway/gateway-routing-decision-explanation-attempt-trace-v1.md#historical-request-trace)
- 所有高风险交接重读精确资源与当前权限，跨负责模块仅传稳定引用；客户端快照、旧资格或准入状态投影不能代替执行授权。
- API key、token、DSN 和 Provider 原始错误不进入 argv、公开日志或响应；错误保持稳定分类与脱敏上下文。取消、超时、关闭与持久化失败不伪造成功或回退样例。

## 数据归属与持久化

| 数据 | 当前归属 | 一致性要求 |
| --- | --- | --- |
| 本地账户、凭证、外部身份绑定、Web 会话 | 本地身份存储库 | 显式 `(issuer, subject)` 绑定，不按邮箱合并；认证失败不回退其它身份来源 |
| 工作区成员、角色与邀请 | 既有身份 / 授权负责模块 | 邀请认领在单事务中建立成员与角色并消费邀请；不另设权限真相 |
| 应用配置、模板、发布候选、运行时绑定 | 对应领域仓储 | 不可变版本、CAS 审查、精确作用域和当前资格重验 |
| 草案 / 定义、运行、会话 / 回合、评测 | 对应工作流 / 应用领域负责模块 | 执行来源、版本、审计与历史兼容明确；跨负责模块交接不复制完整状态 |
| 结果资产与生命周期 | 显式结果资产负责模块 | 原始结果按已批准保存策略处理；会话不自动成为对话全文或通用结果库 |
| 网关请求、配额、价格快照 | 各自独立负责模块 | 提供方调用前原子准入、不可变价格、可信用量报告；不构成成本总账（cost ledger）或账单 |

`memory_dev` 用于不要求跨进程恢复的测试。聚合 `sqlite_dev` 通过共享文件与运行时管理组件迁移和仓储；显式 `postgres_dev_test` 为组件保留连接、迁移、标记 / 校验和与运行角色边界。

Prompt / Agent Runtime Assignment、Session / Turn、Run 投影、Action Safety snapshot、Evaluation Plan / Campaign / Schedule / Occurrence 复用 Workflow Run Store 已审查的持久化边界。复用连接不改变各资源的领域职责。

未知选择器、禁用模式、迁移不兼容、查询或存储失败均失败关闭；不能回退内存存储。双数据库的事务、并发、权限、重启与查询行为分别验证，不能用其中一个替代另一个。详细配置见[SQLite 专题](platform/local-sqlite-dev-persistence-v1.md)与[运行手册](platform/platform-service-operations-runbook-v1.md)。

## Session、工具与后台调度

应用 Session / Turn、显式结果资产和运行链已有开发测试态持久化。历史通用 `/v1/session/metadata` 与 checkpoint metadata-only 路由仍不提供长期记忆、任意跨轮恢复或 replay 执行。

通用 `/v1/tools/actions` 保持 blocked shell。Workflow HTTP Tool 通过独立 action plan、confirmation、执行档案和既有 Run / Audit owner 工作，不开放通用工具执行器或业务写回。

应用定时评测运行器仅在明确开发测试门禁下启动；区分系统执行主体与受委托用户，每次调度触发时重新验证权限和配置，使用确定性 Campaign / Run 交接。关闭时先取消并等待任务结束，再释放桥接层与存储；不等于生产工作进程或通用调度器。

## 受控软件开发与团队边界

[多 Agent 协同与受控软件开发团队](features/workflow/controlled-software-development-team-v1.md)已完成阶段 0 选型与阶段 1 正式 Web 单 Agent 的固定响应技术验收，完整团队仍在规划中。Go 管理任务 / 尝试的权威状态及授权、预算、取消与证据判定，Python 环境内已验的冻结 OpenHands SDK 负责一次受限编码尝试。长任务使用独立生命周期，不长期占用已有短请求桥接池，不新建第二套通用工作流与恢复权威。

固定 Go 探针已采用可信执行控制层与独立代码容器分离：SDK 经受限 Gateway 通道访问模型，经授权工具入口操作隔离副本；代码进程不继承平台 / 提供方密钥，不挂载平台数据库、用户原工作树或 Docker socket。工作台容器验收不替代这一新增边界，具体方案见[隔离执行子专题](features/workflow/controlled-software-development-team/isolated-code-execution-and-delivery-v1.md)。

阶段 1 的 Go 任务协调器在共享 SQLite 中使用独立迁移，在同一事务持久化确认消费、唯一尝试、执行槽和回执。正式会话按当前授权和应用所有者修订计划、读取回执与历史，按尝试读取有序事件。可信 Go 宿主在启动提交后一次性交付工作进程凭据。工作台持锁启动时按原实例和资源账册核对旧执行槽，重启后按原标识读取记录。每个新任务仍须单独确认计划才可执行。[公开交付合同](contracts/development-task-delivery-v1.md)

代码资源核对结束后，工作台可从原尝试读取临时候选。用户核对摘要后显式保存，开发包与幂等回执在同一事务提交。`developmentartifact` 负责共享 SQLite 中独立的 `development_artifacts` 组件，承接不可变包、配额、精确历史读取与导出。旧 Session 和文本结果字段仍按各自合同存储。正式 Web 已在 `linux/arm64` 用冻结 SDK 和实际代码容器跑通固定响应的确认、取消、审阅、保存、导出及冷重启重读。团队版本、运行与跨成员事件属于后续阶段。[产物合同](contracts/development-artifact-v1.md) · [阶段 1 验收](devlogs/2026-W49.md#2026-12-01-正式工作台固定响应与隔离运行验收)

现有 Agent Profile 固定 `allow_tool_calls=false`，建议调用限时 30 秒，northbound 桥接亦禁止工具调用。工作台的固定 Go 任务使用独立的受限执行档案与生命周期。离线 `internal/developmentprobe` 和 `cmd/radishmind-development-probe` 只消费探针 schema，校验计划、准备合成副本和检查候选身份。通用仓库与团队并发仍属后续范围。

`internal/developmentcontrol` 承接单尝试合同、SDK 参数转换、预算 / 取消规则、共享 SQLite 的独立 `development_attempts` 组件、提议 / 事件事务及严格原生 HTTP 消费；`internal/strictjson` 由两者复用。`httpapi` 通过显式 Go 接口连接现有身份、应用 AuthorityDigest、精确模型目录与定价，签发须验证本地 Session、当前管理员资格和逐任务计划确认；专属监听器只在明确调用时绑定回环临时端口。没有默认配置开关或公开管理路由。`ConnectDevelopmentNativeHTTP` 已实现单一非流式 `openai-compatible` HTTP 接线，复用 Go 配置 / 凭据来源并重查当前目录；固定上游工具往返已验证，真实厂商资格和完整输入计量仍未验收。它不改变旧建议型 Gateway 的工具关闭语义。工具只入队，文件 / 命令只在显式接线的固定 Go 探针沙箱中执行；新组件仅 SQLite，不继承其它负责模块的双数据库声明。

可选 `services/runtime/development_sdk` 通过真实 SDK Agent 接受 Go 私有 stdin / stdout 协议，唯一模型出口为专属通道，工具经可信 Go 回调；`Runtime.RunWorker` 持久声明一次执行，监督独立进程组、父存活管道和取消，SDK 事件仅是观察。原生最终响应不直接完成尝试，须同时满足 SDK 报告、正常 OS 退出、空进程组和最新资格。该路径已固定响应验证，正常平台构造不启用；

可选 `internal/developmentsandbox` 已实现固定 Go 探针的私有候选读取 / 原子替换、全只读验证快照、独立代码容器和私有归属账册；容器 PID 1 watchdog 来自 `cmd/radishmind-development-sandbox`，不复用 Python SDK 或短请求池。`WorkerLaunch.Sandbox` 绑定尝试 / 执行器 / 计划 / 基准并在完成前关闭；取消 / 失败结合 SDK、代码容器和本地模型连接证据记录终止状态。固定容器已真实验收，开发产物已增加可信关闭快照与内部保存接线，真实 SDK 与固定代码容器同次任务的修改 / 测试 / 保存 / 导出及命令中取消已固定响应验证；可信控制容器使用管理通道，SDK 降权并以 Linux 私有目录隔离管理通道及控制数据，宿主共享目录的模式位不能单独作为该边界；通用仓库仍待收口，见[沙箱合同](contracts/development-code-sandbox-v1.md)。专属监听器与任务级委托接线见[尝试控制合同](contracts/development-attempt-control-v1.md)。

## 图片产物链

开发测试态链已实现：

```text
strict image intent + reference-only profile
  → image_generation_adapter
  → test-only contract_fixture client
  → 单次 binary delivery
  → image_artifact_delivery_coordinator
  → 本机私有 content-addressed store 重验
  → 成功后释放产物引用
```

`image_backend_profile_configuration.py` 编译稳定摘要与超时配置，不解析凭证、端点或模型目录。`image_generation_adapter.py` 独占规范元数据构造；`image_artifact_delivery_coordinator.py` 已接通一次性交付与私有存储，失败不释放成功引用。

`image_artifact_runtime_mapper.py`、`image_artifact_response_consumer.py` 与 `inference_response.py` 的仅元数据响应构建器另行消费产物元数据，不读取二进制或替代存储。真实生图后端、引用解析器、生产存储、公开 URL 与 HTTP / 网关 / Web 交付仍未实现。详见[图片功能专题](features/image-generation-artifact-return.md)。

## 部署与生产缺口

Go Platform 与 Python worker 构成当前运行部署单元。Docker compose 编排 Platform 与本地 Console，不承担身份、secret、授权或业务执行决策。产品 Web 的正式交付需独立收口。

当前 `P3 Local Product Shell / Ops Surface` 保持 `local usable / read-only close`，历史复验入口为 `scripts/check-p3-local-product-shell-short-close-checklist.py`。它不证明生产包装、环境隔离、process supervisor 或部署恢复成立。

production secret resolver 与其 audit storage adapter 仍是后置边界；这不否定已实现的应用审计、SQL migration、本地身份和开发测试态数据库。真实 Radish、外部 provider live health、生产凭据、API key / quota / billing 和发布运行验收分别取得证据。

## 后续模块收敛方向

2026-09-06 文档审阅建议先保护现有行为，再按一个领域逐步形成实际代码边界。候选包括身份 / 成员领域提取、前端工作流状态归属、严格消费者的版本兼容集中与关键浏览器回归。

前端草案状态收敛及 Workflow / Prompt 自动浏览器回归已完成，现有十三组入口保留为开发阶段和发布前的本地按需验证；PR / Release 保留构建、单测、数据库与仓库检查。2026-09-14 已建立标准库依赖的 `internal/workspacepolicy`，集中权限目录与内建角色策略，并直接迁移调用点；身份记录、应用服务、assignment 生命周期与仓储事务继续保留在 `internal/httpapi`。新包不反向依赖 HTTP 或数据库，不增加转发层、角色来源或运行生命周期。部署形态、权限、API、schema 与数据库角色均未改变；具体边界和验收见[包边界与实现](platform/engineering-health-productization-remediation-v1.md#身份与成员领域包边界与实现)。

## 契约与历史证据路由

以下是仍可复验的历史设计边界，不代表当前全平台实现范围：

- `Control Plane / User Workspace / Workflow v1` 的 `product-surface-v1-boundary` 是初始规划证据；其“不实现 OIDC、数据库、API key / quota、workflow executor、confirmation、writeback 或 replay”仅限定该历史批次。
- `control-plane-data-boundary` 与 `radish-oidc-client-preconditions` 分别定义数据归属和联合身份前置条件；`workflow-definition-run-record-boundary` 定义状态流转与审计。
- `gateway-api-key-quota-readiness` 定义生产准入；`control-plane-read-formal-ui-boundary-v1` 定义早期正式 UI 边界。
- `control-plane-read-consumer-contract-v1` 对应 `contracts/typescript/control-plane-read-api.ts`，历史协议详见[Control Plane 契约](contracts/control-plane-read-side.md)。

Provider 基础证据保留在 `scripts/checks/fixtures/`，检查器位于 `scripts/`：

| 证据文件 | 检查器 | 证明范围 |
| --- | --- | --- |
| `provider-capability-matrix-v1.json` | `check-provider-capability-matrix.py` | 能力声明与 registry 一致 |
| `provider-health-smoke-v1.json` | `check-provider-health-smoke.py` | mock / 配置级健康 |
| `provider-selection-policy-v1.json` | `check-provider-selection-policy.py` | 显式选择与负向边界 |
| `provider-retry-fallback-policy-v1.json` | `check-provider-retry-fallback-policy.py` | 默认策略与历史审计合同 |
| `provider-runtime-docs-refresh.json` | `check-provider-runtime-docs-refresh.py` | 基础文档引用一致性，不证明全部叙述仍有效 |

当前受控 fallback、权限、持久化与用户流程事实优先读取对应功能专题和行为测试。历史 next dependency 不恢复为当前开发顺位。
