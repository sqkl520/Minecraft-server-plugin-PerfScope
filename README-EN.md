[简体中文](README.md) | English

<div align="center">

# PerfScope

**A performance monitoring plugin for Minecraft servers**
One command to see the whole server; one report to say where it hurts

![Version](https://img.shields.io/badge/version-1.4.5--SNAPSHOT--fix5-orange?style=flat-square)
![Platform](https://img.shields.io/badge/platform-Paper%20family-blue?style=flat-square)
![Java](https://img.shields.io/badge/java-17-success?style=flat-square)
![Tests](https://img.shields.io/badge/unit%20tests-1015%20run-brightgreen?style=flat-square)
![License](https://img.shields.io/badge/license-AGPL--3.0-green?style=flat-square)

[![Build](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope/actions/workflows/build.yml/badge.svg)](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope/actions/workflows/build.yml)

**Zero dependencies** · **Read-only** · **Never writes a world** — drop the jar in `plugins/` and `/perfscope` works

**[⬇️ Download the latest build](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope/releases)** ·
[Report an issue](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope/issues)

</div>

> ⚠️ **This is an early-stage project built by a high-school student with AI assistance (vibe coding).**
> Issues and suggestions are welcome — please [open an Issue](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope/issues).
> If you find it useful, a star means a lot ⭐
>
> **The [Releases page](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope/releases) is the source of truth for versions.**
> The most recently verified build is `1.4.5-SNAPSHOT-fix5` as of the last update of this document.
> This README does not maintain a version number on its own — **whenever it disagrees with the
> Releases page, the Releases page wins.** Every release is flagged Pre-release, so
> `/releases/latest` will never point at them; take the topmost entry on the Releases page instead.
> The higher the `fixN` suffix, the newer the build.

---

## ✨ Features

A comprehensive performance monitoring plugin for Minecraft servers, focused on server-side real-time performance tracking and diagnostics. Supports in-game commands for live data viewing, per-world independent alerts, and automatic performance report generation.

- **Full Diagnostic** —— Type `/perfscope` to view all core performance metrics in one place, one-stop diagnostics
- **TPS Monitoring** —— 1m/5m/15m real-time collection, with customizable warning/critical alert thresholds
- **MSPT Monitoring** —— avg/min/max three-metric collection; precise tick durations via Paper `CraftServer.getTickTimes()`, degrading in order to `getAverageTickTime` / TPS inference when unavailable (only the last level is an estimate), plus theoretical max TPS calculation
- **Player Statistics** —— Online/max/online list (world + ping), with capacity alerts
- **Entity Statistics** —— Total/per-world/by-type Top15; entity-total alert threshold (server-wide aggregate), overridable per world in the `worlds` section
- **Chunk Statistics** —— Loaded chunks/force-loaded chunks/per-world, with independent alerts
- **Memory Diagnostics** —— Heap used/max/usage%/allocated, non-heap memory, GC count/time/per-collector details
- **CPU Diagnostics** —— Process CPU usage/system CPU load/available processors/active threads
- **Tile Entity Statistics** —— Total/per-world distribution
- **Server Info** —— Uptime/thread count/plugin count/world count/JVM version
- **Highly Customizable Config** —— All module alert thresholds configurable (collection cadence is set by `general.update_interval`; per-module entity/chunk/tile sampling rates are built-in constants)
- **ActionBar Live Monitor** —— `/perfscope monitor` to toggle, refreshes core metrics every second to the ActionBar (above the hotbar at the bottom of the screen). Positioned as a **diagnostic probe**: turn it on for a few dozen seconds while troubleshooting lag or handling an incident, then turn it off; it is not designed as an always-on 24/7 monitoring panel
- **Performance Report Export** —— HTML/TXT/JSON formats, HTML reports include TPS trend chart, entity distribution table, memory progress bar, alert highlights. The trend chart's vertical axis is fixed at 0–20 (the TPS physical ceiling, five even steps); the two threshold lines are drawn at the heights implied by `tps.warning_threshold` / `tps.critical_threshold` and labelled with their value and comparison symbol — a bar crossing a line means that reading has entered that tier. Changing the config moves the lines, not the axis. Every report header states both the generation time and the data sampling time; when collection has stopped (no new snapshot for 3 collection intervals) the HTML/TXT header carries a warning banner and the JSON carries a `stale` section, so "the numbers are frozen" is distinguishable from "the server is healthy"
- **Auto Report Generation** —— Configurable interval, async generation without blocking main thread, auto cleanup by retention days
- **Per-World Independent Alerts** —— Override entity alert thresholds per world
- **Threshold Alert Push** (new in v1.1, converged in v1.2) —— When an alert fires, pushes to the console + online players holding the `perfscope.alert` permission; by default an alert must stay over-threshold for 3 consecutive collection cycles before the first push (debounce, configurable); the same alert has a default 300-second cooldown to prevent spam; level upgrades (warning→critical) send a single " (level escalated)" message bypassing the cooldown; a recovery notice is sent when the issue clears; configurable in the `alerts` section of `config.yml`
- **Webhook Push** (new in v1.2, extended in v1.4) —— Alerts / recoveries / daily summaries can be pushed to Discord and QQ OneBot; from v1.4 also to **WeCom / Feishu / DingTalk** group robots (Feishu and DingTalk support an optional signature secret). Sent fully asynchronously, failures are logged without blocking
- **Daily Summary** (new in v1.2, extended in v1.4) —— A digest at a fixed time each day; if the server happens to be down at the configured time, one catch-up summary is sent after startup. From v1.4 it grows from 3 lines to 5:
  - lowest TPS (with time) / p95 TPS / time spent below the threshold / peak entities / peak heap / alert statistics (all present since v1.2.1);
  - **MSPT spike** (with its time) — a single 500 ms stall is averaged away by `msptAvg` over a 60-second window; the spike is what players actually felt;
  - **peak process CPU / peak system CPU / GC increase within the window** (count and time).
  - All three new metrics distinguish "**not collected in this window**" (old CSV rows, module disabled, platform unsupported) from genuinely healthy: an unmeasured dimension says "not collected" and **never 0**, so a blind spot is not read as health. If the window spans a JVM restart, the GC increase is summed pairwise across it and the restart count is noted on the line — it never goes negative.
- **History Summary** (new in v1.2) —— `/perfscope history` shows the last ~24 hours: coverage, lowest TPS with its timestamp, peak entities, peak heap — answering "when did it start getting worse"
- **Hotspot Localization** (new in v1.2) —— `/perfscope hotspot` lists the top-3 entity-density chunks server-wide with coordinates (and dominant type share), drilling from "many entities" down to "go look at this spot"; coordinates are click-to-copy
- **Prometheus metrics endpoint** (new in v1.4) —— a dependency-free `/metrics` text endpoint that plugs the plugin into an existing monitoring stack (Prometheus scrape → Grafana dashboards). Beyond TPS/MSPT/memory/entities/chunks it exports the plugin's own trustworthiness signals (snapshot age, collector degradation, per-module availability, per-alert state) that tell "the server died" apart from "the metrics froze". Listens on `127.0.0.1:8940` by default. See "Wiring up Prometheus / Grafana" below
- **Whole network on one screen** (new in v1.4.5, needs a separate proxy-side plugin) —— each backend pushes a tiny summary to the Velocity proxy, where the separate [`PerfScope-Velocity`](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope-Velocity) plugin shows every backend's TPS / MSPT / player count via `/pscope network`, distinguishing "OK / stale / collector dead / clock skew / no data" (the proxy learns each backend's clock offset from the packet's `sentAt`, so cross-machine clock drift no longer distorts the panel in either direction). Off by default; see "Cross-server summary (proxy networks)" below
- **Color-Coded UI** —— Rendered via Paper Adventure API, key metrics colored by level (green/yellow/red) based on the `config.yml` alert thresholds; display and alerts **share the same config source and the same level-decision entry point**, and colors follow immediately after a config reload. The comparison operator is defined **in exactly one place** too: TPS / MSPT / entities / chunks / CPU use strict comparison (a reading exactly *at* the threshold does **not** change color; it must go past it), while memory and player capacity use closed intervals (reaching the threshold is enough). So "the color changed" always means "the alert has fired" — the two can never disagree by a tier.

## 🎯 Target platform & compatibility

Since v1.1, PerfScope focuses on the **Paper family** of servers and relies heavily on Paper-native features such as the Adventure API.

> Bottom line up front: **"loads and the command answers" ≠ "the numbers are correct"**. The table below separates the two, so read it as a measure of verification strength.

| Platform | Verification level | Notes |
|----------|--------------------|-------|
| **Paper 1.21.x** | **Verified on a real server** | Full command surface + threshold alerts + history persistence + diagnostic engine exercised on a live server |
| **Paper 1.20.4** | **Verified on a real server** (since v1.2.1) | Measured on Paper 1.20.4 build 343: enables cleanly; `/perfscope` full diagnostics, `/status`, `/diagnose` (three-state output), `/hotspot`, `/trend` all work; MSPT uses `getTickTimes()` with real avg/min/max. Versions below 1.20.4 are not guaranteed |
| **Purpur / Leaf / Leaves** | **Load-verified** | The same Paper code path starts and responds to commands; **fork-private optimizations (AI throttling, entity merging, chunk caching, etc.) are not covered** and may affect the absolute accuracy of entity/chunk counts |
| **Folia** | **Loads, but metrics are limited** | Starts and responds to commands (commands/config work), but **MSPT is unavailable** (no global tick timing) and **TPS is a global-region-local value**; **the entity / chunk / tile-entity / hotspot modules are skipped automatically** (`/status` reports a "platform limit"). **Note**: automated verification on Folia only covers loadability and command reachability for this version — long-running behaviour and numeric correctness are **unverified** |
| **Pufferfish** | **Unverified** | Never run on Pufferfish. The Paper code path should be compatible, but there is **no measured evidence** — do not treat it as "supported" |
| **Plain Spigot / CraftBukkit** | Not supported | Requires Adventure rendering and cannot run without the Paper API. The plugin detects the platform on the first line of `onEnable` and **disables itself** with a clear console message, instead of half-initialising and crashing later |

Additional notes:

- **What the compatibility matrix covers**: the project's 189 scenario assertions verify **loadability and command reachability** (the command runs and its output contains the expected heading/field). They **do not verify numeric correctness** — every assertion is a label substring match and does not check whether the TPS/MSPT/entity figures are true. The "verification strength" column above records a **one-off measurement**, not continuous verification; do not assume "ran once" means "still correct on the current version".
- **MSPT semantics on Paper 1.21.x**: sourced from Paper's `getTickTimes()` (avg/min/max in one call). If that implementation returns all zeros, the plugin re-checks it (two consecutive confirmations, to avoid a transient false positive) roughly 5–10 seconds after enable, automatically downgrades it to "unavailable", and **never prints a fake-precise value**.
- **TPS labelling on Folia**: every TPS output carries a `(global region)` tag. The global region only runs global logic and chunks that belong to no region, so the figure being **lower** than the server-wide throughput players actually feel is expected; early in an empty server's life the global-region report also has a gap window, so a briefly near-zero reading does not mean the server is frozen.
- **MSPT on Folia**: `getTickTimes()` exists on that platform but always returns all zeros. The plugin therefore marks MSPT unavailable right at enable (no sampling delay needed); `/perfscope mspt` reports "unavailable (Folia has no global tick timing)".
- **Scheduling on Folia**: adapted via `GlobalRegionScheduler` / `AsyncScheduler`, with `folia-supported: true` declared in `plugin.yml`; JVM-level metrics (memory/CPU/GC/threads) are fully available.

## ⌨️ Commands

| Command | Description |
|------|------|
| `/perfscope` | Full diagnostic (default) |
| `/perfscope all` | Full diagnostic (same as no args) |
| `/perfscope tps` | TPS detailed check + trend chart |
| `/perfscope mspt` | MSPT detailed check + theoretical max TPS |
| `/perfscope entities [world]` | Entity statistics (per-world/by-type Top15) |
| `/perfscope chunks [world]` | Chunk statistics (loaded/force-loaded) |
| `/perfscope memory` | Memory diagnostics (heap/non-heap/GC/usage bar) |
| `/perfscope cpu` | CPU diagnostics (process/system/threads) |
| `/perfscope players` | Player statistics (online/list/ping) |
| `/perfscope world [world]` | World details (clickable navigation) |
| `/perfscope redstone` | Redstone activity (discontinued in v1.1) |
| `/perfscope tileentities` | Tile Entity statistics |
| `/perfscope uptime` | Uptime + JVM info |
| `/perfscope history` | History summary (last ~24h: lowest TPS / peak entities / peak heap) |
| `/perfscope hotspot` | Hotspot localization (entity-density top-3 chunks with coordinates) |
| `/perfscope diagnose` | Smart diagnosis (rule engine: conclusions + parameter-level advice; `diag` stays the full-diagnostics alias) |
| `/perfscope trend [days]` | Trend summary (cross-restart persistent history, default 1 day). Falls back to the in-memory ring and clamps to 1 day when persistence is unavailable; unparsable history rows are reported with their count; the last line reports **data continuity** (any span where the gap between adjacent samples exceeds twice the sampling interval counts as a gap), separating "nothing went wrong in this period" from "there is no data for this period" |
| `/perfscope gc` | GC statistics (per-collector details) |
| `/perfscope report [format]` | Export performance report (html/txt/json) |
| `/perfscope monitor` | Toggle ActionBar live monitor (when collection has stalled it shows "no data for N" instead of stale figures) |
| `/perfscope status` | Plugin self-health (collector alive / module states / history / alerts / collection cost distribution / **optional exports**). The last collection error is shown as a redacted summary (exception type + first line, absolute paths replaced by `<path>`); the full text stays in the console log. The trailing "Optional Exports" section reports the state of the Prometheus endpoint, the cross-server summary and bStats (disabled / running / failed to start, with the reason), plus an action hint when one failed |
| `/perfscope alerts [N]` | Alert history (most recent N, default 20, max 500). Each line gives the time, event type (`open` / `upgrade` / `downgrade` / `resolve` / `refire` / `restore` / `suspend` / `resolved_by_disable`), alert key and description; the last line summarises count / currently active / suspended |
| `/perfscope webhook [status\|test]` | Webhook self-check (v1.4; needs `perfscope.admin` or `perfscope.reload`). `status` shows the channel type, whether the payload is signed, the last delivery result and how many messages the rate limiter dropped; `test` actually sends a probe message and reports the platform's verdict. See "Webhook self-check" below |
| `/perfscope reload` | Reload config file |
| `/perfscope help` | Show command help |

Aliases: `/pscope`, `/perf`; `alerts` also answers to `/perfscope alarm`

> On a proxy network there is also a **proxy-side** command `/pscope network` (run on Velocity,
> provided by the separate
> [`PerfScope-Velocity`](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope-Velocity) plugin);
> it does not exist without that plugin. This backend plugin has no `network` subcommand.

### Webhook self-check (v1.4)

WeCom / Feishu / DingTalk **return HTTP 200 even when the message is rejected**; the error code lives in the response body (`errcode` / `code` / `retcode`). A wrong URL, a bad signature, or a robot removed from the group all look like "success" at the HTTP layer — and the owner's only observable channel is "the group has been silent", which is indistinguishable from "the server is healthy so there is nothing to report". That is exactly why `test` exists: it turns "can this reach the platform?" from *wait for a real incident* into *ask any time*.

- `status` makes no network request at all, it only reports the last result; `test` really posts a message to the group (one per sender every 10 seconds; the result is also written to the console, because an RCON session may already be gone).
- **Failure criterion**: delivered means "HTTP 2xx **and** the body carries no platform error code" → `Delivered: HTTP {0}, and the platform confirmed success`. A non-2xx status prints `Not delivered: HTTP {0}`; a 2xx with a non-success business code prints `the platform rejected it with code {0}`, followed by an actionable next step.
- **Client-side rate limiting**: WeCom / DingTalk 4000 ms, Feishu 700 ms, Discord 2000 ms, OneBot unlimited. A message arriving inside that interval is **dropped outright** and counted in `dropped` (`status` reports that number — it is the only signal that your alerts are being throttled). DingTalk caps at "≤ 20 messages in any 60-second window" and bans for 10 minutes when exceeded, hence the built-in 25% margin.

## 🖥️ Full diagnostic output example

When you run `/perfscope`, the output looks like:

```
=== PerfScope 诊断 ===
服务端: Paper (Paper)
采集时间: 14:35:22
TPS (1m/5m/15m): 20.0 / 19.8 / 19.5
MSPT (avg/min/max): 15.23 ms / 8.10 ms / 28.50 ms
在线玩家: 3 / 20
总实体数: 847
加载区块: 632 (强加载: 4)
--- 服务器级诊断 ---
  世界: world | 实体: 520 | 区块: 380 | 强加载: 4 | 方块实体: 72
  世界: world_nether | 实体: 215 | 区块: 180 | 强加载: 0 | 方块实体: 45
  世界: world_the_end | 实体: 112 | 区块: 72 | 强加载: 0 | 方块实体: 18
内存: 2048MB / 8192MB (25%)
CPU: 进程 12.3% / 系统 35.8%
运行时间: 2 天 6 时 35 分 | 线程: 48 | 插件: 15 | 世界: 3
GC: 42 次 / 5.23 秒
```

This is the `zh` output. With the shipped default `general.language: en` the same command prints the English equivalent (`Server: Paper (Paper)`, `Sampled at:`, `Total entities:`, …). The `Server:` line combines `Bukkit.getServer().getName()` with the server type (e.g. `Paper (Paper)`, `Purpur (Paper)`); on Folia it also appends `[TPS=global region local value]`. Uptime shows at most three units (d / h / m).

## 🔑 Permissions

| Permission Node | Default | Description |
|------|------|------|
| `perfscope.use` | OP | Basic usage permission (view performance data) |
| `perfscope.admin` | OP | Admin permissions (includes all sub-permissions) |
| `perfscope.reload` | OP | Reload config permission |
| `perfscope.export` | OP | Export report permission |
| `perfscope.alert` | OP | Receive in-game alert pushes |

> Proxy networks additionally need the proxy-side node `perfscope.network` (checked by
> `PerfScope-Velocity`). Velocity has no declarative permissions, so without a permission plugin
> this node is available to **nobody** by default — grant it via LuckPerms or similar.

## 🚀 Quick start

> **Download**: [GitHub Releases](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope/releases) (take the topmost entry)

> **How to read the version**: `base-SNAPSHOT-fixN`. `-SNAPSHOT` marks the patch line — it does *not* mean "unfinished"; it is **the only build being maintained**. `N` is the patch number along that line: a higher `fixN` is newer, and you can just swap the jar within a line. Every release is flagged Pre-release, so GitHub's `/releases/latest` will never point at them.

> **This document describes 1.4.x behaviour**. The 1.4.x line is a series of patch releases fixing one class of bug: a healthy reading treated as missing data, or the reverse. No config changes — just swap the jar. The feature set (Prometheus metrics endpoint, `/perfscope webhook status|test`, WeCom / Feishu / DingTalk channels) has been available since 1.4.0. The `alerts.enabled` default and the `entities` / `chunks` default thresholds changed in 1.4.0, so **read "Upgrade notes" below before upgrading from 1.3.x**.

1. Download the latest JAR file
2. Place it in your server's `plugins/` directory
3. Restart the server or use `/plugman load PerfScope`
4. Edit `plugins/PerfScope/config.yml` for custom configuration
5. Use `/perfscope` to view performance data

> Data disclosure: This plugin bundles bStats anonymous usage statistics (**enabled by default**). The plugin ID is **35061** (<https://bstats.org/plugin/bukkit/PerfScope/35061>), so **data is actually being reported**. What gets sent comes in two layers with different granularity:
>
> **Layer A — sent automatically by the bStats library (not individually controllable by this plugin)**: server software type and version, plugin version, OS name and version, CPU core count, **current online player count (exact, not bucketed)**, online/offline mode, and a server UUID (randomly generated, not a server address).
>
> **Layer B — custom charts added by this plugin (bucketed)**: server software type, enabled module combination, UI language, magnitude buckets for entity count / loaded chunks / peak players / max heap, world count, installed plugin count, and webhook channel type.
>
> **Neither layer uploads**: player names, world names, coordinates, chat content, plugin lists, config file contents, alert text, or server addresses. It can be disabled in `plugins/bStats/config.yml` or via `general.bstats-enabled: false` in this plugin's config.yml. Setting `general.bstats-enabled: false` and running `/perfscope reload` stops reporting **immediately** — no restart needed; the "Optional Exports" section of `/perfscope status` shows whether bStats is currently enabled or disabled.

## Upgrade notes (1.3.0 → 1.4.0; nothing to do when upgrading between 1.4.x)

Going from 1.3.0 to 1.4.0, **these are the only changes that alter existing behaviour — everything else is new features or fixes**:

- **`alerts.enabled` ships as `false` instead of `true`.** Alert push (console / in-game / webhook) moves from "on by default" to "opt-in". Collection, `/perfscope` full diagnostics, reports, history and the Prometheus endpoint are unaffected.
  - **Your existing config is never rewritten**: the key is read from your `config.yml` and only falls back to the default when **missing** — it is never merged with the shipped defaults. Servers that wrote `enabled: true` keep alerting.
  - **Who can be affected**: servers that deleted `config.yml` to let it regenerate, and fresh installs that stayed on the defaults.
  - **How to check**: the startup log prints `[PerfScope] Alerts are OFF by default...`, or `/perfscope status` shows the push line as disabled.
  - Enabling steps are in "Alerting is off by default" below.
- **Shipped default thresholds were re-standardised** (defaults and newly generated configs only — never your file): `entities` `2000/3000` → `20000/30000`; `chunks` `1500/2500` → `10000/15000`; the three example worlds in `worlds` become `12000/18000`, `5000/7500`, `3000/4500` (the missing `total_critical_threshold` is now present — without it a world's critical silently fell back to the global threshold). The old defaults assumed a small server, so a normal-sized server fired criticals seconds after startup.
- **The history CSV grows from 7 to 12 columns** (MSPT peak / process CPU / system CPU / GC count / GC time appended). Readers map by column name; columns missing from old files read as "not collected" rather than 0, so the day-of-upgrade data stays readable.
- **Four diagnostic conclusions changed** (same data, different verdict): memory-leak verdicts on windows with missing samples go from CLEAN/HIT to SKIP; the hotspot severity line now follows the warning line you configured; MSPT severity takes the union of "peak" and "average"; servers with invalid thresholds go from "permanently critical" to "skip and state the reason".

## ⚙️ Configuration

> **Note**: the `alerts.webhook.secret` key, the `type: wecom | feishu | dingtalk` channels and the `prometheus:` block below are all provided as of v1.4.0.

Key configuration options (`config.yml`). The values below are the **shipped defaults** — byte-for-byte the same as the `config.yml` packaged into the jar, so copying them changes nothing:

```yaml
general:
  update_interval: 20       # Data collection interval (ticks); legal range 5-1200, out of range falls back to 20
  verbose_startup: true     # Print detailed information at startup
  debug: false
  language: en              # UI language: en (default) / zh; takes effect on /perfscope reload
  bstats-enabled: true      # bStats anonymous statistics, see "Data disclosure" above

tps:
  enabled: true
  warning_threshold: 18.0   # TPS warning threshold
  critical_threshold: 15.0

mspt:
  enabled: true
  warning_threshold: 45.0   # MSPT warning threshold (ms)
  critical_threshold: 50.0

players:
  enabled: true
  warning_threshold: 90     # Player-count warning threshold (% of max players)
  critical_threshold: 98

entities:
  enabled: true
  total_warning_threshold: 20000    # Server-wide entity total
  total_critical_threshold: 30000

chunks:
  enabled: true
  loaded_warning_threshold: 10000   # Loaded chunks per world (NOT a server-wide total)
  loaded_critical_threshold: 15000

memory:
  enabled: true
  heap_warning_threshold: 85
  heap_critical_threshold: 95

cpu:
  enabled: true
  process_warning_threshold: 80.0   # Process CPU usage warning threshold (%)
  system_warning_threshold: 90.0    # System CPU load warning threshold (%)
  hysteresis_margin: 5.0            # Hysteresis band (percentage points): an alert clears only after load falls to threshold-minus-this value, preventing boundary flicker

report:
  auto_export: false
  auto_export_interval: 30  # Auto export interval (minutes)
  format: html
  retention_days: 7         # Report retention days

alerts:
  enabled: false            # Master switch. Default false since v1.4 (alerting is opt-in, see "Alerting is off by default" below)
  console: true             # Console push
  in-game: true             # In-game push (online players with perfscope.alert permission)
  cooldown-seconds: 300     # Cooldown per alert in seconds (0 = no cooldown, still throttled by the collection cycle)
  notify-recovery: true     # Recovery notice (sent when an alert clears)
  notify-mitigation: true   # Mitigation notice: pushed when a critical drops to warning (still a problem, not a recovery)
  debounce-cycles: 3        # Debounce: N consecutive over-threshold cycles before the first push (1 = push immediately)
  recovery-debounce-cycles: 3  # Recovery debounce: N consecutive clean cycles before declaring recovery; 1 = one clean cycle (old behaviour)
  digest-mode: false        # Digest mode: new alerts within one check cycle are merged into a single message (upgrades/re-fires still go out individually)
  unknown-after-minutes: 5  # After a module has been unavailable for N minutes, its alerts move to unknown (no longer counted as "active")
  flap-window-seconds: 180  # Flap window: a "recovery → re-breach" inside this window is treated as the same incident (0 = disable; negative reverts to the default 180)
  repush-delta: 8           # Re-push delta: an active alert is not re-pushed unless its value changes by at least this much, applies to cpu:system only (0 = disable; decimals allowed)
  refire-min-interval-seconds: 60  # Re-fire interval: after a recovery, a re-breach counts as a "re-fire" only within this window (0 = disable re-fire detection; a re-breach is then treated as a normal new alert, still subject to cooldown-seconds; negative reverts to the default)
  daily-summary:
    enabled: false          # Daily summary switch
    time: "08:00"           # Daily summary time (HH:mm)
    timezone: ""            # IANA zone (e.g. Asia/Shanghai). Empty = follow the JVM system zone
  webhook:
    enabled: false          # Webhook push switch (alerts/recoveries/daily summary)
    type: discord           # discord | onebot | wecom | feishu | dingtalk
    url: ""                 # Full webhook URL (token included), paste as-is
    secret: ""              # feishu/dingtalk only; leave empty otherwise. Quote all-digit secrets

history:
  enabled: true
  sample-interval-seconds: 60   # History sampling interval (s); ring covers about 24 hours
  persist: true                 # File persistence (daily CSV; /perfscope trend survives restarts)
  retention-days: 7             # History file retention (days)

hotspots:
  enabled: true
  sample-every-cycles: 30       # Hotspot refresh throttle (one full round every N cycles, ~30s)
  scan-shards: 10               # Incremental scan shards (1 = off; higher = cheaper per tick, slower refresh)
  chunk-warning-threshold: 200  # Per-chunk entity alert threshold (a different unit from the entities total)

prometheus:                     # v1.4, see "Wiring up Prometheus / Grafana"
  enabled: false
  bind: "127.0.0.1"             # Containers / panel hosts must use "0.0.0.0", otherwise unreachable from outside
  port: 8940
  path: "/metrics"
  server-id: ""                 # Cross-server identity label; empty = derived (first world name, else the port)
  auth-token: ""                # Set this whenever you bind 0.0.0.0 and expose it publicly

network:                        # Cross-server summary, see "Cross-server summary"; off by default
  enabled: false
  server-id: ""                 # Must differ per backend; empty = fall back to prometheus.server-id -> port-derived port-<port>
  push-interval-seconds: 10     # Valid range 1-300; out of range falls back to 10. Sent with each packet; the proxy uses 3x this for staleness

# Per-world entity threshold overrides. This block is an **example, not a recommendation**: the three
# worlds sum exactly to the global thresholds above, split 60% overworld / 25% nether / 15% end.
# Rewrite the world names and values for your own server, or delete the whole block.
worlds:
  world:
    entities:
      total_warning_threshold: 12000
      total_critical_threshold: 18000
  world_nether:
    entities:
      total_warning_threshold: 5000
      total_critical_threshold: 7500
  world_the_end:
    entities:
      total_warning_threshold: 3000
      total_critical_threshold: 4500
```

> **The `entities` / `chunks` defaults assume a mid-sized server, not yours**: both are rounded up from the upper end of a normal 60-player Paper server (server-wide entities 5,000-15,000 → 20,000; per-world chunks 3,000-8,000 → 10,000). **Small servers must lower them** — after startup run `/perfscope entities` and `/perfscope chunks` to see your real numbers, then set the threshold to about "normal peak × 1.3".

> **Note (the whitespace trap in `alerts.webhook.secret`)**: no leading or trailing spaces or newlines. Whitespace is part of the signed payload and the plugin deliberately **does not trim** it — one extra space makes signature verification fail, and the platform only ever replies "signature mismatch", never "you have whitespace". Also, an all-digit secret must be quoted (`secret: "123456"`), otherwise YAML parses it as a number and drops it. `url` and `type` *are* trimmed normally.

> **Note (`alerts.daily-summary.timezone`)**: use an IANA name (`Asia/Shanghai`, `UTC`, …); empty means "follow the JVM system zone". **Containers and cloud hosts are often UTC**, in which case `time: "08:00"` actually fires at 16:00 Beijing time — set this explicitly. When it differs from the system zone the plugin names it in the startup log.

### Alerting is off by default (since v1.4)

`alerts.enabled` ships as **false**. Collection, `/perfscope` full diagnostics, reports, history and the Prometheus endpoint all keep working; only the **push** layer waits for your consent — because no single set of shipped thresholds can fit both a small server and a huge one, and defaulting to on means a fresh install gets buried under a wall of criticals that have nothing to do with it.

Enabling takes three steps:

1. Start the server once and write down your real numbers: `/perfscope entities` (server-wide total + per-world distribution), `/perfscope chunks` (chunks per world), `/perfscope` (steady-state TPS / MSPT / memory).
2. Rewrite the thresholds in the `entities` / `chunks` / `memory` / `tps` sections to about "normal peak × 1.3".
3. Set `alerts.enabled` to `true` and run `/perfscope reload`.

> Server owners who already have `enabled: true` in an older config are **unaffected**: config is read from your file and never merged with the shipped defaults.

See `plugins/PerfScope/config.yml` for complete configuration details.

### Cross-server summary (proxy networks)

On a proxy network, each backend can push a small summary to the Velocity proxy so a **separate
proxy-side plugin** shows every backend on one screen:
<https://github.com/sqkl520/Minecraft-server-plugin-PerfScope-Velocity>

```yaml
network:
  enabled: true
  server-id: "survival"       # must be different on every backend
  push-interval-seconds: 10
```

- **`server-id` must be unique per backend.** It is the only field that tells them apart. When left
  empty it is derived as `port-<port>` with a console warning — in a multi-backend network **always**
  set it explicitly, or the proxy will merge several backends into one row.
- **`server-id` has three hard limits, enforced on both ends:** at most **64 characters** (counted in
  characters, so one CJK character is 1), it must not be the reserved word **`unknown`**
  (case-sensitive; `Unknown` is fine), and it must not contain **control characters** (C0 0x00–0x1F,
  C1 0x80–0x9F, DEL 0x7F) or **`§`**. When it breaks any of them, this plugin **refuses to send** and
  names the reason (length / reserved word / unsafe characters, with their code points) plus the
  actual character count and limit — instead of sending it, having the proxy silently drop it, and
  leaving only "cannot parse cross-server summary, check your versions" (which points you at a
  completely unrelated direction).

  > **Why control characters are rejected too**: the proxy **strips** them, so `survival\u0007`
  > collapses onto the same `server-id` as the real `survival`. Whoever reports first wins the
  > identity and the real backend is then rejected as an impostor and **loses every packet
  > permanently**. A `§c` prefix likewise makes the panel show a name you cannot find in config.yml.
- **`server-id` strongly should match the backend's name in `velocity.toml` verbatim (but this is not
  enforced).** The proxy panel shows the union of "names registered in `[servers]`" and "server-ids
  that have sent a packet"; when the two disagree you get **ghost rows** — `velocity.toml` says
  `survival-1` but `server-id` says `survival`, so the panel shows two rows, one "no data" and one
  with numbers. That is the single most common first-install situation mistaken for "the plugin is
  broken". The proxy does **not** reject a mismatch (that would make every existing deployment go
  dark after an upgrade); it only binds each identity to one backend, so backend A impersonating
  backend B's `server-id` is dropped, while a name that merely differs from the backend name is
  still accepted. See the proxy repo's README, section "Source binding".
- **It rides on player connections.** The summary goes over Minecraft's plugin messaging, so a
  backend with **nobody online cannot send**. During those windows the proxy shows "no data",
  not "all good".
- **Reload after changing it** — `/perfscope reload` or a server restart (hot reload works).
- Installing only the backend plugin does nothing: the channel has no consumer.
- **Changing this backend's thresholds does not recolour the proxy panel.** The proxy cannot read
  each backend's `config.yml`, so the TPS / MSPT tiers on `/pscope network` come from **four
  constants hard-coded in the proxy plugin** (`NetworkRenderer`, seeded from the backend's shipped
  defaults). After you retune this server's `tps.*` / `mspt.*` thresholds, the same reading may land
  in different tiers on `/perfscope` and `/pscope network` — when the two disagree, trust the
  **backend** panel, which reads your actual config. Removing the difference means editing those
  proxy-side constants.
- **Players cannot reach this plugin's subcommands through the proxy.** The proxy-side plugin
  registers `/pscope` (aliases `/perfscope`, `/ps`), and Velocity commands take precedence over
  backend ones, so a player typing `/perfscope tps` in game only gets the network panel's usage hint.
  Use the **console**, or write `/perfscope:perfscope tps` with the plugin namespace.

> **On the namespace form** (verified on a real Paper 1.21.4 server): Bukkit registers a command into
> `knownCommands` under the key `<plugin-name>:<command-name>`, where the plugin name comes from
> `plugin.yml`'s `name` (this plugin is `PerfScope`) and the command name from `Command.getName()`
> (`perfscope` / `pscope` / `perf`). Only that **key** resolves: `/perfscope:perfscope tps` and
> `/perfscope:pscope tps` both run, while `/perfscope:tps` does not — `tps` is a subcommand, not a
> registered command name. Measured: `/perfscope:tps` returns `Unknown or incomplete command`,
> `/perfscope:perfscope tps` prints the TPS diagnostics normally.

### Language (i18n)

The plugin ships **two complete message sets — English (default) and Simplified Chinese** — selected by `general.language`:

```yaml
general:
  language: en        # en = English (default), zh = Simplified Chinese
```

- **Switching**: edit `general.language`, then `/perfscope reload`. `en_US`/`en-us` and `zh_CN`/`zh-TW` are normalized to their primary language; anything else warns on the console and falls back to `en`.
- **All-or-nothing**: the active language is published as a single immutable snapshot on each reload, so no single output can mix languages.
- **Custom text**: `plugins/PerfScope/messages.yml` overrides any built-in message. Its first line must declare `language: en` or `language: zh` — **a file whose tag does not match `general.language` is ignored entirely** (so Chinese overrides can never leak into an English UI), and both the console and the reload reply say so explicitly.
- **Placeholders**: messages may contain `{0}`, `{1}`, … filled in by the plugin. Missing arguments leave the placeholder verbatim; nothing throws.
- **Upgrading**: a legacy `messages.yml` with no `language` tag is backed up and regenerated for the current language **if you never customized it**; if it contains customizations it is left untouched and not applied this run (the reload reply tells you), so add the `language:` tag and translate the entries.

> Exceptions (do not follow the language): the `plugin.yml` description, report files already exported, history entries already written (stored in the language they were written in; not re-rendered on switch), and webhook messages already queued at the moment of the switch.

> Note (threshold direction): TPS is a low-is-bad metric — the lower the worse — so it requires `warning_threshold ≥ critical_threshold` (the opposite of high-is-bad metrics such as MSPT or memory; do not invert it by mistake). If inverted, `/perfscope reload` validates and falls back to the default values, logging a "Configuration check: … has its warning/critical thresholds inverted; reverted to the defaults" warning to the console — it will not take effect silently.
>
> Note (thresholds must not be 0): the thresholds of `players`, `entities`, `chunks`, `memory`, `mspt` and `worlds.*.entities.*` must be ≥ 1 (and ≤ 100 for percentage-based ones). A value of 0 is rejected on reload: the value falls back to the default and a warning is logged. The reason is the direction of the predicate: those metrics are high-is-bad, so a threshold of 0 makes the rule **fire permanently and never recover** (with `players.warning_threshold: 0`, 1 player online out of 200 is reported as "close to capacity"). **To turn a metric off, use that module's `enabled: false`, not a zero threshold.** The one exception is `tps.*`: it is a low-is-bad metric (predicate `tps < threshold`), so 0 means "never alert" and stays legal as a way to mute it.
>
> Known behavior (alert cooldown across reload): the alert cooldown table is **not** cleared by `/perfscope reload` (by design, to prevent alert re-pushes on reload); as a side effect, during troubleshooting a genuine alert may be briefly suppressed by a cooldown window left over from before the reload.
>
> Known behavior (alert debounce delay): by default an alert must stay over-threshold for 3 consecutive collection cycles before the first push (`alerts.debounce-cycles`, configurable; 1 = push immediately), adding up to ~3× the collection interval of latency — a deliberate trade for a useful signal instead of a crying-wolf one; level upgrades (warning→critical) bypass both cooldown and debounce and arrive immediately as a single " (level escalated)" message.

## 📊 All monitorable metrics

| Category | Metrics | Description |
|------|------|------|
| TPS | 1m/5m/15m average TPS | Core server health indicator |
| MSPT | avg/min/max MSPT | Per-tick duration (ms), theoretical max TPS |
| Players | online/max/online list (world + ping) | Player load |
| Entities | total/per-world/by-type Top15 | Entity pressure analysis |
| Chunks | loaded/force-loaded/per-world | Chunk load |
| Memory | heap used/max/usage%/allocated/non-heap | JVM memory status |
| CPU | process CPU/system CPU/processors | Processor load (**process CPU reads "unknown" on Windows**, see below) |
| GC | count/time/per-collector | Garbage collection stats |
| Tile Entity | total/per-world | Block entity load |
| Server | uptime/threads/plugins/worlds/JVM | Server basic info |
| Prometheus | `/metrics` text endpoint (v1.4) | Snapshot age / collector degradation / module availability / per-alert state; see "Wiring up Prometheus / Grafana" below |

> Note: **Redstone activity** and **network throughput** monitoring were discontinued in v1.1 (redstone was a stub implementation; network was hardcoded fake data); these metrics and features are no longer provided. The `/perfscope redstone` subcommand is kept as an entry point but only returns a discontinued notice.

> Note (process CPU on Windows): the Windows implementation of `getProcessCpuLoad()` enumerates every process name on each call, measured at **p50 171 ms / p90 257 ms / max 332 ms** of blocking, and it runs on Bukkit's **shared** async pool where it competes with other plugins' async tasks. PerfScope therefore **does not collect process CPU on Windows** — that metric shows "unknown" and `cpu.process_warning_threshold` never fires; system CPU and every other metric work as normal. On Linux / macOS the value comes from `/proc` or an equivalent interface at microsecond cost, so process CPU is collected normally there.

### Wiring up Prometheus / Grafana

With `prometheus.enabled: true` the plugin exposes Prometheus text format (0.0.4) metrics on
`127.0.0.1:8940/metrics`, with no third-party dependencies. Add a scrape job:

```yaml
scrape_configs:
  - job_name: minecraft
    static_configs:
      - targets: ["127.0.0.1:8940"]
```

Beyond TPS/MSPT/memory/entities/chunks, the endpoint exports the plugin's own **trustworthiness
signals** — which is what distinguishes it from a generic MC exporter:

| Metric | Purpose |
|---|---|
| `perfscope_snapshot_age_seconds` | Tells "the server died" apart from "the metrics froze". Most exporters have no equivalent |
| `perfscope_collector_degraded` | Whether collection has gone stale (0/1) |
| `perfscope_module_available{module}` | Per-module availability for the 11 collectors — look here first when a curve breaks |
| `perfscope_alerts_active` / `perfscope_alerts_suspended` | Current state of the alert state machine |
| `perfscope_alert{key,module}` | Per-alert state: `0` = healthy, `1` = warning, `2` = critical. See below |
| `perfscope_tps{period}` / `perfscope_tick_duration_seconds{stat,source}` | Note the unit: tick duration is in **seconds**; multiply by 1000 in Grafana to show MSPT. `source="measured"` is a real measurement; `source="tps_fallback"` is an **estimate** derived from `1000/TPS` (the wall-clock tick interval, which includes the server's sleep, not the tick's compute time) and only appears when the server has no real MSPT API |

#### Three counter-intuitive design decisions behind `perfscope_alert`

None of these are incidental:

1. **Severity travels in the value, not in a label.** Written as `perfscope_alert{severity="warning"}`, a warning→critical upgrade looks to Prometheus like "one series went stale and a brand-new one started", which zeroes `ALERTS_FOR_STATE` — so the carefully chosen `for: 5m` restarts its timer on every level flip and never fires, no matter how good your flap suppression is. As a value the series is stable and an upgrade is just `1 → 2`.
2. **Healthy alerts are exported as 0, not omitted.** Health is an observable fact. Without that line the series vanishes on recovery: you get no `resolved` notification, and `absent()` can no longer distinguish "currently no alerts" from "collection is dead".
3. **Dimensions that cannot be judged are not exported as 0.** The key universe is defined by the collection layer (`MetricsSnapshot.alertLevels`). A key absent from it means that dimension is currently unjudgeable (module disabled, platform unsupported, no data yet) and is **deliberately left out** — emitting 0 for an unmeasured dimension would be a claim that it is healthy.

Which makes an alerting rule like this possible:

```yaml
- alert: PerfScopeTrackingLost
  expr: absent(perfscope_alert{key="tps:global"})
  for: 5m
```

#### Scraping from a container / panel host

**Almost every bug report against comparable exporters is this one thing, so it goes first.**
When a container has its own network namespace, `bind: "127.0.0.1"` inside it binds the
**container's own loopback** — not the host, and not the panel node. A Prometheus running outside
that container cannot reach it, no matter what you try, even when it runs on the very same physical
machine as the MC server.

The diagnosis is a single contrast: scraping from outside gives `connection refused` / a timeout,
while `curl 127.0.0.1:8940/metrics` inside the container returns 200. That combination means the
bind was never changed — it is not the network, not a firewall, and not the plugin failing to start.

> All three issues on the upstream `sladkoff/minecraft-prometheus-exporter` project
> (#36, #123, #275) are this same cause. One reporter's closing comment was
> "I'm such an idiot, it's the first line in the documentation."
> This subsection exists so it does not happen here.

**Rule: when the server runs in a container that has its own network namespace (bridge / custom
network), change `prometheus.bind` to `"0.0.0.0"` first, then pick the target address for your
setup.**

**Two exceptions**: `--network host` (the container shares the host's network namespace, so a
container-side `127.0.0.1` *is* host loopback, and `docker run -p` is ignored entirely in that
mode) and `kubectl port-forward` (the kubelet dials `localhost` from inside the pod's own netns).
In both, `bind: "127.0.0.1"` is scrapeable — there is no need to widen the bind and give up the
loopback-only protection for nothing.

| Deployment | `config.yml` | Scrape target |
|---|---|---|
| Bare metal (no container) | `bind: "127.0.0.1"` | `127.0.0.1:8940` |
| Docker / docker-compose on the same host | `bind: "0.0.0.0"` + publish the port | `<host IP>:8940` |
| Prometheus and MC on the same compose network | `bind: "0.0.0.0"` | the service name, e.g. `mc:8940` |
| Pterodactyl / Pelican | `bind: "0.0.0.0"` + an extra allocation | `<node IP>:<allocated port>` |
| MCSManager | `bind: "0.0.0.0"` + add the port to the instance | `<host IP>:<port>` |
| AMP | `127.0.0.1` (same machine) or `0.0.0.0` | `127.0.0.1:8940` or `<host IP>:<port>` |
| Shared hosting that forbids extra ports | cannot be scraped | see the end of this subsection |

**Bare metal / same machine** — keep the default `bind: "127.0.0.1"` and scrape
`127.0.0.1:8940`. This is the safe default and needs no change.

**Docker / docker-compose** — two options:

- (a) keep `bind: "0.0.0.0"` inside the container and publish the port
  (`docker run -p 8940:8940 ...`, or `ports: ["8940:8940"]` in compose), then scrape
  `<host IP>:8940`;
- (b) when Prometheus runs on the same compose network as the server, set `bind: "0.0.0.0"` and
  scrape the **service name** directly: `mc:8940` — no port publishing at all.

**Pterodactyl (Pelican shares the same panel lineage, so the same applies)** — the panel hands out
host ports as "allocations". The first two steps are the admin's; the rest are yours:

1. the port pool is created per port range under `Admin → Nodes → Allocation`;
2. the allocation is attached to the server under
   `Admin → Servers → [server] → Build Configuration → Assign Additional Ports`;
3. in `config.yml` change `bind` to `"0.0.0.0"` — adding the allocation without changing the bind
   still leaves the endpoint unreachable from outside;
4. **set `prometheus.port` to the port allocated in step 2** — that key decides which port the
   plugin actually listens on, while Wings only forwards the port **recorded in the allocation**.
   **Your allocation is not necessarily 8940** (it comes from an existing entry in the node's port
   pool, not from a number you type in). When the two disagree, Wings forwards to a port nobody is
   listening on: from outside you see `connection refused`, while `curl 127.0.0.1:8940` inside the
   container still answers. **If your allocated port happens to be 8940, leave it alone**;
5. Prometheus scrapes `http://<node IP>:<allocated port>/metrics`.

> **Why you cannot see the "Create Allocation" button**: the client-side button only appears when
> the server's `allocation_limit` is greater than 0, and on a stock panel that value may be `NULL`.
> Until an admin raises the limit, a regular user simply **does not see the entry point** — it is
> not something you are doing wrong, ask the admin.

> **The button can still fail after the limit is raised**: even with `allocation_limit > 0`,
> "Create Allocation" keeps failing unless automatic allocation is enabled **globally** under
> `Admin → Settings → Advanced → "Automatic Allocation Creation"` (config key
> `pterodactyl.client_features.allocations.enabled`, which **defaults to off**). With it off the
> service throws `AutoAllocationNotEnabledException`; with it on but no port range in the node's
> allocation pool, `NoAutoAllocationSpaceAvailableException`.

> **A counter-intuitive Wings behaviour**: Wings binds the **IP recorded on the allocation** — that
> may be a specific address or it may be `0.0.0.0`. So when the allocation records a specific
> non-loopback address, the endpoint can be perfectly reachable from outside while **not**
> reachable from the host's own `localhost`. That is expected, not a bug — scrape the allocation
> IP, not `127.0.0.1`.

**MCSManager** — container instances publish ports from a user-editable list (add the port in the
instance settings); non-Docker instances bind the host port directly, with no publishing involved.
Same rule either way: `bind: "0.0.0.0"` and scrape the host IP plus that port.

**AMP** — instances typically run as native tmux processes, so there is no container network to
cross. With Prometheus on the same machine, `bind: "127.0.0.1"` works; across machines, use
`"0.0.0.0"` plus the host port.

**Shared hosting that genuinely forbids extra ports** — this exists, but it is rare (a survey of 93
provider guides found roughly 2% with a hard "not supported"). If your host really does not allow
extra ports, this endpoint **cannot be scraped from outside**, and the plugin has **no push mode
and no plan to add one**. Use the built-in webhook alerting instead (`alerts.webhook.*`, supporting
Discord / WeCom / Feishu / DingTalk / OneBot): the server sends the alert outbound, so no inbound
port is needed and you get notified without Prometheus.

**Set a token before you open it up.** Binding `0.0.0.0` means anyone who can reach that port can
read player counts, world names and plugin counts. Set a `prometheus.auth-token` and have the
scraper send an `Authorization: Bearer <token>` header:

```yaml
# config.yml
prometheus:
  bind: "0.0.0.0"
  auth-token: "replace-with-a-random-string"
```

```yaml
# prometheus.yml
scrape_configs:
  - job_name: minecraft
    static_configs:
      - targets: ["10.0.0.12:8940"]
    authorization:
      type: Bearer
      credentials: "the-same-random-string"
```

The plugin logs a WARNING whenever it detects a non-loopback bind (it is logged with or without a
token, marked `NO AUTH` in the message when none is set) — seeing that line means the endpoint is
now reachable from outside the container.

**Setting a token but forgetting the header in `prometheus.yml`** does not surface as a clear auth
error: the plugin answers `401` with `WWW-Authenticate: Bearer`, and Prometheus treats **any
non-200 as a failed scrape**, recording `up == 0`. The target just shows DOWN with no readable
reason and looks like a network problem — check that target's scrape error in Prometheus's own
Targets page to find it.

A few conventions worth knowing before reading the data:

- **Uncollected metrics are omitted entirely**, never rendered as `-1`. A missing row shows as a gap
  in Grafana, which is more honest than a line pinned to the floor. On Windows,
  `perfscope_cpu_process_ratio` is simply absent.
- **No `instance` / `job` labels are emitted** — Prometheus attaches its own target labels under
  those names at scrape time, so emitting them would get yours renamed to `exported_instance` and
  leave two competing instances in Grafana. Use `server-id` to tell servers apart.
- **On Folia**, `perfscope_build_info` carries `tps_scope="global_region"`, because TPS there is
  only the global region's local value, not the whole server's.
- The endpoint listens on loopback only by default. Binding it to `0.0.0.0` logs a WARNING: player
  counts, world names and plugin counts are all in there, so set `auth-token` before exposing it.

## ⚡ Performance & overhead (self-tested, not a guarantee)

A performance plugin that cannot explain its own overhead is self-contradictory. The design principle here is **keep heavy work off the main thread**:

- **Async JVM metrics** — memory/CPU/GC/runtime info is read from MXBeans on an async thread and published as a whole snapshot for the main thread to reuse; no long blocking on the main thread. The only disk-related main-thread action is a non-blocking *enqueue* of the history sample once every 60 seconds (an `offer` that drops-and-counts when the queue is full); the actual writing is batched on the `perfscope-history-writer` daemon thread;
- **Main thread does lightweight Bukkit reads only** — TPS/MSPT/players every cycle; entities/chunks every 5 cycles and tile entities every 7 are **built-in constants**; hotspot chunks are scanned **incrementally in shards**: one round still covers every loaded chunk, but it is split into `hotspots.scan-shards` pieces (default 10) spread across several collection cycles, cutting per-cycle cost to about 1/10 (a full round completes every 30 cycles by default; other cycles reuse the last complete round);
- **Guarded player-layer pushes** — the per-second ActionBar push only runs while a player has monitor on, and skipped (not crashed) the moment they disconnect.

**Measured (JFR, 90-second window, build under test: a 2026-10-18 master snapshot, *not* the v1.2 release; empty server + 1 bot / `view-distance=5` / ~121 loaded chunks)**:

| Metric | Value |
|---|---|
| **Samples** containing a `cn.perfscope` frame | 37 / 4394 = **0.84%** |
| Of those, on async threads (JVM metric collection) | 36 / 37 |
| Main thread (Server thread) | 1 hit out of 19 samples (Wilson 95% CI ≈ 0.9%–24.6%) |

**What this number is, and what it is not** (every line matters):

- It is a **share of samples** in the thread-time composition — **not a CPU percentage**. The denominator is a count of JFR samples, not CPU time.
- It does **not** translate into a TPS or tick-latency impact. No A/B run and no tick-duration comparison were done, so 0.84% cannot be converted into "N TPS lost".
- **96.75% of the samples in that window (4251 / 4394) came from eight idle I/O threads blocking in native code** — `HttpClient-SelectorManager` ×2, `FileSystemWatchService`, `HTTP-Dispatcher`, `RCON Listener`, `Netty Server IO #0/#1/#2`, about 531 samples each. They consume almost no CPU (parked in `WEPoll.wait` / `GetQueuedCompletionStatus`), so the sample total mostly reflects how often idle threads were sampled, not who is doing work. 0.84% is computed over a denominator dominated by idle threads.
- The main thread contributed only **19 samples with 1 hit**. The Wilson 95% interval is roughly 0.9%–24.6% — **not enough evidence to conclude anything**, in either direction.
- The measurement is from the **2026-10-18 05:14 build**, which predates the hotspot full-world sweep commit (21:39 the same day) and the CSV persistence commit (02:17 the next day). So it is **not the v1.2 release build**. The `MetricsCollector.java:656` in the sampled stack is the line number of *that* source tree (the `world.getLoadedChunks()` call inside `collectChunks`); in the current tree that method sits at a different line — which by itself shows the sampled binary and the repository HEAD were not the same code. The table therefore does **not** cover v1.2's new main-thread paths.
- An earlier draft reported 110 frame *lines* ≈ 2.5%. That counted **frame lines as samples**: one call chain (`getProcessCpuLoad0 → getProcessCpuLoad() → collectCPU → lambda$collectJvmAsync$5 → safeCollect`) spans 3 `cn.perfscope` lines, inflating the result ~3×. Every number here is now counted **per sample block**.

**Known main-thread cost points** (listed honestly, not quantified):

- Every 5 cycles (5 s by default) one `world.getLoadedChunks()` per world, which allocates a chunk array. The *only* main-thread hit in the table above lands exactly there (`CraftWorld.getLoadedChunks ← collectChunks`). **Measured on 2026-11-10** at high load: at 4,835 chunks this method accounts for 34.8% of plugin main-thread samples (the plugin overall is 0.481% of main-thread samples), capping the achievable saving at about **0.042 ms/tick** — two orders of magnitude below the measurement noise, so it was deliberately **left alone** (reasons in the section below);
- Every 30 cycles (30 s by default) a **full sweep of every loaded chunk** (hotspot location): `getEntities()` plus a per-chunk `HashMap` for the dominant type. This is the heaviest main-thread section in the plugin. **Now measured**, see below;
- Once per collection cycle, a `history.size()` cap check (`ConcurrentLinkedDeque.size()` is an O(n) traversal; the ring holds 300 entries, so ~300 node visits per second);
- Every 60 s, one non-blocking history enqueue plus the in-memory ring-buffer write on the main thread.
- **Alert-state persistence**: this used to be synchronous main-thread I/O (`AlertService.persistState()` writing a temp file with `Files.write` and then an atomic `Files.move`). In the 2026-10-25 busy-load sample, **5 of 22** main-thread hits landed on that path (`checkCycle ← persistState ← Files.write`), second only to the chunk/entity sweeps. **That path now hands the write to a single-writer daemon thread** (the state snapshot is still taken on the main thread; only open/write/move moved to the `perfscope-alert-state-writer` daemon thread). The 5-of-22 figure comes from the build *before* that change; the new build has not been re-measured.

**Not yet measured**: high-load P99 (5000 entities / 2000 chunks), GC count and pause impact, heap retention, startup cost, A/B comparison.

### Collection-cost self-monitoring (v1.3.0+, checkable in-game)

`/perfscope status` now reports the **main-thread collection cost distribution** directly, so you no longer need an external profiler to see it:

```
Collection cost: p50 0ms / p95 54ms / max 127ms (66 samples, main thread)
5 cycles exceeded 50ms (1 tick) - the collector is eating into tick budget
```

**How to read the three numbers** (this matters):

- **`p50`** is the normal case. On an idle test server it is **0ms** — most collection cycles do almost nothing (the cycles that reuse caches).
- **`p95` / `max`** are the "collision ticks". Collection is throttled in tiers: entities and chunks every 5 cycles, tile entities every 7, hotspots every 30. The least common multiple of those periods decides when several of them fire together. The measured idle-server `max` is **127ms (~2.5 ticks)**, landing on the cycle where all four coincide.
- **The over-budget count** is the frequency. 5 of 66 samples exceeded 50ms, i.e. about **7.6% of cycles** go past one tick.

**Reading only one of them misleads**: catching `max` on a collision tick makes it look like "127ms every second"; reading only `p50` makes it look like "no overhead at all". The three together are the only interpretable picture.

**Known scale boundaries** (honest, not a guarantee):

| Scale | Collection p50 / p95 / max | Evidence grade | Note |
|---|---|---|---|
| 147 chunks / 5 entities | 0 / **1** / **4ms** | **A** | idle baseline; reproducible via `/perfscope status` |
| 2,723 chunks / 1,913 entities | 0 / **8** / **13ms** | **A** | `forceload` + bulk summon via data pack |
| 4,835 chunks / 8,222 entities | 1 / **17** / **22ms** | **A** | same method; two independent runs agreed (22ms / 22ms) |
| ~11,000 chunks (before partitioning) | ~66.6ms | **B** | historical baseline, **no longer applicable** to current code |
| ~50,000 entities | — | **C** | never measured; expected well below the old figure after partitioning |

**The most important thing about this table**: collection cost grows **far more slowly with scale**
than early estimates suggested. An early benchmark measured 66.6ms at 11k chunks and the
"50k entities would be 100ms+" figure was extrapolated from it — but after v1.3.0's hotspot
partitioning, the 8,222-entity tier tops out at **22ms**. Partitioning spreads the heaviest sweep
across several collection cycles, so the old model of "scale up → per-cycle cost rises linearly"
no longer holds.

**What the grades mean**:

- **A** — measured with a reproducible script at **fixed parameters**; another machine run with the
  same parameters should land on the same order of magnitude (the load and JFR harnesses do not ship
  with the source — see "Reproduce" at the end of this section).
- **B** — measured once with a dedicated method, but **on an older build**; not applicable to current code.
- **C** — never run at the target scale. **Do not make decisions on it.**

**The boundary of these numbers (you must know this)**: the load is `forceload`-ed chunks plus
bulk-summoned armour stands on **empty terrain** — no real players, no redstone, no chunk
generation pressure. A real large server's main-thread pressure is **far higher** than this test
environment. So "22ms" means "**PerfScope's own collection cost at 8000 entities**", not
"a large server only stutters 22ms in total".

**What was deliberately not done**: no phase offsets, no chunk-period change. Scattering only
helps if *each module on its own* stays under one tick — partitioning is what makes that
precondition actually hold.

**One optimisation evaluated and rejected** (2026-11-10): replacing `world.getLoadedChunks()` in
`collectChunks` with a cheaper API. Line-level JFR attribution did confirm it is the plugin's
single heaviest main-thread item (34.8% of plugin main-thread samples; 95.4% of those land on that
one line). It was dropped for three reasons:

1. **The gain is below the measurement noise** — the whole plugin is only 0.481% of main-thread
   samples, so the ceiling is **0.042 ms/tick**; and the Wilson 95% interval on 65/38,905 is ±25%,
   so the change could not be verified even if it worked.
2. **Neither replacement API is usable** — on Paper 1.20.4 `getChunkCount()` counts chunks at
   `>= BLOCK_TICKING` while `getLoadedChunks()` counts `>= FULL`, so **the chunk count would be
   systematically under-reported**; and `getForceLoadedChunks()` calls `getChunkAt` with
   `load=true` per forced chunk, which **triggers chunk loading** — a diagnostic plugin must not
   change the world's load state.
3. **An A/B with every collector disabled made the tick *slower*, 57.5ms → 65.9ms** — the
   instrument cannot resolve "all off", so removing 35% of it cannot be verified in principle.

The full measurement record (raw JFR samples, per-round figures, how each verdict was reached) is
internal development documentation and does not ship with the source, so this section gives only
the conclusions and a reproducible method.

Reproduce: `tools/perfscope-jfr-overhead.ps1` (counts per sample block, requests both `jdk.ExecutionSample` and `jdk.NativeMethodSample`, isolates Server thread with a Wilson interval, prints the tested jar's version and SHA-256; **excludes `cn.perfscope.shaded.*`** — that is the shaded bStats network stack, and counting it as plugin overhead inflates the number: with every collector disabled the residue was still 6.46%).
The conclusions of the full executable minimal measurement set (three load tiers, A/B baseline,
artifact format) are folded into this section; the load harness itself does not ship with the
source, so there is no in-repo path to point at.

> Caveat: the table above is a **magnitude reference** from one shared dev machine (empty server + 1 bot, `view-distance 5`, ~121 loaded chunks, 90-second window) — not a performance guarantee and not representative of your server. The test load is only **2%–5%** of the 2000–5000-chunk target (121 chunks vs 2000–5000, a 16–41× gap). If you observe abnormal overhead, report it with a `/spark profiler` link.

## 🚫 Boundaries & what this plugin does not do

An honest scope statement — the following are things this plugin does **not** do; pair it with other tools as needed:

1. **No root-cause profiling** —— It narrows down *which* metric is abnormal (a suspect range), but does not produce method-level flame graphs; use `/spark profiler` to actually locate the cause of lag.
2. **No long-term time-series platform** —— History **is persisted** (enabled by default, see `history.persist`): an in-memory ring buffer holds ~24 hours (queryable via `/perfscope history`), and daily CSV files are written to `plugins/PerfScope/history/history-<date>.csv`, kept for 7 days by default (`history.retention-days`); `/perfscope trend` can look back across restarts. What it does **not** do: weekly/monthly trend analysis, or replacing an external monitoring stack (Prometheus/Grafana) — hook one up if you need long-term retention. **Network-wide aggregation** is not in this plugin either; it is handled by the separate proxy-side plugin [`PerfScope-Velocity`](https://github.com/sqkl520/Minecraft-server-plugin-PerfScope-Velocity). This plugin only ships the summary out (see "Cross-server summary").
3. **Limited MSPT spike-detection window** —— Values come from Paper `getTickTimes()`, a rolling window (roughly the last 100 ticks); a spike that already scrolled out of the window may not be reflected, so "did it just lag?" is not always answerable.
4. **No automatic remediation** —— The plugin only observes, alerts and exports reports; it never performs any intervention on its own (no restarts, no entity cleanup, no config changes).
5. **Alerts are debounced** —— By default an alert needs 3 consecutive over-threshold collection cycles before it is pushed (`alerts.debounce-cycles`, configurable), adding up to ~3× the collection interval (about 3 seconds by default) of latency; a deliberate trade to suppress threshold-flicker noise — set `debounce-cycles` to 1 if you need instant delivery.

## 📦 Dependencies

- Paper 1.20.4+
- Java 17+

## 🔨 Build

```bash
mvn clean package
```

The JAR file will be generated in the `target/` directory.

The repository ships unit tests (JUnit 5, `src/test/java`); `mvn clean package` runs them before packaging:

```bash
mvn test                        # tests only
mvn test -Dtest=CsvLayoutTest   # a single test class
mvn clean package -DskipTests   # build without tests
```

Test dependencies are `test`-scoped and never enter the final JAR.

For the current test count, read the `Tests run: …` line at the end of `mvn test` rather than
counting `@Test` annotations in the source: the latter also counts conditionally skipped cases
(e.g. OS-gated or real-socket platform tests). That is how the badge number is produced.

## ⚖️ License

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)

This project is licensed under the [GNU Affero General Public License v3.0](https://www.gnu.org/licenses/agpl-3.0.html) (AGPL-3.0) starting from v1.1. See the LICENSE file in the repository root for the full text.

In short:
- Anyone may freely use this plugin, including commercially — no fee and no additional permission required;
- Any distribution (modified or not, commercial or not) must retain the copyright notice and license text, and be licensed as a whole under AGPL-3.0;
- Running this plugin as a network service (e.g. on your server for players) requires offering the Corresponding Source to users (AGPL-3.0 §13).

Version note: v1.0.0 and earlier released versions remain perpetually under GPL-3.0 and are unaffected by this change; AGPL-3.0 applies starting from v1.1.