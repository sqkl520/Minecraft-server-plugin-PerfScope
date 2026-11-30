#!/usr/bin/env node
/**
 * CHANGELOG / RELEASES 合规门禁
 *
 * 判据来源：同目录上一级的
 *   - CHANGELOG写作规范.md   （管仓库内 CHANGELOG.md）
 *   - Release说明写作规则.md （管 GitHub Release 正文 / RELEASES.md）
 *
 * 为什么是 Node 而不是规范里那段 bash：
 *   规范 §8.2 的 check-changelog.sh 用 grep -oE / awk 拼装，实测有三个问题——
 *     [a] §2.1 明确允许 `## [1.0.0] — 2026-06-07 [YANKED]`，但 [2] 项要求标题以日期结尾，
 *         把规范自己承认的合法写法判成 FAIL（已在本文件对应项修正）；
 *     [b] 第 [2] 项的 `$` 锚点在 CRLF 文件上需要依赖 `[[:space:]]*` 兜住 `\r`，
 *         换个 grep 实现就会漏报；
 *     [c] 版本号唯一性用 `sort | uniq -d` 丢掉了"出现几次"，只能报"重复"不能报"重复几次"。
 *   这些问题在 Node 里都不存在，且能同时跑自检（--selftest）。
 *
 * 用法：
 *   node tools/check-docs.mjs changelog <文件>        检 CHANGELOG.md
 *   node tools/check-docs.mjs release  <文件>          检 RELEASES.md / Release 正文
 *   node tools/check-docs.mjs changelog <文件> --json  机器可读输出
 *   node tools/check-docs.mjs --selftest               只跑自检
 *
 * 退出码：0 = 全部 PASS，1 = 有违规，2 = 输入缺失或自检失败。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ---------------------------------------------------------------------------
// 规则常量
// ---------------------------------------------------------------------------

/**
 * 两份文档共用的 `###` 分类白名单。
 *
 * 顺序即规则要求的顺序：Fixed → Added → Changed → 其它 → Upgrade notes。
 * `Issues` 只对 CHANGELOG 合法（Release 侧要求不开小节，写进正文末尾）。
 */
const ORDERED = ['Fixed', 'Added', 'Changed', 'Deprecated', 'Removed', 'Security'];
const UPGRADE = 'Upgrade notes';
const ISSUES = 'Issues';

/**
 * 内部流程词。出现在面向用户的文档里，说明作者在跟评审者说话。
 *
 * 两条设计约束，都是踩出来的：
 *   1. 词要够长、够专有。只写「门禁」会把用户可见的「门禁框」（dsh 里的一个对话框的名字）
 *      一起报出来——实测 6 处全是误报。所以写成「门禁通过」「门禁修复」这种流程说法。
 *   2. 不列「验证」「测试」这类正常中文词。它们既是流程词也是产品词，
 *      在正文里出现是合理的，靠脚本分不出来，留给人工判断。
 */
const INTERNAL_TERMS = [
  'Wave ', 'round1', 'round2', 'UPHELD', '锐评', '编排者',
  '门禁通过', '门禁修复', '门禁前置', '补门禁', '门禁结论', '跑门禁', '门禁有效性',
  '变异存活', '第五波次', '红队审查', '结构钉', '返工',
];

/**
 * 版本号：允许 `1.4.5-SNAPSHOT-fix4` / `0.1.6-SNAPSHOT-fix26` / `2.3.1`。
 * 后缀必须允许连字符（`-SNAPSHOT-fix4` 有两个 `-`）。
 *
 * 后缀必须**以字母开头**（`SNAPSHOT` / `rc` / `beta`），不能是数字。
 * 这一条是 [14] 逼出来的：放宽成 `[A-Za-z0-9.-]+` 会把区间写法 `1.4.4-1.4.5`
 * 当成「版本 1.4.4 带后缀 -1.4.5」而放行——区间不是版本号，而且这类标题的
 * 提取结果会静默变成占位符。加一个字母开头的要求即可排除，不影响任何真实版本号。
 *
 * ⚠️ **这个正则只用于判罚（[14]），不能用于「这行是不是版本段」**。
 * 曾经它两处共用，后果是：一个形态不合法的标题（`1.0.0+build.5`、`1.4`、区间）
 * 被 sectionVersion 判成「不是版本段」→ 整段被 parseSections 丢弃 →
 * 该段里全部 10 条判据（死链、内部词、空段、分类白名单……）**一条都不跑**，
 * 输出却是 PASS，且「N 个 ## 段」的计数照样把它算进去，看不出被跳过。
 * 实测：`## 1.0.0+build.5 — Wave 11 编排者 2026-11-28 ～ 2026-11-29` 在 release
 * 模式下只报出 [10]，[3] 日期区间与 [4] 内部编号双双静默消失。
 * 分离之后：宽松的 SEGMENT_VERSION_RE 负责「认出来」，严格的 VERSION_RE 负责「判罚」。
 */
const VERSION_RE = /^\d+\.\d+\.\d+(?:-[A-Za-z][A-Za-z0-9.-]*)?$/;

/**
 * 「这一行看起来像不像一个版本段」——故意宽松。
 *
 * 判据只有两条：以数字开头、至少含一个点。够把 `1.4.5-SNAPSHOT-fix4`、
 * `1.0.0+build.5`、`1.4`、`1.4.4-1.4.5`、`1.2.3-1` 全部认成版本段，
 * 于是它们各自进入 [14] 去被判罚，而不是整段消失。
 *
 * 为什么不再宽松一点（比如「非空即可」）：RELEASES 的标题是 `## 加粗大标题` 这种
 * 合法的非版本段，放宽到非空会把它们全部当成版本段，反而制造新误报。
 */
