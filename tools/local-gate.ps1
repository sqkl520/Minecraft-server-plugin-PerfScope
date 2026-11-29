# local-gate.ps1 -- the L1/L2 gate runner (no server needed, ~1-3 min).
#
# Why one entry point: the existing release-check.ps1 answers "is the jar's third-party layout
# right" very well, but it does not answer "does the code behave", "can the assertions fail",
# "is the archive the same code", "does an old config still load". Those are four different
# tools. Nobody runs four tools. This runs them in the order that fails fastest.
#
# Tiers:
#   -L1   (default) compile + i18n + scenarios + config compat. Seconds to a minute.
#                   Run before every commit; suitable for a pre-commit hook.
#   -L2            L1 + mvn test + release-check.ps1 (jar fingerprint).
#                   Run before every release.
#   -L2 -WithServer  L2 + testharness scenarios (needs the local Paper test server, minutes).
#   -L3            L2 + full scenario set + soak + compat matrix reminder.
#                   Minor-or-above releases.
#   -Artifact <ver>  add the archive-vs-source comparison for a version.
#
# Exit code: 0 = every step passed, 1 = at least one step failed.
#
# Usage (PowerShell 5.1 compatible; ASCII-only on purpose):
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\local-gate.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\local-gate.ps1 -L2 -Artifact 1.3.0
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\local-gate.ps1 -L1 -SkipBuild

[CmdletBinding()]
param(
    [switch]$L1,
    [switch]$L2,
    [switch]$L3,
    [switch]$WithServer,
    [switch]$SkipBuild,
    [switch]$SkipTests,
    [string]$Artifact = '',
    [string]$RepoRoot = '',
    [string]$Harness = ''
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

$script:Steps = @()
# Toolchain lookup. No machine-specific absolute paths here (PROJECT-RULES.md §2.1.1):
# a hardcoded `D:\maven\...` in a published repo leaks the author's directory layout and is
# useless to anyone else. Order:
#   1. $env:MVN_CMD / $env:JAVA_HOME / $env:PERFSCOPE_JDK  (CI and other machines)
#   2. `mvn` resolved from PATH
#   3. fail with a message that says how to point it elsewhere
$script:MvnCmd = $env:MVN_CMD
if (-not $script:MvnCmd) {
    $onPath = Get-Command mvn -ErrorAction SilentlyContinue
    if ($null -ne $onPath) { $script:MvnCmd = $onPath.Source }
}
$script:DefaultJavaHome = $env:PERFSCOPE_JDK

# Path defaults. The script used to live in the PARENT workspace, so "one level up, then
# PerfScope" resolved to this repo. It now lives INSIDE the repo at tools/, so one level up
# IS the repo -- appending 'PerfScope' again lands on <repo>/PerfScope and every step fails
# with "pom.xml not found" (same bug that hit verify-release-artifact.mjs; observed 2026-11-09).
#
# Layout:  <Server plugin>/  ─┬─ PerfScope/PerfScope/  (this repo)
#                             └─ testharness/
# From tools/ inside the repo, the harness needs THREE levels up, not two.
if ($RepoRoot -eq '') { $RepoRoot = Split-Path $PSScriptRoot -Parent }
if ($Harness -eq '') { $Harness = Join-Path (Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent) 'testharness' }

# tier selection: -L3 implies L2 implies L1
$tier = 1
if ($L2 -or $L3) { $tier = 2 }
if ($L3) { $tier = 3 }

function Write-Step {
    param([string]$Message, [string]$Level = 'INFO')
    $line = "[{0}][{1}] {2}" -f (Get-Date -Format 'HH:mm:ss'), $Level, $Message
    switch ($Level) {
        'FAIL' { Write-Host $line -ForegroundColor Red }
        'WARN' { Write-Host $line -ForegroundColor Yellow }
        'OK'   { Write-Host $line -ForegroundColor Green }
        'HEAD' { Write-Host $line -ForegroundColor Cyan }
        default { Write-Host $line }
    }
}

function Invoke-Step {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [Parameter(Mandatory = $true)][scriptblock]$Action,
        [switch]$Advisory
    )
    Write-Host ''
    Write-Step ("--- {0}" -f $Name) 'HEAD'
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $code = 0
    try {
        & $Action
        $code = $LASTEXITCODE
        if ($null -eq $code) { $code = 0 }
    } catch {
        Write-Step ("{0}: {1}" -f $Name, $_.Exception.Message) 'FAIL'
        $code = 1
    }
    $sw.Stop()
    $passed = ($code -eq 0) -or $Advisory
    $script:Steps += [pscustomobject]@{
        Name = $Name; Passed = $passed; Code = $code
        Seconds = [math]::Round($sw.Elapsed.TotalSeconds, 1)
        Advisory = [bool]$Advisory
    }
    if ($code -eq 0) { Write-Step ("{0} -- OK ({1}s)" -f $Name, [math]::Round($sw.Elapsed.TotalSeconds, 1)) 'OK' }
    elseif ($Advisory) { Write-Step ("{0} -- findings ({1}s, advisory: does not fail the gate)" -f $Name, [math]::Round($sw.Elapsed.TotalSeconds, 1)) 'WARN' }
    else { Write-Step ("{0} -- FAILED (exit {1}, {2}s)" -f $Name, $code, [math]::Round($sw.Elapsed.TotalSeconds, 1)) 'FAIL' }
}

