#!/usr/bin/env node
/*
 * CHANGELOG 门禁（PerfScope 专用）
 *
 * 判据来源：D:/Projects/docs/CHANGELOG写作规范.md §8（911 行那版）
 * 姊妹工具：本仓 tools/check-docs.mjs 管「产品文案不含喵字 / 门禁状态 / 测试数字」，
 *          两者不重叠：那个管文档与代码的一致性，这个管 CHANGELOG 自身的排版与内容边界。
 *
 * 为什么要单独写一个而不是复用规范里给的 bash 片段：
 *   规范 §8.2 已经列出旧 bash 版的 5 个实测缺陷（标题尾日期规则与 [YANKED] 冲突、
 *   `sort|uniq -d` 报不出重复次数、版本号 slice 偏移吃掉首位、内部词表只写「门禁」…）。
 *   这里按规范正文重新实现，并且每条判据配一个自检用例。
 *
 * 用法：
 *   node tools/check-changelog.mjs                      检仓库根 CHANGELOG.md
 *   node tools/check-changelog.mjs --file <路径>
 *   node tools/check-changelog.mjs --strict             把 warning 也判失败
 *   node tools/check-changelog.mjs --selftest           只跑自检
 *   node tools/check-changelog.mjs --json               机器可读输出
 *   node tools/check-changelog.mjs --repo <path>        指定仓库根（CI 与 local-gate 用）
 *
 * 退出码：0 = PASS，1 = 有违规，2 = 输入缺失或自检失败。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * 仓库根。`--repo` 必须在这里解析，不能在下面的 main() 里：
 * checkChangelog 是同步函数，C9 死链与 C11 pom 检查都在它内部直接读 REPO，
 * 等 main() 拿到参数时已经晚了。本仓其余门禁（check-docs / check-bstats-buckets /
 * check-readme-version）都支持 --repo，这个漏了，于是 local-gate.ps1 传 --repo 时
 * 它仍查本仓库——在 CI 或换机器下路径解析失败会被读成"通过"。
 */
const REPO_ARG_AT_LOAD = (() => {
  const a = process.argv.slice(2);
  const i = a.indexOf('--repo');
  return i >= 0 && a[i + 1] ? a[i + 1] : null;
})();
const REPO = path.resolve(REPO_ARG_AT_LOAD ?? path.join(HERE, '..'));

// ---------------------------------------------------------------------------
// 规则常量（全部取自规范正文，每条带出处）
// ---------------------------------------------------------------------------

/** §3.2 分类白名单。8 个，用不上的整节不写。 */
const ALLOWED_H3 = new Set([
  'Fixed', 'Added', 'Changed', 'Deprecated', 'Removed', 'Security', 'Issues', 'Upgrade notes',
]);

/**
 * §2.2 / §规则：版本号的正则。
 *
 * 必须允许 `-SNAPSHOT-fixN`（本项目实际版本号形态），也允许 `[YANKED]` 后缀。
 * 不允许 `v` 前缀：规范 §2.2 实测 `## [v1.4.4]` 会导致 CI 一行都抓不到。
 *
 * 后缀必须**以字母开头**（`SNAPSHOT` / `rc` / `beta`），不能是数字。
 * 这一条是自检逼出来的：`(?:-[A-Za-z0-9.-]+)?` 会把区间写法 `1.4.4-1.4.5`
 * 当成"版本 1.4.4 带后缀 -1.4.5"而放行。区间不是版本号，而且这类标题的
 * 提取结果会静默变成占位符。加一个字母开头的要求即可排除，且不影响任何真实版本号。
 */
const VER_IN_BRACKETS = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z][A-Za-z0-9.-]*)?$/;

/**
 * §2.4 / §8.1「日期是单日 ISO，不是区间、不是 10-17」。
 *
 * 标题形态：`## [版本] — 主题 — YYYY-MM-DD` 或 `## [版本] — YYYY-MM-DD`。
 * 只要标题里有日期，就必须是这个形态；没有日期只允许出现在 Unreleased /
 * 或明确标注 [YANKED] 的历史条目（规范 §2.1 的四种合法写法之一含 [YANKED]，
 * 但它仍带日期，所以这里不额外放行无日期）。
 */
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/;

