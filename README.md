<p align="center">
  <img src="./.github/lookwell/icon.png" width="96" height="96" alt="Lookwell icon" />
</p>

<h1 align="center">Lookwell</h1>

<p align="center">A command deck for running a dozen coding agents across several machines.</p>

<p align="center">
  <a href="https://fomoxx.com/en/apps/lookwell/">Website</a> · <a href="./README.zh-CN.md">简体中文</a>
</p>

> [!IMPORTANT]
> **Lookwell is an unofficial, personal fork.** It is based on the open-source [T3 Code](https://github.com/pingdotgg/t3code) source code and is **not affiliated with, endorsed by, or maintained by T3 Tools, Inc.** "T3 Code" is a trademark of T3 Tools, Inc. If you want T3 Code, use the [official project](https://github.com/pingdotgg/t3code).

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="./.github/lookwell/queue-dark.webp" />
  <source media="(prefers-reduced-motion: reduce)" srcset="./.github/lookwell/queue-light.webp" />
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/queue-tour-dark.webp" />
  <img src="./.github/lookwell/queue-tour-light.webp" width="100%" alt="Working through the Lookwell Queue: approving a command, sliding along a project, answering with a key, settling a thread, then opening one and returning" />
</picture>

## Why

Once I had ten or more agents working at the same time, the agents stopped being the bottleneck. I was. Threads sat finished or blocked on a question for half an hour because nothing told me which one needed me first, or what it was asking.

Lookwell puts everything that stopped at me on one page, sorted by project. I decide what takes one press right there, open the thread for anything longer, and press `Ctrl+G` (`⌘G` on Mac) to come back for the next one.

## Queue

Every project is one line: who is working on the left, what stopped at you in the middle, and what you settled today on the right. A project where nothing runs and nothing waits stays off the page.

- **Decide on the spot.** Approve or decline a command, pick an answer, settle a finished thread, or put it off until later. Everything else is one click away: the whole card opens the thread.
- **Tell states apart.** A solid label stands still without you: a question, an approval, an error or a usage limit. A tinted label is a new result. An outline can wait. Running threads show how long they have worked, and turn amber after 15 minutes of silence. Every card carries the logo of the model it runs on.
- **Finish one project before the next.** After each decision the next thread of the same project takes its place. Opening a finished thread does not remove it; it stays until you settle it.
- **Scroll sideways.** Over a project's threads the wheel moves along that line. Over the project name it scrolls the page. On a phone, swipe.
- **Stay on the keyboard.** `1`–`9` go to a project, `J`/`K` step through the threads, `A`–`D` answer, `Y`/`N` approve or decline, `E` settles, `S` puts off, and `Enter` opens. See [all Queue keys](./docs/user/keybindings.md#queue-and-overview).

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/queue-phone-dark.webp" />
  <img src="./.github/lookwell/queue-phone-light.webp" width="300" alt="The Queue on a phone, with one swipeable line of cards per project" />
</picture>
</p>

## Overview

The instruments live on their own page, with no list to work through.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/overview-dark.webp" />
  <img src="./.github/lookwell/overview-light.webp" width="100%" alt="Lookwell Overview with a timeline per machine, quota dials, throughput, a 24-hour dial of active hours, workload and tokens by type" />
</picture>

- **Machines.** A timeline per machine covers the last 15 hours and the next 9: what ran, what is still waiting for you, when put-off threads come back, and when quotas reset. Select a machine to filter both pages.
- **Quota left.** One dial per provider, with the weekly limit outside and the session limit inside. The needle marks how much time is left in the window, and a dial warns you when the current pace will empty it before the reset.
- **Active hours.** A 24-hour clock, noon at the top and midnight at the bottom. Bars pointing out are threads that finished in that hour, bars pointing in are threads you created. The busiest hour stands in the middle.
- **Trends.** Throughput against tokens and cost, and workload by project, model or machine, over 24 hours, 7 days or 30 days. Completion and failure counts use the latest run of each loaded thread, including settled threads.

## On every page

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./.github/lookwell/status-bar-dark.webp" />
  <img src="./.github/lookwell/status-bar-light.webp" width="100%" alt="Status bar with thread counts and weekly limits per provider on the left, and CPU and memory per machine on the right" />
</picture>

- **Status bar.** Waiting, running and quiet threads, the weekly limit and reset countdown of each provider, and live CPU and memory per machine. Click a machine for its recent load, or to start a thread there.
- **Floating cat.** Hover to see who is next, click to jump to Queue, or drag it to a convenient spot. It remembers its position on each device. Pause its animations from the Overview header; it also respects reduced motion.
- **Long answers.** When a reply is taller than the window, a small button beside its last line takes you back to the first.
- **11 languages.** Everything Lookwell adds is translated along with the rest of the app.

Everything is built from data the T3 Code server already sends. Lookwell only changes the web client: `apps/server` and `packages` stay identical to the upstream release it is based on. All screenshots show made-up projects and machines.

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