function Resolve-Node {
    $n = Get-Command node -ErrorAction SilentlyContinue
    if ($null -eq $n) { return $null }
    return $n.Source
}

# --- toolchain ------------------------------------------------------------------------
if (-not (Test-Path -LiteralPath $script:MvnCmd)) {
    Write-Step 'Maven not found. Set $env:MVN_CMD to the mvn executable, or put mvn on PATH.' 'FAIL'
    exit 1
}
$javaHome = $env:JAVA_HOME
if ([string]::IsNullOrEmpty($javaHome) -or -not (Test-Path -LiteralPath (Join-Path $javaHome 'bin\java.exe'))) {
    if (-not [string]::IsNullOrEmpty($script:DefaultJavaHome) -and
        (Test-Path -LiteralPath (Join-Path $script:DefaultJavaHome 'bin\java.exe'))) {
        $env:JAVA_HOME = $script:DefaultJavaHome
        Write-Step ("JAVA_HOME -> {0}" -f $script:DefaultJavaHome) 'WARN'
    }
}
$node = Resolve-Node
if ($null -eq $node) { Write-Step 'node not found: static gates will be skipped (install Node 18+)' 'WARN' }

Write-Host ''
Write-Host ('=' * 74)
Write-Host ("PerfScope local gate -- tier L{0}" -f $tier) -ForegroundColor Cyan
Write-Host ("  repo    : {0}" -f $RepoRoot)
Write-Host ("  harness : {0}" -f $Harness)
Write-Host ("  node    : {0}" -f $(if ($node) { $node } else { '(missing)' }))
Write-Host ('=' * 74)

# ======================================================================================
# L1
# ======================================================================================
if (-not $SkipBuild) {
    Invoke-Step 'L1 build (mvn clean package)' {
        Push-Location -LiteralPath $RepoRoot
        try { & $script:MvnCmd '-B' '-ntp' '-q' 'clean' 'package' '-DskipTests' } finally { Pop-Location }
    }
} else {
    Write-Step 'L1 build skipped (-SkipBuild)' 'WARN'
}