/** §8.1 / §规则4：标题里不许出现的内部编号。 */
const INTERNAL_NUMBERS = [
  { re: /\bWave\s*\d+/i, name: 'Wave N' },
  { re: /\bround\s*\d+/i, name: 'roundN' },
  { re: /\bUPHELD\b/, name: 'UPHELD' },
  { re: /\bP[0-9]-[0-9A-Za-z]+/, name: 'P1-S3 这类内部优先级编号' },
  { re: /第\s*[0-9]+\s*轮/, name: '第 N 轮' },
  { re: /\bAgent\b/, name: 'Agent' },
  { re: /编排者/, name: '编排者' },
  { re: /锐评/, name: '锐评' },
  { re: /流水账/, name: '流水账' },
  { re: /\bS[0-9]+-A\b/, name: 'S2-A 这类内部切片号' },
];

/**
 * §8.1「没有一处 `docs/...` 路径引用（仓库里不存在）」。
 *
 * 规范 §5.2 把「内部文档路径」列为「一律移出」的第 6 类，并实测本仓有 23 处死链。
 * 判据：出现 `docs/<数字>-<字母>…/*.md` 或 `docs/<名>/<名>.md` 形态且仓库里没有该目录。
 */
const DOCS_PATH = /(?:^|[\s`(])(docs\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.md)/g;

/**
 * §8.2 旧 bash 版只写「门禁」一个词，把 dsh 里用户可见的「门禁框」全报成误报。
 * 这里的词表只放**只可能出现在过程记录里**的词，且判据是「密度」不是「出现」（§8.3 第 [9] 项）。
 */
const PROCESS_WORDS = ['变异存活', '编排者', '锐评', 'javap', 'BUILD SUCCESS'];

/** 每段正文里这些词出现超过这个数就算泄漏（§8.3 第 [9] 项给的门槛是 3）。 */
const PROCESS_WORD_THRESHOLD = 3;

// ---------------------------------------------------------------------------
// 单文件校验
// ---------------------------------------------------------------------------

function checkChangelog(text, opts = {}) {
  // opts.fs === false 时跳过依赖真实文件系统的检查（C9 死链、C11 pom 版本）。
  // 自检用这种模式：它构造的是合成文本，那些路径与 pom 在本机不存在或不对应，
  // 留着会让每个自检用例都多出无关的 warning，把真正的期望值淹掉。
  const useFs = opts.fs !== false;
  const problems = [];
  const warnings = [];
  const lines = text.split('\n');

  const push = (rule, line, detail) => problems.push({ rule, line, detail });
  const warn = (rule, line, detail) => warnings.push({ rule, line, detail });

  // ---- H2 段落切分：这是后续所有检查的基础 ----
  //
  // 只认 `## ` 开头。规范 §2.6 说明：不带 `[版本]` 的裸 `##` 会被 CI 提取器
  // 算进上一段（因为提取器只以 `## [` 为边界），所以裸 `##` 本身要判违规。
  const h2s = [];
  lines.forEach((l, i) => {
    if (l.startsWith('## ')) h2s.push({ line: i, text: l });
  });

  // ---- C1：版本号唯一性（§3.6，A 级，后果是 Release 正文静默截断）----
  //
  // 这是整份规范里最重要的一条。CI 的 awk 在第一个匹配的 `## [` 开始、
  // 遇到下一个 `## [` 就停，所以同一个版本号开两次就会丢弃后半部分。
  // 规范实测：1.1.0 开 10 次 → 丢 92%，1.3.0 开 14 次 → 丢 89%。
  const verCount = new Map();
  for (const h of h2s) {
    const m = /^## \[([^\]]+)\]/.exec(h.text);
    if (!m) continue;
    const v = m[1];
    if (!verCount.has(v)) verCount.set(v, []);
    verCount.get(v).push(h.line + 1);
  }
  for (const [v, ls] of verCount) {
    if (ls.length > 1) {
      push('C1-DUPLICATE-VERSION', ls[0],
        `版本 ${v} 被开了 ${ls.length} 个 ## 标题（行 ${ls.join(', ')}）。`
        + 'CI 提取器遇到第二个 ## [ 就停，后半部分不会出现在 Release 页');
    }
  }

  // ---- C2：裸 `##` 标题（§2.6，A 级）----
  //
  // 不带 `[` 的 `##` 会让提取器把它算进上一段。规范给的例子：
  // `## 1.3.0 流水账索引` 会被吞进 1.4.4 的提取结果。
  for (const h of h2s) {
    if (!h.text.startsWith('## [')) {
      push('C2-BARE-H2', h.line + 1,
        `裸 ## 标题（没有 [版本号]）：${JSON.stringify(h.text.trim())}。`
        + 'CI 不把它当分段边界，它的内容会被算进上一段');
    }
  }

  // ---- C3：标题形态与日期（§2.1 / §2.4）----
  for (const h of h2s) {
    const t = h.text.trim();
    if (!t.startsWith('## [')) continue; // 已由 C2 报过
    const m = /^## \[([^\]]+)\](.*)$/.exec(t);
    if (!m) continue;
    const ver = m[1];
    const rest = m[2];

    if (ver === 'Unreleased') {
      // §3.4：Unreleased 不能加主题和日期
      if (rest.trim() !== '') {
        push('C3-UNRELEASED-HAS-SUFFIX', h.line + 1,
          `## [Unreleased] 后面不该有内容（实际：${JSON.stringify(rest.trim())}）。`
          + '规范 §3.4：加了主题和日期它就从「待发布池」变成了某个版本的又一段');
      }
      continue;
    }

    // §2.2：不允许 v 前缀
    if (/^v/.test(ver)) {
      push('C3-V-PREFIX', h.line + 1,
        `版本号带 v 前缀（${ver}）：规范 §2.2 实测 CI 一行都抓不到`);
      continue;
    }
    // 版本号形态
    if (!VER_IN_BRACKETS.test(ver)) {
      push('C3-BAD-VERSION-FORM', h.line + 1,
        `方括号里不是合法版本号：${JSON.stringify(ver)}`);
    }

    // 已发布版本必须有单日 ISO 日期
    const body = rest.replace(/\[YANKED\]/g, '').trim();
    if (!ISO_DATE.test(body)) {
      push('C3-NO-ISO-DATE', h.line + 1,
        `已发布版本的标题里没有单日 ISO 日期（YYYY-MM-DD）：${JSON.stringify(t)}`);
    } else {
      // §2.1 的形态是 `## [版本号] — 主题 — YYYY-MM-DD`：**日期在最后**。
      // 省略主题时是 `## [版本号] — YYYY-MM-DD`（主题为空，日期仍是最后一段）。
      //
      // 为什么要单独查这条：第一版只查了「标题里有没有 ISO 日期」，于是
      // `## [1.4.4] — 2026-11-15 — 关掉的模块不再输出 0`（日期在中间）被判 PASS。
      // 12 份合并稿里 11 份都是这么写的，门禁一个都没拦住——这是典型的
      // 「判据存在但抓不到实际错法」，比没有判据更危险（它给了虚假的安心）。
      //
      // 判据：去掉版本号方括号与 [YANKED] 后，按 em dash 切段，
      // 最后一段必须是 ISO 日期。只有一段时它就是日期（无主题）。
      //
      // 切分用 `/\s*—\s*/` 而不是 `/\s+—\s+/`：标题去掉 `## [版本]` 之后
      // 剩下的部分以 ` — ` 开头（前面没有空白），要求前置空白会整串不切，
      // 于是 `## [1.4.4] — 2026-11-15` 被判成「日期不在最后」——自检当场抓到了。
      const segments = body.split(/\s*—\s*/).map((s) => s.trim()).filter(Boolean);
      const last = segments[segments.length - 1] || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(last)) {
        push('C3-DATE-NOT-LAST', h.line + 1,
          `日期不在标题最后一段（规范 §2.1 形态是 \`## [版本号] — 主题 — YYYY-MM-DD\`）：`
          + `${JSON.stringify(t)}。`
          + `切段后最后一段是 ${JSON.stringify(last)}，应为 YYYY-MM-DD`);
      }
    }
    // §2.4：不许日期区间、不许 10-17 这种省略年份
    if (/～|~|\d{4}年/.test(body) || /\d{1,2}\/\d{1,2}/.test(body)) {
      push('C3-DATE-RANGE', h.line + 1,
        `标题里用了日期区间或非 ISO 写法：${JSON.stringify(t)}。`
        + '规范 §2.4：一个版本只有一个发布时刻，区间描述的是工作跨度');
    }

    // §8.1：主题里不许内部编号
    for (const { re, name } of INTERNAL_NUMBERS) {
      if (re.test(rest)) {
        push('C3-INTERNAL-NUMBER-IN-TITLE', h.line + 1,
          `标题里出现内部编号「${name}」：${JSON.stringify(t)}`);
      }
    }
  }

  // ---- C4：Unreleased 唯一且置顶（§3.4，A 级）----
  const unrelLines = h2s.filter((h) => /^## \[Unreleased\]/.test(h.text)).map((h) => h.line + 1);
  if (unrelLines.length > 1) {
    push('C4-MULTIPLE-UNRELEASED', unrelLines[1],
      `## [Unreleased] 出现 ${unrelLines.length} 次（行 ${unrelLines.join(', ')}）。`
      + '规范 §3.4：整个文件只允许一个，它唯一用途是「发布前攒改动」');
  }
  if (unrelLines.length === 1 && h2s.length > 0 && h2s[0].line + 1 !== unrelLines[0]) {
    push('C4-UNRELEASED-NOT-FIRST', unrelLines[0],
      '## [Unreleased] 不在最上方（第一个 H2 是 ' + JSON.stringify(h2s[0].text.trim()) + '）');
  }

  // ---- C5：`###` 白名单（§3.2，B 级）----
  const h3s = [];
  lines.forEach((l, i) => {
    if (l.startsWith('### ')) h3s.push({ line: i, title: l.slice(4).trim() });
  });
  for (const h of h3s) {
    if (!ALLOWED_H3.has(h.title)) {
      push('C5-H3-NOT-WHITELISTED', h.line + 1,
        `分类 ${JSON.stringify(h.title)} 不在 8 个白名单里。`
        + `允许：${[...ALLOWED_H3].join(' / ')}`);
    }
    // §3.2：分类标题后不加主题
    if (/\s+[—–-]\s+/.test(h.title)) {
      push('C5-H3-HAS-TOPIC', h.line + 1,
        `分类标题后跟了主题：${JSON.stringify(h.title)}。`
        + '主题应写进条目的加粗开头，否则同段会出现两个 ### Added');
    }
  }

  // ---- C6：同段内分类不重复（规则 1 / §8.3 [7]）----
  const seenInSection = new Map();
  let curSectionStart = 0;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) {
      seenInSection.clear();
      curSectionStart = i;
      continue;
    }
    if (!lines[i].startsWith('### ')) continue;
    const title = lines[i].slice(4).trim();
    if (!ALLOWED_H3.has(title)) continue; // 非白名单已由 C5 报
    if (seenInSection.has(title)) {
      push('C6-DUPLICATE-H3-IN-SECTION', i + 1,
        `同一版本段内 ${JSON.stringify(title)} 出现两次（首次在第 ${seenInSection.get(title)} 行，`
        + `本段起始第 ${curSectionStart + 1} 行）`);
    } else {
      seenInSection.set(title, i + 1);
    }
  }

  // ---- C7：已发布段落不得为空（§8.3 [8]）----
  //
  // 空段会让文件变长、扫读变慢；Keep a Changelog 明确要求删掉空节。
  // 判据：从该 `##` 到下一个 `##` 之间，除了标题行与空行，没有任何内容行。
  for (let k = 0; k < h2s.length; k++) {
    const start = h2s[k].line;
    const end = k + 1 < h2s.length ? h2s[k + 1].line : lines.length;
    if (/Unreleased/.test(h2s[k].text)) continue; // 待发布池允许为空
    const hasContent = lines.slice(start + 1, end).some((l) => l.trim() !== '' && l.trim() !== '---');
    if (!hasContent) {
      push('C7-EMPTY-SECTION', start + 1,
        `空段：${JSON.stringify(h2s[k].text.trim())}`);
    }
  }

  // ---- C8：内部流程词密度（§8.3 [9]）----
  //
  // 词表只放不可能出现在用户可见文案里的词。规范提醒过：旧 bash 版把「门禁」写进词表，
  // 结果 dsh 项目里用户可见的「门禁框」被全报成误报（实测 6 处）。
  //
  // 判据是**出现次数**而不是**出现行数**：同一行里堆四次和分散在四行，
  // 对读者造成的噪声是一样的。第一版写成数行数，于是「一行写四次」被放过，
  // 自检用例当场抓到了这个偏离。
  for (const w of PROCESS_WORDS) {
    let count = 0;
    for (const l of lines) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      count += (l.match(new RegExp(escaped, 'g')) || []).length;
    }
    if (count > PROCESS_WORD_THRESHOLD) {
      push('C8-PROCESS-WORD-DENSITY', 0,
        `内部流程词「${w}」出现 ${count} 次（阈值 ${PROCESS_WORD_THRESHOLD}）。`
        + '过程记录应移进 DEVLOG，产品事实才留 CHANGELOG');
    }
  }

  // ---- C9：仓库外死链（§5.2 第 6 类 / §8.1）----
  if (useFs) {
    lines.forEach((l, i) => {
      for (const m of l.matchAll(DOCS_PATH)) {
        const rel = m[1];
        const abs = path.join(REPO, rel);
        if (!fs.existsSync(abs)) {
          push('C9-DEAD-DOCS-LINK', i + 1,
            `指向仓库内不存在的路径 ${rel}（GitHub 上点开是 404）`);
        }
      }
    });
  } else {
    // 自检模式下仍要能被测到：凡是 `docs/xx/yy.md` 形态一律报，不做存在性判断。
    lines.forEach((l, i) => {
      for (const m of l.matchAll(DOCS_PATH)) {
        push('C9-DEAD-DOCS-LINK', i + 1, `指向 docs/ 下路径 ${m[1]}（自检模式：不做存在性判断）`);
      }
    });
  }

  // ---- C10：CI 提取模拟（§8.3 [11]）----
  //
  // 对每个已发布版本跑一次真的提取，确认结果里有正文。
  // 这条能抓到「标题写对了但段内是空的」这类问题。
  for (const [v] of verCount) {
    if (v === 'Unreleased') continue;
    const extracted = simulateExtract(lines, v);
    const hasBody = extracted.some((l) => /^(>|-|\*|\*\*|[A-Za-z])/.test(l.trim()) && l.trim() !== '');
    if (!hasBody) {
      push('C10-EXTRACT-EMPTY', 0,
        `CI 提取 ${v} 的结果里没有正文（模拟 build.yml 的 awk）`);
    }
  }

  // ---- C11：pom 版本有对应段落（§8.3 [10]）----
  //
  // 自检时走 opts.pomVersion：这条规则原本是 `useFs === false` 直接跳过，
  // 于是它**一次都没有被自检覆盖过**——把整条规则删掉、或把判据写反，
  // 自检仍然 22/22 全绿。注入版本号之后它变得可测，且不必依赖真实 pom.xml。
  //
  // 为什么是 warning 而不是 problem：开发中间态（pom 已 bump、段还没写）是合法的；
  // 但 `--strict` 会把它升级为失败，发布前用 `--strict` 跑一遍即可拦住。
  const injectedVersion = typeof opts.pomVersion === 'string' ? opts.pomVersion : null;
  if (injectedVersion !== null) {
    if (!verCount.has(injectedVersion)) {
      warn('C11-POM-VERSION-NO-SECTION', 0,
        `pom.xml 版本是 ${injectedVersion}，但 CHANGELOG 里没有 ## [${injectedVersion}] 段`);
    }
  } else if (useFs) {
    const pomPath = path.join(REPO, 'pom.xml');
    if (fs.existsSync(pomPath)) {
      const pom = fs.readFileSync(pomPath, 'utf8');
      const pm = /<version>([^<]+)<\/version>/.exec(pom);
      if (pm) {
        const pv = pm[1].trim();
        if (!verCount.has(pv)) {
          warn('C11-POM-VERSION-NO-SECTION', 0,
            `pom.xml 版本是 ${pv}，但 CHANGELOG 里没有 ## [${pv}] 段`);
        }
      }
    }
  }

  return { problems, warnings };
}

