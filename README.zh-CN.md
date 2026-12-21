<p align="center">
  <img src="./.github/lookwell/icon.png" width="96" height="96" alt="Lookwell 图标" />
</p>

<h1 align="center">Lookwell</h1>

<p align="center">同时在多台机器上跑十几个编码 agent 时用的指挥台。</p>

<p align="center">
  <a href="./README.md">English</a>
</p>

> [!IMPORTANT]
> **Lookwell 是一个非官方的个人 fork。** 它基于开源的 [T3 Code](https://github.com/pingdotgg/t3code) 源码，**与 T3 Tools, Inc. 没有任何关联，也未获其认可或维护。**「T3 Code」是 T3 Tools, Inc. 的商标。如果你想用 T3 Code，请使用[官方项目](https://github.com/pingdotgg/t3code)。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/overview-dark.png" />
  <img src="./.github/lookwell/overview-light.png" width="100%" alt="Lookwell 总览页，上方显示合并的会话趋势与 Token 用量双轴曲线和机器负载，下方列出待处理、进行中和稍后再看的会话" />
</picture>

## 为什么做它

当我同时跑十个以上的 agent 时，瓶颈不再是 agent，而是我自己。会话做完了，或者卡在一个问题上，一等就是半小时，因为没有任何东西告诉我先处理哪一个、它在问什么。

现在我在总览里看哪些会话需要我，打开一条处理完，按 `Ctrl+G`（Mac 上用 `⌘G`）回到总览，再选下一条。

## 新增了什么

- **待处理队列**按最新在前排列，支持按类型和等待时长筛选，也能按项目、模型或机器查看数量。已读的完成项会保留到你手动点「搞定」。
- **键盘快捷键**支持按 `1`–`9` 直达对应会话，也可以用 `J`/`K` 移动、`Enter` 打开。选中一条后按 `S` 设为稍后再看，或按 `E` 标记「搞定」，均支持撤销。
- **稍后再看**可在总览或对话顶栏用预设或自定义时间推迟等待中的会话，在总览面板里直接改期或立即唤醒；支持折叠队列分区，撤销改期时可恢复原来的唤醒时间。
- **会话趋势和用量**合并到同一张双 Y 轴平滑曲线图中，对照过去 24 小时、7 天或 30 天的会话活动与 Token 消耗。完成和失败数按已加载会话的最近一轮统计，包含已搞定的会话。
- **机器负载**显示各台机器的 CPU 和内存使用率。点击机器即可筛选总览。运行中超过 15 分钟没有动静的会话会标出静默时长。
- **剩余额度一眼可见**：底栏左侧显示每个 provider 的周限额和重置倒计时，右侧是各台机器的实时 CPU 和内存。
- **悬浮猫头**可以拖动，按设备记住位置，进入总览后自动隐藏；支持待机与目光跟随动画，可在总览顶栏一键暂停（并遵循系统的减少动态效果设置）。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/status-bar-dark.png" />
  <img src="./.github/lookwell/status-bar-light.png" width="100%" alt="底栏：左侧是各 provider 的周限额，右侧是机器 CPU 和内存" />
</picture>

所有数据都来自 T3 Code 服务器本来就会发送的内容。Lookwell 只改网页端：`apps/server`、`packages/contracts` 和 `packages/shared` 与所基于的上游版本保持完全一致。

## 运行

Lookwell 需要搭配同版本的官方 T3 Code 服务器使用。

```sh
pnpm install
APP_VERSION=<服务器版本> pnpm --filter @t3tools/web build
```

把 `apps/web/dist` 作为服务器的网页客户端（例如让发布目录里的 `client` 指向它）。本地开发请参考上游的[开发指南](./docs/operations/00_development.md)。

## 状态

这是一个按我自己的工作方式调校的个人项目，通过合并的方式跟进上游版本，不提供构建产物、安装包或支持。桌面端和手机端没有改动。

## 许可

源码采用 [MIT 许可证](./LICENSE)，版权归 T3 Tools Inc. 及贡献者所有。该许可不包括 T3 Code 的商标和品牌，详见 [TRADEMARK.md](./TRADEMARK.md)。