if ($null -ne $node) {
    Invoke-Step 'L1 i18n key + placeholder parity' {
        & $node (Join-Path $PSScriptRoot 'check-i18n.mjs') '--repo' $RepoRoot
    }
    Invoke-Step 'L1 scenario assertion validity' {
        & $node (Join-Path $PSScriptRoot 'check-scenarios.mjs') '--repo' $RepoRoot '--harness' $Harness
    }
    # Negative assertions (`notPresent` / `expectNot`) pass both when the guarded failure never
    # happens AND when the pattern can never match. This step feeds each one a sample of what
    # the failure WOULD emit and confirms the matcher fires -- the only way to tell those apart.
    Invoke-Step 'L1 negative-assertion controls' {
        & $node (Join-Path $PSScriptRoot 'negative-controls.mjs')
    }
    Invoke-Step 'L1 config backward compatibility' {
        & $node (Join-Path $PSScriptRoot 'check-config-compat.mjs') '--repo' $RepoRoot
    }
    # Product docs gate. The "no sentence particle in user-facing text" rule used to live only
    # in CLAUDE.md, so it decayed: README and config.yml both shipped with it, and CHANGELOG
    # accumulated 331 of them. One cleanup is not enough -- without a gate it grows back.
    Invoke-Step 'L1 product docs (no sentence particle)' {
        & $node (Join-Path $PSScriptRoot 'check-docs.mjs') '--repo' $RepoRoot
    }
    # README version badge. The badge hard-codes a version while pom.xml is the single source
    # of truth. Bump the pom and forget the badge and the repo front page shows a stale number
    # indefinitely -- it is the first number a visitor sees, and nothing else would notice.
    Invoke-Step 'L1 README version badge matches pom' {
        & $node (Join-Path $PSScriptRoot 'check-readme-version.mjs') '--repo' $RepoRoot
    }
    # CHANGELOG structure gate. CI extracts the Release body by splitting on `## [` and stopping
    # at the NEXT `## [` (build.yml's awk), so a duplicated version heading silently truncates
    # the body -- measured: 1.1.0 opened 10 times lost 92%, 1.3.0 opened 14 times lost 89%.
    # Nothing else in the repo can see this: the file is valid markdown either way.
    #
    # This script is a byte-for-byte copy of the spec library's check-docs.mjs.
    #
    # Why copy it into the repo: a CI runner cannot see directories outside the repository,
    # and the gate has to run on machines that do not have the spec library checked out.
    #
    # Why it is named check-changelog.mjs here: this repo already has a check-docs.mjs that
    # checks something completely different (product text must not contain the author's
    # sentence particle, rules D1-D8/R1-R6). Two same-named files with different jobs has
    # already caused real confusion once.
    #
    # Risk of drift: if the spec copy changes and this one does not, the gate applies the old
    # rules. The mitigation is the selftest step right below, which exercises all 26 cases.
    #
    # --no-pom-check: this project bumps pom.xml before writing the CHANGELOG section
    # (CLAUDE.md rule 2), so check [15] is red in that intermediate state. L1 runs on every
    # commit, and a gate that is red there trains people to ignore it. The release chain
    # (CI) runs the full check without this flag.
    Invoke-Step 'L1 CHANGELOG structure' {
        & $node (Join-Path $PSScriptRoot 'check-changelog.mjs') 'changelog' (Join-Path $RepoRoot 'CHANGELOG.md') '--repo' $RepoRoot '--no-pom-check'
    }
    Invoke-Step 'L1 CHANGELOG gate selftest' {
        & $node (Join-Path $PSScriptRoot 'check-changelog.mjs') '--selftest'
    }
    # Sentinel convention. The same bug ("0 means missing" when the real sentinel is -1)
    # was found in FIVE independent places in v1.4.2's run-up, all by hand. This gate makes
    # the sixth one automatic. A field either has a -1 sentinel or it does not -- comparing
    # it against 0 has to match that, and a wrong comparison hides the healthiest state
    # (idle CPU reads "unknown") or the worst one (a frozen server reports "min TPS 18.0").
    Invoke-Step 'L1 sentinel convention (0 vs -1)' {
        & $node (Join-Path $PSScriptRoot 'check-sentinels.mjs') '--repo' $RepoRoot
    }
    # Threshold-operator single source of truth. The comparison symbol ('>' vs '>=') used to have
    # FIVE copies in this repo. Four were consolidated; the fifth (/ps entities, which compared
    # alertEntities against the entity thresholds inline) survived because its values happened to
    # match the table exactly -- so no behaviour test could see it. It only surfaces the day
    # someone changes the table: colours and collector alerts move, the command's warning line
    # does not, and one screen ends up half on the new rule, half on the old one.
    # Its own green run on a clean tree proves nothing (0 hits is the expected state), so the
    # second step runs the matcher's positive/negative controls -- the same reasoning as
    # negative-controls.mjs. A gate that only ever reports PASS is indistinguishable from a gate
    # whose pattern can no longer match anything.
    Invoke-Step 'L1 threshold comparisons go through the operator table (controls)' {
        & $node (Join-Path $PSScriptRoot 'check-threshold-operator.mjs') '--selftest'
    }
    Invoke-Step 'L1 threshold comparisons go through the operator table' {
        & $node (Join-Path $PSScriptRoot 'check-threshold-operator.mjs') '--repo' $RepoRoot
    }
    # bStats bucket selection. bucket() itself is unit-tested, but "which bucket does
    # peak_players_bucket use" lives inside register(...) and only runs with a real
    # Metrics + MetricsCollector -- not reachable from tests. It really was wrong once
    # (players reused the entity buckets, so 0-100 players collapsed into one bar with a
    # "50000+" label). That class of bug is silent: no exception, no log, only a
    # misleading graph on the bStats dashboard. So it gets a source-level gate.
    Invoke-Step 'L1 bStats bucket selection' {
        # --repo 必须传：两个门禁原先写死 HERE/..，于是 -RepoRoot 指向别处时它们仍查本仓库，
        # 而 CI/换机器下路径解析失败会被读成"通过"。同一脚本里其余门禁都传了，只有这两处漏了。
        & $node (Join-Path $PSScriptRoot 'check-bstats-buckets.mjs') '--repo' $RepoRoot
    }
    # reload() must rebuild its tasks even when config loading failed. The javadoc says so
    # ("无论 load 成败，任务必须重建：绝不允许「采集停了不重建」的半途冻结态") but nothing
    # structurally enforces it, and the bad refactor looks reasonable ("config didn't load,
    # why rebuild?"). Its effect: one bad config write leaves collection stopped, alerts
    # silent and daily summary dead, while the console only adds a warning that reads like
    # "carrying on as before". A unit test would need six real modules (load() needs a
    # dataFolder, cleanOldReports() writes to disk, startPrometheus() binds a port), so the
    # constraint goes to the source layer instead.
    Invoke-Step 'L1 reload rebuilds even when load fails' {
        & $node (Join-Path $PSScriptRoot 'check-reload-rebuild.mjs') '--repo' $RepoRoot
    }
    # Cross-repo threshold consistency with the Velocity proxy. The two panels cannot share code
    # (Paper plugin vs Velocity plugin, two repos, two JVMs), so "same operator" can only be kept
    # by both sides being written correctly -- and that has now failed twice in a row:
    # fix3 aligned the proxy to the backend's closed interval (which was itself the defect),
    # fix4 fixed the backend to derive from ThresholdOperator and left the proxy saying the
    # opposite. Each repo's own tests only assert "what I do", so nothing ever looked at both.
    # Advisory on purpose: the proxy repo may legitimately not be checked out next to this one
    # (a backend-only clone). check-velocity-thresholds.mjs exits 2 for "cannot compare", which
    # must not block a release, but the step still prints red so nobody reads silence as PASS.
    $velocityRepo = Join-Path (Split-Path $RepoRoot -Parent) 'PerfScope-Velocity'
    Invoke-Step 'L1 proxy thresholds match the operator table' {
        & $node (Join-Path $PSScriptRoot 'check-velocity-thresholds.mjs') '--repo' $RepoRoot '--velocity' $velocityRepo
    } -Advisory:(!(Test-Path -LiteralPath $velocityRepo))
    # Cross-repo golden fixtures: the two repos must hold the SAME BYTES.
    #
    # Why a gate and not just unit tests: each side's tests can only see its own copy. The
    # backend asserts "toMap() == the bytes on disk"; the proxy asserts "the bytes on disk parse
    # to these values". Both stay green in the state that matters most -- the backend regenerated
    # its fixtures and nobody copied them over. The proxy is then validating a protocol that no
    # longer exists, and every release ships with "both suites green" as cover. No in-repo test
    # can ever see this; only something outside both builds can.
    #
    # Advisory for the same reason as the thresholds step: a backend-only clone has no proxy to
    # compare against, and the script exits 2 for "cannot compare" -- that must not block a
    # release, but it still prints red so silence is never read as PASS.
    Invoke-Step 'L1 protocol fixtures identical in both repos' {
        & $node (Join-Path $PSScriptRoot 'check-protocol-fixtures-sync.mjs') '--backend' $RepoRoot '--velocity' $velocityRepo
    } -Advisory:(!(Test-Path -LiteralPath $velocityRepo))
} else {
    Write-Step 'static gates need node -- skipped' 'WARN'
}