const SEGMENT_VERSION_RE = /^\d[^\s]*\./;

/**
 * 仓库内死链：`docs/<...>/<文件>.md` 形态，且仓库里没有这个路径。
 *
 * 规范 §5.2 把「内部文档路径」列为「一律移出」的第 6 类，§8.1 的自检清单
 * 也写着「没有一处 `docs/...` 路径引用（仓库里不存在）」。
 * 死链在 GitHub 上点开是 404，而克隆下来的仓库里根本没这个目录。
 *
 * 两条实测出来的边界，都是第一版踩的：
 *
 * 1. **路径可以是任意层深**。第一版写死 `docs/<一层>/<文件>.md`，于是
 *    `docs/06-tasks/research/v140-01-cpu-async-blocking.md` 这类三层路径
 *    一条都匹配不到。拿本仓库历史 CHANGELOG 回放：28 处 docs 引用里漏 5 处（17.9%）。
 *
 * 2. **前面不能只认 ASCII 空白**。第一版用 `(?:^|[\s`(])`，于是中文文档里最常见的
 *    「详见docs/a/b.md。」「（docs/a/b.md）」「「docs/a/b.md」」全部漏掉——
 *    中文标点不在 `\s` 里。改用「前面不是路径字符」这个反向条件，
 *    对任何语言、任何标点都成立。
 */
const DOCS_PATH_RE = /(?:^|[^A-Za-z0-9_./-])(docs\/[A-Za-z0-9_./-]*[A-Za-z0-9_-]\.md)/g;

const H2_RE = /^## (.*)$/;
const H3_RE = /^### (.*)$/;
const ISO_DATE_TAIL = /[0-9]{4}-[0-9]{2}-[0-9]{2}[ \t]*$/;

// ---------------------------------------------------------------------------
// 解析
// ---------------------------------------------------------------------------

/** 去掉行尾 CR，兼容 CRLF。 */
const strip = (s) => s.replace(/\r$/, '');

/**
 * 把文档切成版本段。
 * 只有 `## [` 开头的行才是段边界——这是 build.yml 提取器的判据（规范 §2.2）。
 */
function parseSections(text) {
  const lines = text.split('\n').map(strip);
  const sections = [];
  const preamble = [];
  let cur = null;
  let inFence = false;

  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) inFence = !inFence;

    // 前言（第一个 `##` 之前的内容）也要留下。
    // 之前直接丢弃，于是「前言里链了 docs/aa/bb.md」这类死链永远查不到——
    // 而前言是 README 式导读最常放链接的地方。
    const h2 = !inFence && H2_RE.exec(line);
    if (h2) {
      cur = { lineNo: i + 1, title: h2[1].trim(), raw: line, h3: [], body: [] };
      sections.push(cur);
      return;
    }
    if (cur) {
      const h3 = !inFence && H3_RE.exec(line);
      // 每行都记自己的**真实行号**与是否在代码块里。
      // 旧实现只存字符串，靠 `s.lineNo + idx` 反推行号——而 `###` 行进的是 h3
      // 不是 body，于是 idx 与真实偏移差一个「段内 ### 个数」。实测 3 个 ###
      // 时报 L10、真实 L13。行号错位的门禁比没有门禁更糟：人会照着去改错地方。
      if (h3) cur.h3.push({ lineNo: i + 1, name: h3[1].trim() });
      else cur.body.push({ text: line, lineNo: i + 1, fence: inFence });
    } else {
      preamble.push({ text: line, lineNo: i + 1, fence: inFence });
    }
  });
  return { sections, preamble };
}

/**
 * 取一个 `##` 段的版本号。
 *
 * 两类文件的标题形态不同，这是为什么不能共用一套正则：
 *   CHANGELOG → `## [1.4.6] — 主题 — 2026-11-28`（方括号是 CI 提取器的判据）
 *   RELEASES  → `## 0.1.6-SNAPSHOT-fix26`（纯版本号，其余内容在正文）
 *
 * 返回 { version, rest } 或 null（表示这一行不是版本段）。
 */
