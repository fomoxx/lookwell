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
  <img src="./.github/lookwell/overview-light.png" width="100%" alt="Lookwell 总览页" />
</picture>

## 为什么做它

当我同时跑十个以上的 agent 时，瓶颈不再是 agent，而是我自己。会话做完了，或者卡在一个问题上，一等就是半小时，因为没有任何东西告诉我先处理哪一个、它在问什么。

Lookwell 围绕一个问题重做了网页端：**现在有什么在等我？能不能不点进每个会话就处理掉？**

## 新增了什么

- **总览指挥台**：顶部统计（等你处理、进行中、agent 平均等你多久、今日完成、在线机器）、按紧急程度排序的待处理队列、机器栏、运行中的会话和紧凑的项目矩阵。
- **不点开就能判断**：每条待处理都显示 agent 最后一条消息或错误、已等待时长、分支和 PR。
- **键盘处理队列**：`J`/`K` 上下移动，`Enter` 打开，`E` 搞定（可撤销）。
- **静默检测**：运行中的会话显示时长横条，超过 15 分钟没有动静会被标出来。
- **剩余额度一眼可见**：底栏左侧显示每个 provider 的周限额，右侧是各台机器的实时 CPU 和内存。
- **悬浮总览入口**：可以拖到任意位置并按设备记住；总览从它展开，再收回它。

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