# ======================================================================================
# L2
# ======================================================================================
if ($tier -ge 2) {
    if (-not $SkipTests) {
        Invoke-Step 'L2 unit tests (mvn test)' {
            Push-Location -LiteralPath $RepoRoot
            try { & $script:MvnCmd '-B' '-ntp' 'test' } finally { Pop-Location }
        }
    } else {
        Write-Step 'L2 unit tests skipped (-SkipTests)' 'WARN'
    }

    $releaseCheck = Join-Path $PSScriptRoot 'release-check.ps1'
    if (Test-Path -LiteralPath $releaseCheck) {
        Invoke-Step 'L2 jar fingerprint (release-check.ps1)' {
            if ($WithServer) {
                & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $releaseCheck -RepoRoot $RepoRoot -SkipBuild -WithServer
            } else {
                & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $releaseCheck -RepoRoot $RepoRoot -SkipBuild
            }
        }
    } else {
        Write-Step ("release-check.ps1 not found at {0}" -f $releaseCheck) 'WARN'
    }
}

# ======================================================================================
# artifact comparison (any tier, opt-in)
# ======================================================================================
if ($Artifact -ne '') {
    if ($null -eq $node) {
        Write-Step 'artifact check needs node -- skipped' 'WARN'
    } else {
        Invoke-Step ("ARTIFACT archive {0} vs source" -f $Artifact) {
            & $node (Join-Path $PSScriptRoot 'verify-release-artifact.mjs') '--repo' $RepoRoot '--version' $Artifact '--skip-fresh-build'
        }
    }
}

