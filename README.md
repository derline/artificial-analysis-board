# Artificial Analysis 数据看板 (Artificial Analysis Dashboard)

每日自动更新的 AI 模型与编码 Agent 综合评测看板。

- 🌐 在线地址：https://derline.github.io/artificial-analysis-board/
- 🤖 数据来源：Artificial Analysis 官方实测数据
- ⏱️ 更新周期：每天自动同步

## 榜单口径

- 模型综合分和平均单任务 API 成本取自同版 [Intelligence Index](https://artificialanalysis.ai/articles/artificial-analysis-intelligence-index-v5-1)。
- 模型编程榜只取官网 Terminal-Bench 4.1，旧版或未测数据不补入。输出速度是模型输出吞吐，不是 Agent 任务耗时。
- [Coding Agent Index](https://artificialanalysis.ai/agents/coding-agents) 单独排名。综合分、时间和成本来自同一套 Agent 评测；综合分不是解决率。`latest_data.json` 的 `index_score` 为正式字段，旧字段 `solve_rate` 仅为兼容保留。
- 上游版本或评测组件与预期不符、来源缺失，或榜单行数异常时，保留上一次发布的数据。可运行 `node --test` 核查规则。
