# Design: stdio (competitive-programming) problems

Status: implemented (pilot) · 2026-12-09

## Motivation

Competitive-programming sets such as [USACO Guide](https://usaco.guide/problems),
CSES and Codeforces use whole programs that read stdin and write stdout.
Today every Cojudge problem is function-signature based: `metadata.json`
declares `functionName`, `params` and `outputType`, and `Marker.java`
computes the expected answer and judges it with `isCorrect`. Converting CP problems
to signatures throws away input parsing and fast I/O, which are core CP skills.

Goal: a second problem kind, `"mode": "stdio"`, judged by comparing program
output against stored expected output (or a checker), shipped mainly via
plugins (e.g. `cojudge/usaco-guide`).

Non-goals (v1): interactive problems, memory-limit enforcement beyond the
container default, subtasks/partial scoring. (Debugger support was added
later; see "API and UI" below.)

## Problem format

```
problems/<slug>/
  statement.md          # same as today (original wording + source link)
  metadata.json         # see below
  tests/
    01.in  01.out       # official tests, judged on Submit
    02.in  02.out
    ...
  samples/              # optional; shown in the statement and used by Run
    01.in  01.out
  Checker.java          # optional; for problems that accept several answers
  Solution.cpp          # optional; reference solution used by `cojudge verify`
  solution.md           # optional, as today
```

`metadata.json`:

```json
{
  "id": "cses-weird-algorithm",
  "title": "Weird Algorithm",
  "mode": "stdio",
  "difficulty": "Easy",
  "category": "introductory",
  "link": "https://cses.fi/problemset/task/1068",
  "timeLimitMs": 1000,
  "compare": "tokens",
  "starterCode": {
    "cpp": "#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    \n}",
    "python": "import sys\ninput = sys.stdin.readline\n",
    "java": "import java.util.*;\nimport java.io.*;\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        \n    }\n}"
  }
}
```

- `mode` missing → `"function"` (current behavior; fully backward compatible).
- `compare`:
  - `"tokens"` (default): split on whitespace and compare token by token.
  - `"exact"`: ignore only trailing whitespace on each line and at the end.
  - `"float:1e-6"`: tokens, with numeric tokens compared within that
    absolute or relative error.
  - `"checker"`: run `Checker.java` (see below).
- `timeLimitMs`: wall-clock limit per test, scaled per language with a
  multiplier table (e.g. Java/C#/Go ×2, Python/TS/PHP ×3). Default is
  `EXECUTION_TIMEOUT_SECONDS`.
- `testCases` / `functionName` / `params` / `outputType` are not used in this mode.
- Starter code is a full program. If a language is missing from `starterCode`,
  the editor falls back to the playground's default template.
- USACO problems that use file I/O (`name.in` / `name.out`) are written as
  stdin/stdout. The statement says so. This matches USACO's current
  practice of allowing stdin/stdout.

### Checker contract

`Checker.java` is a standalone Java program (`public class Main`). It is
compiled once per judge job in a Java playground container, next to the
user's program. For each test, the judge writes three files into the
checker's working directory and runs it:

| File | Contents |
|---|---|
| `input.txt` | the test input |
| `output.txt` | the contestant's stdout |
| `answer.txt` | the reference output (`tests/NN.out`, or the reference solution's output for custom Run inputs; may be empty) |

Exit code 0 means accepted. Anything else is a wrong answer, and whatever
the checker printed is shown to the user as `Checker: <message>`. See
`src/lib/server/stdioProblem.ts` (`judgeStdio`, `runChecker`).

## Execution

Base this on `src/lib/runners/PlaygroundRunners.ts`, not on `ProgramRunner`.
The playground runners already compile a whole program and run it with
`< cojudge_stdin.txt`.

1. Add `src/lib/runners/StdioJudge.ts`:
   - `compile()` once using the matching `Playground*Runner`.
   - For each test: `stageStdin(input)`, then `run()` under `timeout <limit>`.
     Record the verdict (`AC`, `WA`, `TLE`, `RE`, `CE`), the time, and the
     first 64 KB of stdout/stderr.
   - Stop at the first failure on Submit (like LeetCode). On Run, execute
     every sample or custom input.
   - Extend `PlaygroundRunner.run` with an optional `timeoutSeconds`
     argument and return the exit code, so TLE (exit 124) and RE (non-zero)
     can be told apart. The current API only returns `{output, logs}`.
2. Large tests: CP inputs can be several MB. `stageStdin` already writes the
   input as a tar entry, which is fine. Read expected output from disk; never
   inline it in JSON responses.
3. Reuse the container pool and labels (`cojudgeContainerLabels`) so cleanup
   and concurrency limits stay the same.

## API and UI

- `src/routes/api/run/+server.ts` and `api/submit/+server.ts`: read
  `metadata.json` first. If `mode === "stdio"`, hand off to `StdioJudge` and
  return the existing `JobStatus` shape with one entry per test
  (`input`, `expected`, `output` truncated for display, `verdict`,
  `timeMs`). Function-mode code paths stay untouched.
- Problem page:
  - Show sample blocks parsed from `samples/`.
  - The test-case editor becomes a raw stdin textarea (as in the
    playground) instead of per-param fields.
  - The debugger button stays: a stdio program is a whole program, so it
    debugs through the Playground path (`startDebugSession`) with the selected
    test case fed on stdin — no function harness, no marker. The CLI form is
    `cojudge run <slug> <file> --debug-lines ... --input <file>`.
  - Show the time limit next to the difficulty.
- The progress/backup format already keys on problem id and language, so no
  change is expected there.

## CLI

- `cojudge run <slug> <file>`: runs the samples, or `--input file.txt`.
- `cojudge submit <slug> <file>`: runs all of `tests/`.
- New `cojudge verify <slug>`: runs the reference solution (`Solution.*`)
  against `tests/` and fails if any test is wrong or slower than half the
  time limit. Plugin CI uses this to validate packs.
- Shared logic lives in `bin/lib/` and is mirrored in `src/lib/server/`, the
  same way `plugins.js` and `contentPaths.js` are handled today.

## Content: `cojudge/usaco-guide` plugin

- Courses mirror USACO Guide's structure: `usaco-bronze`, `usaco-silver`,
  `usaco-gold`, `usaco-platinum`, plus `cses` grouped by CSES section.
  Within a course, sections follow USACO Guide modules and keep the
  "Easier/Harder" split.
- Problem ids are prefixed by source: `usaco-665-cow-signal`,
  `cses-1068-weird-algorithm`, `cf-1352a`.
- Statements are written in our own words, with a link to the original and
  credit to the source.
- Tests: use official data where it is downloadable and redistributable
  (check usaco.org per-contest zips). Otherwise generate tests with a
  generator script plus the reference solution, and keep the generators in
  the pack's `tools/` folder. They are not installed.
- License: USACO Guide and CSES are CC BY-NC-SA 4.0. Release the pack
  under CC BY-NC-SA 4.0 with attribution in `README.md`/`LICENSE`, keep it
  free, and make sure nothing commercial bundles it.
- Pilot: CSES Introductory (≈19) + Sorting & Searching subset + Bronze
  Simulation/Complete Search (≈30), about 50 problems in total.

## Rollout

1. Core: format parsing, `StdioJudge`, the run/submit API branch, CLI
   `run`/`submit`/`verify`, and docs (`docs/ADD_PROBLEMS.md` stdio section).
   Ship one bundled sample stdio problem plus e2e test.
2. Problem-page UI for stdin and samples.
3. Pilot plugin (50 problems), published to the `cojudge/plugins` catalog
   with `minCojudge` set to the release that ships step 1.
4. Expand the pack module by module.

## Open questions

- Does every language image handle multi-MB stdin and output within the
  limit? Benchmark C++ and Python on a 2×10⁵-line input.
- Should per-test timing be CPU time (`/usr/bin/time`) rather than wall-clock?
  Wall-clock is simpler but noisy on a Steam Deck/laptop.
- Should Python get PyPy as an option? Many CP time limits are tight for
  CPython.
