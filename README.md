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
  <img src="./.github/lookwell/overview-light.png" width="100%" alt="Lookwell Overview: sidebar of threads, stat strip, a waiting queue with message excerpts, machines with CPU and RAM, running threads with elapsed bars, and a project matrix" />
</picture>

## Why

Once I had ten or more agents working at the same time, the agents stopped being the bottleneck. I was. Threads sat finished or blocked on a question for half an hour because nothing told me which one needed me first, or what it was asking.

Lookwell reworks the web client around that one question: **what is waiting on me, and can I deal with it without opening every thread?**

## What it adds

- **Overview command deck.** A stat strip (waiting, in progress, average time agents wait on you, finished today, machines online), a waiting queue sorted by urgency, the machines rail, running threads and a compact project matrix.
- **Decide without opening.** Each waiting row shows the agent's latest message or error, how long it has waited, its branch and pull request.
- **Keyboard triage.** `J`/`K` move through the queue, `Enter` opens, `E` settles (with Undo).
- **Quiet detection.** Running threads show elapsed bars and are flagged when they have been silent for 15 minutes.
- **Remaining quota at a glance.** The status bar shows each provider's weekly limit next to live CPU and RAM per machine.
- **Floating Overview launcher.** Drag it anywhere; it remembers its spot on each device, and Overview grows out of it and shrinks back.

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
