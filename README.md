<p align="center">
  <img src="./.github/lookwell/icon.png" width="96" height="96" alt="Lookwell icon" />
</p>

<h1 align="center">Lookwell</h1>

<p align="center">A command deck for running a dozen coding agents across several machines.</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a>
</p>

> [!IMPORTANT]
> **Lookwell is an unofficial, personal fork.** It is based on the open-source [T3 Code](https://github.com/pingdotgg/t3code) source code and is **not affiliated with, endorsed by, or maintained by T3 Tools, Inc.** "T3 Code" is a trademark of T3 Tools, Inc. If you want T3 Code, use the [official project](https://github.com/pingdotgg/t3code).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/overview-dark.png" />
  <img src="./.github/lookwell/overview-light.png" width="100%" alt="Lookwell Overview with merged thread activity and token usage curves, machine load, waiting, running and revisit-later queues" />
</picture>

## Why

Once I had ten or more agents working at the same time, the agents stopped being the bottleneck. I was. Threads sat finished or blocked on a question for half an hour because nothing told me which one needed me first, or what it was asking.

Lookwell gives me one place to see what needs my attention. I open a thread, answer there, then press `Ctrl+G` (`⌘G` on Mac) to return to Overview and pick the next one.

## What it adds

- **Waiting queue.** See the newest requests first. Filter by type or wait time and group counts by project, model or machine. Reading a completed thread keeps it in the queue until you settle it.
- **Keyboard shortcuts.** Press `1`–`9` to open a numbered thread, or use `J`/`K` to move and `Enter` to open. Press `S` on a focused row to snooze it, or `E` to settle it. Both can be undone.
- **Revisit later.** Snooze waiting threads from Overview or chat using presets or a custom time. Reschedule or wake them inline, collapse deck sections to reduce noise, and undo reschedules back to their prior wake time.
- **Activity and usage.** Compare thread activity with token usage on one dual-axis smooth curve over 24 hours, 7 days or 30 days. Completion and failure counts use the latest run of each loaded thread, including settled threads.
- **Machine load.** Select a machine to filter Overview by host. Running threads are flagged after 15 minutes of silence.
- **Remaining quota at a glance.** The status bar shows each provider's weekly limit and reset countdown next to live CPU and RAM per machine.
- **Floating Overview launcher.** Drag the cat to a convenient spot. It remembers its position on each device, hides while Overview is open, and lets you pause its idle and gaze animations from the Overview header (respecting reduced motion).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/status-bar-dark.png" />
  <img src="./.github/lookwell/status-bar-light.png" width="100%" alt="Status bar with weekly usage per provider on the left and machine CPU and RAM on the right" />
</picture>

Everything is built from data the T3 Code server already sends. Lookwell only changes the web client: `apps/server`, `packages/contracts` and `packages/shared` stay identical to the upstream release it is based on.

## Running it

Lookwell runs against an official T3 Code server release of the same version.

```sh
pnpm install
APP_VERSION=<server version> pnpm --filter @t3tools/web build
```

Serve `apps/web/dist` as the server's web client (for example by pointing the release's `client` directory at it). See the upstream [development guide](./docs/operations/00_development.md) for local development.

## Status

A personal project, tuned for how I work. It follows upstream releases by merging them, and there are no builds, packages or support. Desktop and mobile apps are untouched.

## License

The source code is under the [MIT License](./LICENSE), copyright T3 Tools Inc. and contributors. The license does not cover T3 Code's trademarks or branding; see [TRADEMARK.md](./TRADEMARK.md).