# ======================================================================================
# L3
# ======================================================================================
if ($tier -ge 3) {
    # Mutation subset. Full run is 70 variants / ~32 min, so this runs only the ones whose
    # source file this branch touched (--changed). That step needs a clean tree; if there are
    # uncommitted changes it exits and explains why instead of discarding them.
    Invoke-Step 'L3 mutation subset (tools/mutate.mjs --changed)' {
        Push-Location -LiteralPath $RepoRoot
        try {
            & node 'tools/mutate.mjs' '--changed' 'origin/main'
            # A non-zero exit means at least one mutant SURVIVED -- that is the failure.
            if ($LASTEXITCODE -ne 0) { throw "mutate.mjs 退出码 $LASTEXITCODE" }
        } finally { Pop-Location }
    } -Advisory

    Write-Step ''
    Write-Step 'L3 extra requirements (not automated here; each is a manual gate):' 'HEAD'
    Write-Host '  [ ] full scenario regression: all 16 perfscope-* scenarios, both languages'
    Write-Host '      cd <testharness>; powershell -File scripts\run-all.ps1 -Server perfscope'
    Write-Host '  [ ] soak 30 minutes (perfscope-soak), no unhandled exception, alert rate < 5/min'
    Write-Host '  [ ] compatibility matrix: Paper 1.20.4 + Paper 1.21.x + one fork (Purpur/Folia/Leaves)'
    Write-Host '  [ ] upgrade from the previous release: old plugins/ + old config.yml + old history/'
    Write-Host '  [ ] main-thread collection cost < 50ms per cycle (/perfscope status shows collectDurationMs)'
    Write-Host ''
}

# ======================================================================================
# summary
# ======================================================================================
Write-Host ''
Write-Host ('=' * 74)
foreach ($s in $script:Steps) {
    $tag = $(if ($s.Passed) { 'PASS' } else { 'FAIL' })
    $color = $(if ($s.Passed) { 'Green' } else { 'Red' })
    Write-Host ("[{0}] {1}  ({2}s){3}" -f $tag, $s.Name, $s.Seconds, $(if ($s.Advisory) { ' [advisory]' } else { '' })) -ForegroundColor $color
}
$failed = @($script:Steps | Where-Object { -not $_.Passed }).Count
$total = $script:Steps.Count
Write-Host ('=' * 74)
if ($failed -eq 0) {
    Write-Host ("LOCAL GATE (L{0}): PASS ({1}/{2})" -f $tier, $total, $total) -ForegroundColor Green
    exit 0
} else {
    Write-Host ("LOCAL GATE (L{0}): FAIL ({1}/{2} failed)" -f $tier, $failed, $total) -ForegroundColor Red
    exit 1
}
