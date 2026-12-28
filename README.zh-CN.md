<p align="center">
  <img src="./.github/lookwell/icon.png" width="96" height="96" alt="Lookwell 图标" />
</p>

<h1 align="center">Lookwell</h1>

<p align="center">同时在多台机器上跑十几个编码 agent 时用的指挥台。</p>

<p align="center">
  <a href="https://fomoxx.com/apps/lookwell/">产品页</a> · <a href="./README.md">English</a>
</p>

> [!IMPORTANT]
> **Lookwell 是一个非官方的个人 fork。** 它基于开源的 [T3 Code](https://github.com/pingdotgg/t3code) 源码，**与 T3 Tools, Inc. 没有任何关联，也未获其认可或维护。**「T3 Code」是 T3 Tools, Inc. 的商标。如果你想用 T3 Code，请使用[官方项目](https://github.com/pingdotgg/t3code)。

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="./.github/lookwell/queue-dark.webp" />
  <source media="(prefers-reduced-motion: reduce)" srcset="./.github/lookwell/queue-light.webp" />
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/queue-tour-dark.webp" />
  <img src="./.github/lookwell/queue-tour-light.webp" width="100%" alt="在 Lookwell 队列里逐件处理：批准命令、沿着项目横向滑动、按键回答、搞定会话，再打开一条会话并返回" />
</picture>

## 为什么做它

当我同时跑十个以上的 agent 时，瓶颈不再是 agent，而是我自己。会话做完了，或者卡在一个问题上，一等就是半小时，因为没有任何东西告诉我先处理哪一个、它在问什么。

Lookwell 把所有停在我这里的会话放进同一页，按项目排好。按一下就能决定的当场处理，要多说几句的就点进会话，处理完按 `Ctrl+G`（Mac 上用 `⌘G`）回来接着下一件。

## 队列

每个项目一条线：左边是正在跑的，中间是停在你这一关的，右边是今天放行的。既没有在跑、也没有等你处理的项目不会出现。

- **当场决定**：批准或拒绝命令、选一个答案、搞定做完的会话，或者推迟到稍后。其他情况点一下卡片就进会话。
- **状态一眼分清**：实心标签是没有你就停着的，比如提问、审批、出错和用量上限；浅色底是新结果；只有边框的不急。进行中的会话写明跑了多久，超过 15 分钟没动静会变成橙色。每张卡片都带着所用模型的图标。
- **做完一个项目再去下一个**：处理完一件，同项目的下一件会接上来。打开看过的会话不会消失，直到你点「搞定」。
- **横向滚动**：鼠标在会话上时，滚轮沿着这条线左右移动；在项目名上时，滚轮上下滚动整页。手机上直接滑。
- **全程键盘**：`1`–`9` 选项目，`J`/`K` 逐件移动，`A`–`D` 选答案，`Y`/`N` 批准或拒绝，`E` 搞定，`S` 稍后再看，`Enter` 打开。完整按键见[队列快捷键](./docs/user/keybindings.md#queue-and-overview)（英文）。

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/queue-phone-dark.webp" />
  <img src="./.github/lookwell/queue-phone-light.webp" width="300" alt="手机上的队列，每个项目一排可以滑动的卡片" />
</picture>
</p>

## 总览

仪表单独放在一页，不和待办混在一起。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/overview-dark.webp" />
  <img src="./.github/lookwell/overview-light.webp" width="100%" alt="Lookwell 总览页：各台机器的时间线、额度表盘、产出趋势、24 小时活跃时段表盘、工作量和 Token 分类" />
</picture>

- **机器**：每台机器一条时间线，覆盖过去 15 小时和接下来 9 小时，能看到跑过什么、哪些还在等你、推迟的会话何时回来、额度何时重置。点一台机器，两个页面都只看它。
- **剩余额度**：每个 provider 一个表盘，外圈是周限额，内圈是会话限额，指针表示这个周期还剩多少时间。照现在的速度撑不到重置，表盘会提前提醒。
- **活跃时段**：一块 24 小时的钟，正午在上，午夜在下。向外的是那个钟点完成的会话，向内的是新建的会话，最忙的时段写在正中间。
- **趋势**：产出对照 Token 和费用，以及按项目、模型或机器统计的工作量，可选 24 小时、7 天或 30 天。完成和失败数按已加载会话的最近一轮统计，包含已搞定的会话。

## 每个页面都有

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/status-bar-dark.webp" />
  <img src="./.github/lookwell/status-bar-light.webp" width="100%" alt="底栏：左侧是会话计数和各 provider 的周限额，右侧是各台机器的 CPU 和内存" />
</picture>

- **底栏**显示等你处理、进行中和没动静的会话数，各 provider 的周限额和重置倒计时，以及每台机器的实时 CPU 和内存。点一台机器可以看近期负载，或直接在上面新建会话。
- **悬浮猫头**：悬停看下一个是谁，点击进入队列，也可以拖到顺手的位置，每台设备各自记住。动画可以在总览顶栏暂停，并遵循系统的减少动态效果设置。
- **长回答**：回答比窗口还长时，末尾右侧会出现一个小按钮，点一下回到这条回答的开头。
- **11 种语言**：Lookwell 新增的文字和应用其余部分一样都有翻译。

所有数据都来自 T3 Code 服务器本来就会发送的内容。Lookwell 只改网页端：`apps/server` 和 `packages` 与所基于的上游版本保持完全一致。截图里的项目和机器都是虚构的。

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