/**
 * 模拟 `build.yml` 的提取器（规范 §2.2 抄了那 9 行 awk）。
 *
 * 为什么要在这里重写一遍而不直接调脚本：这个门禁要在没有 CI 的环境下也能跑，
 * 而「提取器会怎么切段」是 C1/C2/C10 三条判据的根据。把逻辑抄一份在这里，
 * 一旦 CI 那边改了，这里会立刻不一致——这是有意的摩擦点，比两边都静默好。
 */
function simulateExtract(lines, version) {
  const out = [];
  let started = false;
  for (const l of lines) {
    if (l.startsWith('## [')) {
      if (started) break;
      // 规范 §2.2 抄的是 awk 的 `substr($0, 5)` —— awk 的字符串下标从 1 起算，
      // 所以第 5 个字符是 `[` 之后的第一位。JS 的 slice 从 0 起算，等价写法是 slice(4)。
      // 这个差一位如果照抄会得到空字符串，于是 C10 对每个版本都报"提取结果没有正文"——
      // 自检的第一版就是这么被抓出来的（基线全红）。
      const rest = l.slice(4);
      const i = rest.indexOf(']');
      if (i > 0 && rest.slice(0, i) === version) started = true;
    }
    if (started) out.push(l);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 自检
// ---------------------------------------------------------------------------
//
// 期望值全部写死成字面量。本项目踩过的坑：期望值从被检验对象推导，
// 会让「把判定表改坏」这种变异照样全绿。

function runSelftest() {
  const cases = [];
  const base = () => [
    '## [Unreleased]',
    '',
    '### Fixed',
    '',
    '- **某问题修好了。** 影响：全部。验证：`/perfscope status`。',
    '',
    '## [1.4.4] — 补丁版 — 2026-11-15',
    '',
    '### Fixed',
    '',
    '- **某问题修好了。** 影响：全部。验证：`/perfscope status`。',
    '',
    '### Upgrade notes',
    '',
    '- 直接替换 jar。',
    '',
  ].join('\n');

  const expect = (name, text, wantRules, wantWarnRules = [], opts = {}) => {
    // 自检一律关掉依赖文件系统的检查（C9 的死链存在性、C11 的 pom 读取）。
    // C9 在自检模式下仍有判据（凡是 docs/xx/yy.md 形态一律报），只是不做存在性判断；
    // C11 用注入的 pomVersion 测，它读的是合成值而不是真实 pom.xml。
    const { problems, warnings } = checkChangelog(text, { fs: false, ...opts });
    const got = [...new Set(problems.map((p) => p.rule))].sort();
    const gotW = [...new Set(warnings.map((w) => w.rule))].sort();
    const want = [...new Set(wantRules)].sort();
    const wantW = [...new Set(wantWarnRules)].sort();
    const ok = JSON.stringify(got) === JSON.stringify(want)
      && JSON.stringify(gotW) === JSON.stringify(wantW);
    cases.push({ name, ok, want, got, wantW, gotW });
  };

  // 0. 基线零违规
  expect('基线合规', base(), []);

  // C1 版本号唯一性
  expect('版本号重复两次', base() + '\n## [1.4.4] — 又一段 — 2026-11-16\n\n### Fixed\n\n- x。\n',
    ['C1-DUPLICATE-VERSION']);

  // C2 裸 H2
  expect('裸 ## 标题', base() + '\n## 1.3.0 流水账索引\n\n内容。\n', ['C2-BARE-H2']);

  // C3 标题形态
  expect('Unreleased 带主题', base().replace('## [Unreleased]', '## [Unreleased] — 2026-11-24 — 主题'),
    ['C3-UNRELEASED-HAS-SUFFIX']);
  expect('版本号带 v 前缀', base().replace('## [1.4.4]', '## [v1.4.4]'),
    ['C3-V-PREFIX']);
  expect('已发布版无日期', base().replace('## [1.4.4] — 补丁版 — 2026-11-15', '## [1.4.4] — 补丁版'),
    ['C3-NO-ISO-DATE']);
  // 日期必须在最后一段（§2.1 形态 `## [版本号] — 主题 — YYYY-MM-DD`）。
  //
  // 第一版只查「有没有 ISO 日期」不查位置，于是 `版本 — 日期 — 主题` 被判 PASS。
  // 12 份合并稿里 11 份都是这个错，门禁一个都没拦住——判据存在却抓不到实际错法，
  // 比没有判据更危险。这条用例就是把它钉死。
  expect('日期不在最后', base().replace('## [1.4.4] — 补丁版 — 2026-11-15',
    '## [1.4.4] — 2026-11-15 — 补丁版'), ['C3-DATE-NOT-LAST']);
  // 反向：省略主题时 `## [1.4.4] — 2026-11-15` 合规（日期仍是最后一段）
  expect('省略主题合规', base().replace('## [1.4.4] — 补丁版 — 2026-11-15', '## [1.4.4] — 2026-11-15'), []);
  // 日期写成区间时，`last` 是 `10-17` 而不是 ISO 单日，所以两条判据都会报。
  // 不是重复：C3-DATE-RANGE 说"这不是单日"，C3-DATE-NOT-LAST 说"日期位置也不对"，
  // 修法同一个（改成 `主题 — YYYY-MM-DD`），但报两处能让作者知道要同时改两件事。
  expect('日期写成区间', base().replace('2026-11-15', '2026-10-16 ～ 10-17'),
    ['C3-DATE-RANGE', 'C3-DATE-NOT-LAST']);
  expect('标题含 Wave', base().replace('## [1.4.4] — 补丁版', '## [1.4.4] — Wave 5'),
    ['C3-INTERNAL-NUMBER-IN-TITLE']);
  expect('标题含 round', base().replace('## [1.4.4] — 补丁版', '## [1.4.4] — round2 收尾'),
    ['C3-INTERNAL-NUMBER-IN-TITLE']);

  // C4 Unreleased 唯一性
  //
  // 两个 Unreleased 必然也触发 C1（重复版本号）——两者是同一个根因的两个视角，
  // 期望值里都要写。不是重复报错：C1 说"CI 会截断"，C4 说"Unreleased 只能有一个"，
  // 修法不同（C1 要求合并，C4 要求它唯一且置顶）。
  expect('两个 Unreleased', '## [Unreleased]\n\n### Fixed\n\n- a。\n\n' + base(),
    ['C1-DUPLICATE-VERSION', 'C4-MULTIPLE-UNRELEASED']);
  expect('Unreleased 不在最上', '## [1.4.4] — 2026-11-15\n\n### Fixed\n\n- a。\n\n## [Unreleased]\n\n### Fixed\n\n- b。\n',
    ['C4-UNRELEASED-NOT-FIRST']);

  // C5 H3 白名单
  expect('中文分类名', base().replace('### Fixed', '### 修复'), ['C5-H3-NOT-WHITELISTED']);
  expect('分类后带主题', base().replace('### Fixed', '### Fixed — 某主题'),
    ['C5-H3-NOT-WHITELISTED', 'C5-H3-HAS-TOPIC']);

  // C6 同段重复分类
  expect('同段两个 Fixed', base().replace('### Upgrade notes',
    '### Fixed\n\n- 又一条。\n\n### Upgrade notes'), ['C6-DUPLICATE-H3-IN-SECTION']);

  // C7 空段
  //
  // 空段同时会触发 C10（提取结果无正文）——空段在 CI 眼里就是"这个版本没有说明"。
  expect('空段落', base() + '\n## [1.4.5] — 2026-11-20\n\n',
    ['C7-EMPTY-SECTION', 'C10-EXTRACT-EMPTY']);

  // C8 流程词密度（阈值 3，写 4 次即触发）
  expect('流程词超阈值', base() + '\n变异存活 变异存活 变异存活 变异存活。\n',
    ['C8-PROCESS-WORD-DENSITY']);
  // 反向：恰好 3 次不触发
  expect('流程词恰好阈值内', base() + '\n变异存活 变异存活 变异存活。\n', []);

  // C9 死链
  expect('仓库外死链', base() + '\n详见 `docs/01-reviews/x.md`。\n', ['C9-DEAD-DOCS-LINK']);

  // C10 提取结果为空
  expect('提取结果为空', '## [1.4.4] — 2026-11-15\n',
    // 这一条同时触发 C7（空段）与 C10（提取无正文）
    ['C7-EMPTY-SECTION', 'C10-EXTRACT-EMPTY']);

  // 反向：合法主题 + [YANKED] 不该误报
  expect('YANKED 合规', base() + '\n## [1.0.0] — 2026-06-07 [YANKED]\n\n### Fixed\n\n- x。\n', []);

  // ---- C3-BAD-VERSION-FORM ----
  //
  // 这条规则此前**零自检覆盖**：把 VER_IN_BRACKETS 改成 /.*/ 或整条删掉，自检仍 22/22 全绿。
  // 它挡住的是「方括号里不是合法的 主.次.修订」——比如少写一段、写成日期、写成范围。
  // 为什么重要：CI 提取器按标题逐字匹配版本号，形态不合法的那一段永远提取不到，
  // Release 正文静默变成占位符，而文件本身看起来完全正常。
  expect('版本号少写一段', base().replace('## [1.4.4]', '## [1.4]'),
    // 同时触发 C3-NO-ISO-DATE，因为替换后标题整体变了只剩 `## [1.4] — 补丁版 — 2026-11-15`
    // 仍是带日期的，所以只有这一条。
    ['C3-BAD-VERSION-FORM']);
  expect('版本号写成日期', base().replace('## [1.4.4] — 补丁版 — 2026-11-15', '## [2026-11-15] — 补丁版 — 2026-11-15'),
    ['C3-BAD-VERSION-FORM']);
  expect('版本号带范围', base().replace('## [1.4.4]', '## [1.4.4-1.4.5]'),
    ['C3-BAD-VERSION-FORM']);
  // 反向：项目真实用过的两种形态都必须合法
  expect('SNAPSHOT 版本号合法', base().replace('## [1.4.4]', '## [1.4.5-SNAPSHOT-fix4]'), []);

  // ---- C11：pom 版本有对应段落 ----
  //
  // 同样此前零覆盖（fs:false 直接跳过）。现在注入 pomVersion 来测。
  expect('pom 版本无对应段（warn）', base(), [], ['C11-POM-VERSION-NO-SECTION'],
    { pomVersion: '9.9.9' });
  expect('pom 版本有对应段（不 warn）', base(), [], [], { pomVersion: '1.4.4' });
  // 必须是**整段版本号相等**，不能是子串命中。否则 pom 写 1.4 会匹配到 `## [1.4.4]`，
  // 于是"版本号少写一段"这种真实错法被静默放过。
  expect('pom 版本只是子串（仍 warn）', base(), [], ['C11-POM-VERSION-NO-SECTION'],
    { pomVersion: '1.4' });

  const failed = cases.filter((c) => !c.ok);
  return { cases, failed };
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function main() {
  const argv = process.argv.slice(2);
  const argOf = (flag, dflt) => {
    const i = argv.indexOf(flag);
    return i !== -1 && argv[i + 1] ? argv[i + 1] : dflt;
  };
  const has = (flag) => argv.includes(flag);
  const AS_JSON = has('--json');
  const STRICT = has('--strict');

  if (has('--selftest')) {
    const { cases, failed } = runSelftest();
    if (!AS_JSON) {
      console.log('CHANGELOG 门禁 —— 自检');
      console.log('');
      for (const c of cases) {
        console.log(`  ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
        if (!c.ok) {
          console.log(`       期望 ${JSON.stringify(c.want)} / warn ${JSON.stringify(c.wantW)}`);
          console.log(`       实际 ${JSON.stringify(c.got)} / warn ${JSON.stringify(c.gotW)}`);
        }
      }
      console.log('');
      console.log(`SELFTEST: ${failed.length === 0 ? 'PASS' : 'FAIL'} (${cases.length - failed.length}/${cases.length})`);
    } else {
      console.log(JSON.stringify({ selftest: { total: cases.length, failed: failed.length, cases } }, null, 2));
    }
    if (failed.length > 0) process.exit(2);
    if (!has('--file')) return;
  }

  const file = argOf('--file', path.join(REPO, 'CHANGELOG.md'));
  if (!fs.existsSync(file)) {
    console.error(`MISSING INPUT: ${file}`);
    process.exit(2);
  }
  const text = fs.readFileSync(file, 'utf8');
  const { problems, warnings } = checkChangelog(text);

  if (AS_JSON) {
    console.log(JSON.stringify({ file, problems, warnings }, null, 2));
  } else {
    const h2Count = text.split('\n').filter((l) => l.startsWith('## ')).length;
    const verSet = new Set();
    for (const l of text.split('\n')) {
      const m = /^## \[([^\]]+)\]/.exec(l);
      if (m) verSet.add(m[1]);
    }
    console.log('CHANGELOG 门禁（判据来源：CHANGELOG写作规范.md）');
    console.log(`  文件  : ${path.relative(process.cwd(), file)}`);
    console.log(`  行数  : ${text.split('\n').length}`);
    console.log(`  H2    : ${h2Count} 个标题，${verSet.size} 个不同版本号`);
    console.log('');

    if (problems.length > 0) {
      const byRule = new Map();
      for (const p of problems) {
        if (!byRule.has(p.rule)) byRule.set(p.rule, []);
        byRule.get(p.rule).push(p);
      }
      for (const [rule, ps] of byRule) {
        console.log(`  ${rule} (${ps.length})`);
        for (const p of ps.slice(0, 6)) {
          console.log(`    :${p.line}  ${p.detail}`);
        }
        if (ps.length > 6) console.log(`    …还有 ${ps.length - 6} 条`);
      }
      console.log('');
    }
    if (warnings.length > 0) {
      console.log(`  WARN (${warnings.length})`);
      for (const w of warnings) console.log(`    ${w.rule}  ${w.detail}`);
      console.log('');
    }

    const failed = problems.length > 0 || (STRICT && warnings.length > 0);
    console.log(`CHANGELOG: ${failed ? 'FAIL' : 'PASS'} (${problems.length} violation, ${warnings.length} warning)`);
    process.exit(failed ? 1 : 0);
  }
  process.exit(problems.length > 0 || (STRICT && warnings.length > 0) ? 1 : 0);
}

main();