function sectionVersion(raw, kind) {
  if (kind === 'changelog') {
    const v = bracketVersion(raw);
    return v === null ? null : { version: v, rest: raw };
  }
  // RELEASES：`## ` 后第一个空白分出的词必须是**像**版本号的东西。
  //
  // 用 SEGMENT_VERSION_RE（宽松）而不是 VERSION_RE（严格）：这条只回答
  // 「要不要把它当成版本段继续检查」。形态对不对由 [14] 判罚。
  // 用严格版会让不合法形态的段整段消失，连带关掉该段的全部判据。
  const body = raw.replace(/^## /, '').trim();
  const first = body.split(/[\s—]/)[0];
  if (!SEGMENT_VERSION_RE.test(first)) return null;
  return { version: first, rest: body };
}
function bracketVersion(raw) {
  if (!raw.startsWith('## [')) return null;
  // `## [` 是 4 个字符（# # 空格 [）。规范里那段 awk 写 substr($0,5) 是 awk 的 1 起算，
  // 对应 JS 的 slice(4)。写成 slice(5) 会丢掉版本号首位（1.4.6 → .4.6）。
  const rest = raw.slice(4);
  const i = rest.indexOf(']');
  if (i <= 0) return null;
  return rest.slice(0, i);
}

// ---------------------------------------------------------------------------
// 检查
// ---------------------------------------------------------------------------

/**
 * 从仓库的 pom.xml 取 `<version>`。
 *
 * 只取第一个 `<version>` 是不够的——pom 里 `<dependency>` 也带 version，而依赖块通常
 * 排在项目版本之后。这里取 `<modelVersion>` 之后、第一个不在 `<dependency>` /
 * `<parent>` / `<properties>` 块里的 `<version>`。实测 PerfScope 的 pom：
 * 第 28 行是项目版本，第 73 行起才是依赖。
 *
 * 取不到时返回 null（不是空串）——「读不到」与「版本是空」是两件事。
 */
function readPomVersion(root) {
  const p = path.join(root, 'pom.xml');
  if (!fs.existsSync(p)) return null;
  let text;
  try { text = fs.readFileSync(p, 'utf8'); } catch { return null; }
  // 去掉注释，避免被注释里的 <version> 误导
  text = text.replace(/<!--[\s\S]*?-->/g, '');
  const deps = /<(dependencies|dependencyManagement|parent|properties|plugins|pluginManagement)>[\s\S]*?<\/\1>/g;
  const slim = text.replace(deps, '');
  const m = /<version>\s*([^<\s]+)\s*<\/version>/.exec(slim);
  return m ? m[1] : null;
}

function check(text, kind, opts = {}) {
  const findings = [];
  // lines 只保留前 5 个行号用于展示，total 记全量，避免几百行输出淹掉结论
  const add = (rule, msg, lines) => {
    const all = lines || [];
    findings.push({ rule, msg, lines: all.slice(0, 5), total: all.length });
  };
  const { sections, preamble } = parseSections(text);
  const isChangelog = kind === 'changelog';

  const allowedH3 = new Set([...ORDERED, UPGRADE, ...(isChangelog ? [ISSUES] : [])]);

  // [1] 版本号唯一：同一版本号只允许一个 ## 标题（规范 §3.6，A 级）
  const seen = new Map();
  for (const s of sections) {
    const v = sectionVersion(s.raw, kind)?.version;
    if (!v || v === 'Unreleased') continue;
    if (!seen.has(v)) seen.set(v, []);
    seen.get(v).push(s.lineNo);
  }
  for (const [v, lns] of seen) {
    if (lns.length > 1) {
      add('1', `版本号 [${v}] 出现 ${lns.length} 次（提取器只取第一段，其余静默丢失）`, lns);
    }
  }

  // [2] 已发布版本标题必须以 ISO 单日结尾（允许其后跟 [YANKED]）
  // 只对 CHANGELOG 适用：RELEASES 的标题是纯版本号，本来就没有日期。
  if (isChangelog) {
    for (const s of sections) {
      const v = sectionVersion(s.raw, kind)?.version;
      if (v === null || v === undefined || v === 'Unreleased') continue;
      // 去掉尾部 [YANKED] 再判——规范 §2.1 明确允许这个标记
      const withoutYanked = s.raw.replace(/[ \t]*\[YANKED\][ \t]*$/, '');
      if (!ISO_DATE_TAIL.test(withoutYanked)) {
        add('2', '已发布版本的标题行尾不是 ISO 单日日期', [s.lineNo]);
      }
    }
  }

  // [3] 日期不许区间 / 斜杠 / 中文年月
  for (const s of sections) {
    if (sectionVersion(s.raw, kind) === null) continue;
    if (/～|~|[0-9]{4}年|[0-9]{1,2}\/[0-9]{1,2}/.test(s.raw)) {
      add('3', '标题里是日期区间或非 ISO 写法（一个版本只有一个发布时刻）', [s.lineNo]);
    }
  }

  // [4] 标题不含内部流程编号
  for (const s of sections) {
    if (sectionVersion(s.raw, kind) === null) continue;
    const hit = INTERNAL_TERMS.filter((w) => s.raw.includes(w));
    if (hit.length) add('4', `标题含内部编号：${hit.join('、')}`, [s.lineNo]);
  }

  // [5] 不带方括号的 ## 标题（会被吞进上一段，规范 §2.6，A 级）
  // 只对 CHANGELOG 适用：RELEASES 的标题形态本来就是 `## 0.1.6-SNAPSHOT-fix26`，没有方括号。
  if (isChangelog) {
    for (const s of sections) {
      if (sectionVersion(s.raw, kind) === null) {
        add('5', `## 标题不带 [版本号]，会被上一段吞掉：「${s.title}」`, [s.lineNo]);
      }
    }
  }

  // [6] Unreleased 唯一且置顶（只有 CHANGELOG 要求）
  if (isChangelog) {
    const unrel = sections.filter((s) => sectionVersion(s.raw, kind)?.version === 'Unreleased');
    if (unrel.length > 1) {
      add('6', `## [Unreleased] 出现 ${unrel.length} 次（只允许一个）`, unrel.map((s) => s.lineNo));
    }
    const first = sections.find((s) => sectionVersion(s.raw, kind) !== null);
    if (unrel.length === 1 && first && sectionVersion(first.raw, kind)?.version !== 'Unreleased') {
      add('6', '## [Unreleased] 不在最上方', [unrel[0].lineNo]);
    }
  }

  // [7] ### 白名单 + 不带主题
  const badTitles = [];
  for (const s of sections) {
    for (const h of s.h3) {
      if (!allowedH3.has(h.name)) {
        // 区分两种：自创分类，还是「分类 — 主题」
        const base = h.name.split(/\s+—\s+|\s+-\s+/)[0].trim();
        const why = allowedH3.has(base)
          ? `分类标题后带了主题（应写进条目，「${h.name}」）`
          : `不在白名单里（「${h.name}」）`;
        badTitles.push({ lineNo: h.lineNo, why });
      }
    }
  }
  if (badTitles.length) {
    // 按「不合规标题名」聚合，避免几百行输出淹掉真正的结论
    const byName = new Map();
    for (const b of badTitles) {
      if (!byName.has(b.why)) byName.set(b.why, []);
      byName.get(b.why).push(b.lineNo);
    }
    const top = [...byName].sort((a, b) => b[1].length - a[1].length);
    add('7', `${badTitles.length} 个 ### 标题不合规（${byName.size} 种）`, []);
    for (const [why, lns] of top.slice(0, 6)) {
      findings.push({ rule: '7', msg: `${lns.length} 处：${why}`, lines: lns.slice(0, 3) });
    }
    if (top.length > 6) {
      findings.push({ rule: '7', msg: `…… 另有 ${top.length - 6} 种，用 --json 看全量`, lines: [] });
    }
  }

  // [8] 同一段内分类不重复（规范规则 1）
  for (const s of sections) {
    const counts = new Map();
    for (const h of s.h3) counts.set(h.name, (counts.get(h.name) || 0) + 1);
    for (const [name, n] of counts) {
      if (n > 1) {
        add('8', `同一版本段内「### ${name}」出现 ${n} 次`, s.h3.filter((h) => h.name === name).map((h) => h.lineNo));
      }
    }
  }

  // [9] 已发布段落不得为空
  for (const s of sections) {
    const v = sectionVersion(s.raw, kind)?.version;
    if (v === null || v === undefined || v === 'Unreleased') continue;
    const meaningful = s.body.filter((l) => l.text.trim() && !/^---[ \t]*$/.test(l.text));
    if (meaningful.length === 0) add('9', '版本段是空的', [s.lineNo]);
  }

  // [10] 分类顺序（会阻断，exit 1）
  //
  // 这条注释原本写「只报，不阻断；规范 §3.1 是 C 级」，与实现矛盾——
  // 红队实测 `### Added` 排在 `### Fixed` 之前时 exit 1。
  // 现在按实现如实描述：顺序在 `Release说明写作规则.md` §2.4 有明确表格
  // （Fixed 排第一是刻意的，与 Keep a Changelog 默认顺序相反），是真实要求；
  // 只是 `CHANGELOG写作规范.md` §8.1 的自检清单漏了这一条。已在那份补上。
  for (const s of sections) {
    const names = s.h3.map((h) => h.name).filter((n) => ORDERED.includes(n));
    const rank = (n) => ORDERED.indexOf(n);
    for (let i = 1; i < names.length; i++) {
      if (rank(names[i]) < rank(names[i - 1])) {
        add('10', `分类顺序 ${names[i - 1]} 在 ${names[i]} 之前（应为 ${ORDERED.join(' → ')}）`, [s.lineNo]);
        break;
      }
    }
  }

  // [11] 内部流程词密度（正文，>3 次视为泄漏）
  //
  // ⚠️ 需要排除「同形但不同义」的用法，否则会把技术事实报成流程泄漏。
  // 实测（PerfScope 1.3.0 段）：`round2` 既是批次编号，也是 `MathUtil.round2()`
  // 这个**方法名**。表格里 `round2(NaN)` / `round2(0.005) = 0.01` 是边界行为说明，
  // 报成「内部流程词出现 3 次」会把一条真正的技术记录判红。
  // 判据：后面紧跟 `(` 的是方法调用/签名，不算流程词。
  //
  // 补充（PerfScope 1.3.0 实测）：`round2` 还大量出现为**标识符与文件名**——
  //   `\`round2\` / \`round4\` / describeThrowable`（方法名列表）
  //   `round1-05-verify-r2-fix-01.md`（产物文件名）
  //   `fix/audit-round2-batch`（分支名）
  // 它们和「第 N 轮」是同一个字形但完全不同的东西。判据：紧邻 `` ` `` 或 `-` 或 `/` 的不算。
  const FLOW_EXEMPT = /(round\d+)\s*\(/g;
  const IDENT_LIKE = (text, word) => {
    // 逐个出现位置判断：前后紧邻 `-` `/` `_` 或成对反引号包裹的，视为标识符
    const re = new RegExp(word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    let m, flowCount = 0, identCount = 0;
    while ((m = re.exec(text)) !== null) {
      const before = text.slice(Math.max(0, m.index - 1), m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 1);
      if (/[-/_]/.test(before) || /[-/_]/.test(after)) { identCount++; continue; }
      const tickBefore = text.lastIndexOf('`', m.index);
      const tickAfter = text.indexOf('`', m.index + m[0].length);
      if (tickBefore >= 0 && tickAfter >= 0) {
        const inner = text.slice(tickBefore + 1, tickAfter);
        // 反引号里只有这个词 → 是被引用的标识符
        if (inner.trim() === m[0]) { identCount++; continue; }
      }
      flowCount++;
    }
    return { flowCount, identCount };
  };
  const bodyText = text.split('\n').map(strip).join('\n');
  const exempted = new Map(); // 词 -> 被豁免的次数
  const bodyWithoutCalls = bodyText.replace(FLOW_EXEMPT, (m, w) => {
    exempted.set(w, (exempted.get(w) || 0) + 1);
    return '\u0000'.repeat(m.length);
  });
  for (const w of INTERNAL_TERMS) {
    const { flowCount, identCount } = IDENT_LIKE(bodyWithoutCalls, w.trim());
    if (flowCount > 3) {
      const ex = exempted.get(w.trim()) || 0;
      add('11', `内部流程词「${w.trim()}」出现 ${flowCount} 次`
        + (ex + identCount ? `（另有 ${ex + identCount} 处是方法调用或标识符，已排除）` : ''), []);
    }
  }

  // [12] 每段必须能提取到正文（模拟 CI）
  for (const s of sections) {
    const v = sectionVersion(s.raw, kind)?.version;
    if (v === null || v === undefined || v === 'Unreleased') continue;
    const meaningful = s.body.filter((l) => l.text.trim() && !/^---[ \t]*$/.test(l.text));
    if (meaningful.length === 0) add('12', `版本 [${v}] 提取不到正文`, [s.lineNo]);
  }

  // [13] 仓库内死链（规范 §5.2 第 6 类 / §8.1）
  //
  // 只有拿到 --repo 才能判「仓库里有没有这个路径」；自检模式没有仓库，
  // 凡是 docs/.../*.md 形态一律报，用作判据本身的自检。
  //
  // 三处第一版漏掉、这里补上的：
  //   · 代码块里的路径不算（那是示例，不是指向）——`parseSections` 一直算着
  //     `inFence`，只是此前只用来挡 `##`/`###`，没用来挡路径扫描。
  //   · 前言（第一个 `##` 之前）也要扫——导读最常放链接的地方。
  //   · 用每行自己的真实行号，不靠 `s.lineNo + idx` 反推（那个偏移是错的）。
  {
    const fsCheck = opts.repoRoot != null;
    const root = opts.repoRoot;
    const scan = (entries) => {
      for (const e of entries) {
        if (e.fence) continue;
        for (const m of e.text.matchAll(DOCS_PATH_RE)) {
          const rel = m[1];
          if (fsCheck && fs.existsSync(path.join(root, rel))) continue;
          add('13', `指向仓库内不存在的路径 ${rel}（GitHub 上点开是 404）`, [e.lineNo]);
        }
      }
    };
    scan(preamble);
    for (const s of sections) {
      scan([{ text: s.raw, lineNo: s.lineNo, fence: false }]);
      scan(s.body);
      // `###` 行本身也可能带路径（`### Fixed docs/a/b.md`）
      for (const h of s.h3) scan([{ text: `### ${h.name}`, lineNo: h.lineNo, fence: false }]);
    }
  }

  // [14] 版本号形态
  //
  // 挡住「不是合法的 主.次.修订」：少写一段、写成日期、写成范围、带 build metadata。
  // CI 提取器按标题逐字匹配版本号，形态不合法的那一段永远提取不到，
  // Release 正文会静默变成占位符，而文件本身看起来完全正常。
  //
  // 两种标题形态都要判：
  //   CHANGELOG → 方括号里那一段
  //   RELEASES  → 第一个词
  // 只判 CHANGELOG 的话，Release 正文自己的标题写错了没人管——而这正是
  // `sectionVersion` 曾经静默丢段的那一类输入。
  for (const s of sections) {
    let v = null;
    if (isChangelog) {
      if (!s.raw.startsWith('## [')) continue;
      v = bracketVersion(s.raw);
    } else {
      v = sectionVersion(s.raw, kind)?.version ?? null;
    }
    if (v === null) continue;
    if (v === 'Unreleased') continue; // [6] 管它
    if (VERSION_RE.test(v)) continue;
    add('14', `不是合法版本号：${JSON.stringify(v)}`, [s.lineNo]);
  }

  // [15] pom 版本有对应段落（只对 CHANGELOG，且要有仓库 + pom）
  //
  // 它防的是「pom bump 了、CHANGELOG 段没写」——发布时 CI 抓不到正文，
  // Release 页变成占位符，而本地所有测试都是绿的。
  //
  // opts.skipPom 让调用方关掉这条。为什么需要：
  // 本机项目的开发顺序常是「先 bump pom → 再写 CHANGELOG 段」（PerfScope 的 CLAUDE.md
  // 规则 2 就是这么写的），中间那个状态下 [15] 必然红。而每次提交都跑的门禁里报红，
  // 会训练人无视它。所以：日常门禁传 --no-pom-check，发布链跑完整判定。
  //
  // 自检时用 opts.pomVersion 注入版本号，不必依赖真实 pom.xml。
  if (isChangelog && !opts.skipPom) {
    const pv = typeof opts.pomVersion === 'string' ? opts.pomVersion
      : (opts.repoRoot != null ? readPomVersion(opts.repoRoot) : null);
    if (pv && !sections.some((s) => sectionVersion(s.raw, kind)?.version === pv)) {
      add('15', `pom 版本是 ${pv}，但文件里没有 ## [${pv}] 段`, []);
    }
  }

  return { findings, sections };
}

// ---------------------------------------------------------------------------
// 输出
// ---------------------------------------------------------------------------

function report(file, kind, result) {
  const { findings, sections } = result;
  console.log(`\n== ${path.basename(file)}（${kind}，${sections.length} 个 ## 段）==`);
  if (!findings.length) {
    console.log('  PASS');
    return true;
  }
  // 按 rule + msg 聚合：同一类问题一行，最多列 5 个行号
  const grouped = new Map();
  for (const f of findings) {
    const key = `${f.rule}|${f.msg}`;
    if (!grouped.has(key)) grouped.set(key, { rule: f.rule, msg: f.msg, lines: [], total: 0, aggregated: false });
    const g = grouped.get(key);
    const n = f.total ?? f.lines.length;
    // 只有真正覆盖了多个位置时才显示「共 N 处」，否则只是单条
    if (n > 1) g.aggregated = true;
    g.total += n;
    for (const l of f.lines) if (g.lines.length < 5 && !g.lines.includes(l)) g.lines.push(l);
  }
  for (const g of [...grouped.values()].sort((a, b) => Number(a.rule) - Number(b.rule))) {
    const where = g.lines.length ? `L${g.lines.join(',')}` : '';
    const more = g.aggregated && g.total > g.lines.length ? `（共 ${g.total} 处）` : '';
    console.log(`  [${g.rule}] ${where ? where + ' ' : ''}${g.msg}${more}`);
  }
  return false;
}

// ---------------------------------------------------------------------------
// 自检
// ---------------------------------------------------------------------------

const GOOD_CHANGELOG = `# Changelog

## [Unreleased]

### Fixed

- 一条未发布修复。

## [1.4.6] — 告警误报 — 2026-11-28

> 两个修复。

### Fixed

- **关掉模块后指标端点不再输出 0。**
- **趋势缺口判据改读配置值。**

### Added

- **Prometheus 指标端点。**

### Upgrade notes

- 直接替换 jar，无需改配置。

## [1.4.5] — 2026-11-22

### Fixed

- **启动不再卡住三秒。**

### Upgrade notes

- 直接替换 jar。
`;

const GOOD_RELEASE = `## 0.1.6-SNAPSHOT-fix26

> 当前最新构建。

### Fixed

- **对话框不再空白。**

### Upgrade notes

- 直接覆盖安装。
`;

function runSelftest() {
  let pass = 0;
  let fail = 0;
  const t = (name, fn) => {
    try {
      fn();
      pass++;
      console.log(`  ok   ${name}`);
    } catch (e) {
      fail++;
      console.log(`  FAIL ${name}\n       ${e.message}`);
    }
  };
  const eq = (a, b, msg) => {
    if (a !== b) throw new Error(`${msg}: 期望 ${b}，实际 ${a}`);
  };

  console.log('自检：');

  t('合规 CHANGELOG 零违规', () => {
    const r = check(GOOD_CHANGELOG, 'changelog');
    eq(r.findings.length, 0, `违规数 ${JSON.stringify(r.findings.map((f) => f.msg))}`);
  });

  t('合规 RELEASES 零违规', () => {
    const r = check(GOOD_RELEASE, 'release');
    eq(r.findings.length, 0, `违规数 ${JSON.stringify(r.findings.map((f) => f.msg))}`);
  });

  t('CRLF 不误报', () => {
    const r = check(GOOD_CHANGELOG.replace(/\n/g, '\r\n'), 'changelog');
    eq(r.findings.length, 0, `违规数 ${r.findings.length}`);
  });

  t('[YANKED] 是合法写法（规范 §2.1）', () => {
    const doc = `## [1.0.0] — 2026-06-07 [YANKED]\n\n### Fixed\n\n- 一条。\n\n### Upgrade notes\n\n- 直接替换 jar。\n`;
    const r = check(doc, 'changelog');
    eq(r.findings.length, 0, `违规数 ${JSON.stringify(r.findings.map((f) => f.msg))}`);
  });

  t('重复版本号被抓到', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n### Fixed\n\n- a。\n\n## [1.0.0] — 2026-06-07\n\n### Fixed\n\n- b。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '1')) throw new Error('没报重复版本号');
  });

  t('不带方括号的 ## 被抓到', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n### Fixed\n\n- a。\n\n## 索引\n\n- b。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '5')) throw new Error('没报裸 ##');
  });

  t('日期区间被抓到', () => {
    const doc = `## [1.0.0] — 2026-06-07 ～ 06-09\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '3')) throw new Error('没报区间');
  });

  t('自创分类被抓到', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n### Notes\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '7')) throw new Error('没报自创分类');
  });

  t('分类带主题被抓到', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n### Added — 跨服摘要\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '7')) throw new Error('没报分类带主题');
  });

  t('同段重复分类被抓到', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n### Fixed\n\n- a。\n\n### Fixed\n\n- b。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '8')) throw new Error('没报同段重复');
  });

  t('空段被抓到', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n## [1.0.1] — 2026-06-08\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '9')) throw new Error('没报空段');
  });

  t('RELEASES 不要求 Unreleased', () => {
    const r = check(GOOD_RELEASE, 'release');
    if (r.findings.some((f) => f.rule === '6')) throw new Error('RELEASES 不该要求 Unreleased');
  });

  t('RELEASES 里 Issues 不在白名单', () => {
    const doc = `## 0.1.6-fix1 — 2026-11-22\n\n### Issues\n\n- a。\n`;
    const r = check(doc, 'release');
    if (!r.findings.some((f) => f.rule === '7')) throw new Error('RELEASES 的 Issues 应不合规');
  });

  t('CHANGELOG 里 Issues 合法', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n### Issues\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (r.findings.some((f) => f.rule === '7')) throw new Error('CHANGELOG 的 Issues 应合规');
  });

  t('代码块里的 ## 不算段', () => {
    const doc = `## [1.0.0] — 2026-06-07\n\n### Fixed\n\n\`\`\`markdown\n## 这不是标题\n\`\`\`\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (r.findings.some((f) => f.rule === '5')) throw new Error('代码块内的 ## 被当成标题');
  });

  t('SNAPSHOT-fixN 版本号能解析', () => {
    const doc = `## [1.4.5-SNAPSHOT-fix4] — 2026-11-22\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    eq(r.findings.length, 0, `违规数 ${JSON.stringify(r.findings.map((f) => f.msg))}`);
  });

  t('内部编号在标题里被抓到', () => {
    const doc = `## [1.3.0] — 2026-11-10 — Wave 11「审计」\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '4')) throw new Error('没报内部编号');
  });

  // ---- [13] 死链 ----
  //
  // 判据本身的自检：自检模式没有仓库根，所以凡是 docs/xx/yy.md 形态一律报。
  // 这样即使将来 [13] 的存在性判断写反（比如把 `existsSync` 的结果反过来用），
  // 下面第一条仍会红——它测的是「这个形态会被看见」，不是「这个文件不存在」。
  t('[13] docs/ 路径被报出', () => {
    const doc = `## [1.4.6] — 2026-11-28\n\n详见 \`docs/01-reviews/x.md\`。\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '13')) throw new Error('没报死链');
  });
  t('[13] 没有 docs/ 路径时不报', () => {
    const doc = `## [1.4.6] — 2026-11-28\n\n详见 README.md。\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (r.findings.some((f) => f.rule === '13')) throw new Error('误报');
  });

  // ---- [14] 版本号形态 ----
  //
  // 反向用例必须成对：只测「错法被抓」会漏掉「判据过严把合法写法也抓了」。
  t('[14] 少写一段被抓', () => {
    const doc = `## [1.4] — 2026-11-28\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '14')) throw new Error('没报非法版本号');
  });
  t('[14] 写成日期被抓', () => {
    const doc = `## [2026-11-28]\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '14')) throw new Error('没报非法版本号');
  });
  t('[14] 区间写法被抓（不能当成「带后缀」）', () => {
    const doc = `## [1.4.4-1.4.5] — 2026-11-28\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '14')) throw new Error('区间被当成合法后缀放行');
  });
  t('[14] SNAPSHOT-fixN 合法不误报', () => {
    const doc = `## [1.4.5-SNAPSHOT-fix4] — 2026-11-22\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (r.findings.some((f) => f.rule === '14')) throw new Error('误报合法版本号');
  });

  // ---- 段识别与判罚必须分离 ----
  //
  // 这一组是红队攻出来的。曾经 VERSION_RE 同时用于「这行是不是版本段」与
  // 「版本号形态合不合法」，于是一个形态不合法的标题会让**整段消失**，
  // 该段里全部判据一条都不跑，而输出是 PASS。
  //
  // 下面两条就是那个失效形态：标题故意不合法，同时段内还有真违规（日期区间、
  // 内部编号）。正确行为是「认出这是版本段，然后分别报 [14] 和其它违规」，
  // 而不是整段被跳过。
  t('[14] RELEASES 标题不合法时，段内其它违规仍要报', () => {
    const doc = `## 1.0.0+build.5 — Wave 11 — 2026-11-28 ～ 2026-11-29\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'release');
    const rules = r.findings.map((f) => f.rule);
    if (!rules.includes('14')) throw new Error('没报非法版本号');
    if (!rules.includes('3')) throw new Error(`整段被跳过：[3] 日期区间没报（实际 ${JSON.stringify(rules)}）`);
    if (!rules.includes('4')) throw new Error(`整段被跳过：[4] 内部编号没报（实际 ${JSON.stringify(rules)}）`);
  });
  t('[14] CHANGELOG 标题不合法时段内其它违规仍要报', () => {
    const doc = `## [1.4] — Wave 11 — 2026-11-28 ～ 2026-11-29\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    const rules = r.findings.map((f) => f.rule);
    if (!rules.includes('14')) throw new Error('没报非法版本号');
    if (!rules.includes('3')) throw new Error(`整段被跳过：[3] 没报（实际 ${JSON.stringify(rules)}）`);
    if (!rules.includes('4')) throw new Error(`整段被跳过：[4] 没报（实际 ${JSON.stringify(rules)}）`);
  });
  // 反向：合法的非版本段（RELEASES 里的加粗大标题）不该被当成版本段去判 [14]
  t('[14] RELEASES 的加粗大标题不算版本段', () => {
    const doc = `## 1.4.0\n\n### Fixed\n\n- a。\n\n## 大功能的名字\n\n一段话。\n`;
    const r = check(doc, 'release');
    if (r.findings.some((f) => f.rule === '14')) throw new Error('把非版本段报成非法版本号');
  });

  // ---- [13] 的边界 ----
  t('[13] 三层路径也能抓到', () => {
    const doc = `## [1.4.6] — 2026-11-28\n\n见 docs/a/b/c.md\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '13')) throw new Error('三层路径漏了');
  });
  t('[13] 中文紧邻也能抓到', () => {
    const doc = `## [1.4.6] — 2026-11-28\n\n详见docs/a/b.md。\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '13')) throw new Error('中文标点紧邻漏了');
  });
  t('[13] 代码块里的路径不算死链', () => {
    const doc = '## [1.4.6] — 2026-11-28\n\n```bash\nnode x.mjs docs/a/b.md\n```\n\n### Fixed\n\n- a。\n';
    const r = check(doc, 'changelog');
    if (r.findings.some((f) => f.rule === '13')) throw new Error('把代码块里的示例报成死链');
  });
  t('[13] 行号是真实行号，不因 ### 个数偏移', () => {
    const doc = '## [1.4.6] — 2026-11-28\n\n### Fixed\n\n- a。\n\n### Added\n\n- b。\n\n### Changed\n\n- 见 docs/x/y.md。\n';
    const r = check(doc, 'changelog');
    const f = r.findings.find((x) => x.rule === '13');
    if (!f) throw new Error('没报');
    // 真实行号：第 13 行
    if (f.lines[0] !== 13) throw new Error(`行号错：报 ${f.lines[0]}，真实 13`);
  });
  t('[13] 前言里的路径也扫', () => {
    const doc = `前言里链了 docs/a/b.md\n\n## [1.4.6] — 2026-11-28\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog');
    if (!r.findings.some((f) => f.rule === '13')) throw new Error('前言被整个丢弃');
  });

  // ---- [13] 存在性判断的两个方向（用真临时仓库）----
  //
  // 这两条必须用真实文件系统，因为要测的正是「路径存在 vs 不存在」的分支。
  // 自检默认 `fs:false`，那条分支整个不执行，于是「把 existsSync 取反」
  // 这种变异能存活——红队实测确认过。
  t('[13] 存在的路径不报', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd13-'));
    try {
      fs.mkdirSync(path.join(dir, 'docs', 'a'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'docs', 'a', 'b.md'), '# real\n');
      const doc = `## [1.4.6] — 2026-11-28\n\n见 docs/a/b.md\n\n### Fixed\n\n- a。\n`;
      const r = check(doc, 'changelog', { repoRoot: dir });
      if (r.findings.some((f) => f.rule === '13')) {
        throw new Error('存在的路径被报成死链（existsSync 逻辑反了）');
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  t('[13] 不存在的路径要报', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd13b-'));
    try {
      // 目录里什么都没有
      const doc = `## [1.4.6] — 2026-11-28\n\n见 docs/a/b.md\n\n### Fixed\n\n- a。\n`;
      const r = check(doc, 'changelog', { repoRoot: dir });
      if (!r.findings.some((f) => f.rule === '13')) {
        throw new Error('不存在的路径没报（existsSync 逻辑反了）');
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // ---- [15] readPomVersion 的解析（用真临时 pom）----
  //
  // [15] 的其它用例都注入 `pomVersion` 绕开解析，于是 readPomVersion 本身
  // 零覆盖——「让它永远返回常量」的变异能存活。这里直接测解析结果。
  t('[15] readPomVersion 跳过依赖块取项目版本', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdpom-'));
    try {
      fs.writeFileSync(path.join(dir, 'pom.xml'), [
        '<project>',
        '  <modelVersion>4.0.0</modelVersion>',
        '  <groupId>x</groupId>',
        '  <artifactId>y</artifactId>',
        '  <version>2.3.4</version>',
        '  <dependencies>',
        '    <dependency><version>9.9.9</version></dependency>',
        '  </dependencies>',
        '</project>',
      ].join('\n'));
      const got = readPomVersion(dir);
      if (got !== '2.3.4') throw new Error(`期望 2.3.4（项目版本），实际 ${got}（取到了依赖块的版本）`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  t('[15] readPomVersion 读不到时返回 null 而不是编一个', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdpom2-'));
    try {
      // 没有 pom.xml
      const got = readPomVersion(dir);
      if (got !== null) throw new Error(`期望 null，实际 ${JSON.stringify(got)}`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // ---- [15] pom 版本有对应段 ----
  t('[15] pom 版本没有对应段时被抓', () => {
    const doc = `## [1.4.6] — 2026-11-28\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog', { pomVersion: '9.9.9' });
    if (!r.findings.some((f) => f.rule === '15')) throw new Error('没报缺段');
  });
  t('[15] pom 版本有对应段时不报', () => {
    const doc = `## [1.4.6] — 2026-11-28\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog', { pomVersion: '1.4.6' });
    if (r.findings.some((f) => f.rule === '15')) throw new Error('误报');
  });
  t('[15] 子串不算命中（1.4 不能匹配 [1.4.6]）', () => {
    const doc = `## [1.4.6] — 2026-11-28\n\n### Fixed\n\n- a。\n`;
    const r = check(doc, 'changelog', { pomVersion: '1.4' });
    if (!r.findings.some((f) => f.rule === '15')) throw new Error('子串被当成命中，漏报');
  });

  console.log(`\n自检：${pass} 通过，${fail} 失败`);
  return fail === 0;
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

function main() {
  const argv = process.argv.slice(2);

  if (argv.includes('--selftest')) {
    process.exit(runSelftest() ? 0 : 1);
  }

  const json = argv.includes('--json');
  const repoIdx = argv.indexOf('--repo');
  const repoRoot = repoIdx >= 0 && argv[repoIdx + 1] ? path.resolve(argv[repoIdx + 1]) : null;
  if (repoIdx >= 0 && !repoRoot) {
    console.error('FATAL: --repo 需要给一个路径');
    process.exit(2);
  }
  // 过滤掉 --repo 及其值，避免被当成 kind/file
  const args = argv.filter((a, i) => !a.startsWith('--') && !(repoIdx >= 0 && i === repoIdx + 1));
  const [kind, file] = args;

  if (!kind || !file) {
    console.error('用法：node tools/check-docs.mjs <changelog|release> <文件> [--repo <仓库根>] [--no-pom-check] [--json]');
    console.error('      node tools/check-docs.mjs --selftest');
    process.exit(2);
  }
  if (kind !== 'changelog' && kind !== 'release') {
    console.error(`未知类型：${kind}（只支持 changelog / release）`);
    process.exit(2);
  }
  if (!fs.existsSync(file)) {
    console.error(`FATAL: ${file} 不存在`);
    process.exit(2);
  }

  const text = fs.readFileSync(file, 'utf8');
  // --repo 传了 → [13] 真查文件存在性、[15] 读真实 pom；没传 → [13] 一律报、[15] 跳过。
  // --no-pom-check → 关掉 [15]（日常门禁用：开发顺序是「先 bump pom 再写段」）。
  const result = check(text, kind, { repoRoot, skipPom: argv.includes('--no-pom-check') });

  if (json) {
    console.log(JSON.stringify({ file, kind, findings: result.findings }, null, 2));
    process.exit(result.findings.length ? 1 : 0);
  }

  const ok = report(file, kind, result);
  console.log(ok ? '\n== CHECK: PASS ==' : '\n== CHECK: FAIL ==');
  process.exit(ok ? 0 : 1);
}

main();
