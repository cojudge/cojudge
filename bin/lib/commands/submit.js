import path from "path";
import fs from "fs";
import { getPIDs, getLangFromExt, ensureExecutor } from "../utils.js";
import { startServer } from "../server.js";
import { markProblem } from "../progress.js";
import {
  ensureUserContentSeededSync,
  resolveProblemArgSync,
  resolveProblemDirSync,
} from "../contentPaths.js";

export async function handleSubmit(argsToUse, PORT) {
  ensureUserContentSeededSync();
  let slug = argsToUse[1];
  try {
    slug = resolveProblemArgSync(slug);
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  const filename = argsToUse[2];

  if (slug === '-h' || slug === '--help') {
    console.log(`
cojudge submit - Submit code against official test cases

Usage:
  cojudge submit <slug> <file>   Submit code for a problem

Examples:
  cojudge submit two-sum Solution.py
  cojudge submit valid-parens stack.cpp
`);
    return;
  }

  if (!slug || !filename) {
    console.log(`
cojudge submit - Submit code against official test cases

Usage:
  cojudge submit <slug> <file>   Submit code for a problem

Examples:
  cojudge submit two-sum Solution.py
  cojudge submit valid-parens stack.cpp
`);
    process.exit(1);
  }

  const problemsPath = resolveProblemDirSync(slug);
  if (!fs.existsSync(problemsPath)) {
    console.error(`Error: Problem slug '${slug}' not found.`);
    process.exit(1);
  }

  if (!fs.existsSync(filename)) {
    console.error(`Error: File '${filename}' does not exist.`);
    process.exit(1);
  }

  const ext = path.extname(filename);
  const lang = getLangFromExt(ext);
  ensureExecutor(lang);
  let code = "";
  try {
    code = fs.readFileSync(filename, "utf8");
  } catch (e) {
    console.error(`Error: Could not read file ${filename}: ${e.message}`);
    process.exit(1);
  }

  const pids = getPIDs(PORT);
  if (pids.length === 0) {
    console.log("Server not running. Starting it first...");
    await new Promise((resolve) => {
      startServer(PORT, () => {
        resolve();
      }, false);
    });
  }

  try {
    const statusResponse = await fetch(
      `http://localhost:${PORT}/api/image/status?language=${lang}`,
    );
    if (statusResponse.ok) {
      const statusData = await statusResponse.json();
      if (!statusData.present) {
        if (lang === 'sql') {
          console.error('SQLite unavailable. Install it with cojudge plugin install runtime-sqlite');
          process.exit(1);
        }
        console.error(
          `\x1b[33mWarning: Docker image for ${lang} (${statusData.image}) is not found.\x1b[0m`,
        );
        console.error(
          `Please run 'cojudge ${filename}' to download it via the UI, or run:`,
        );
        console.error(`\x1b[36mdocker pull ${statusData.image}\x1b[0m`);
        process.exit(1);
      }
    }
  } catch (e) {
  }

  let isStdio = false;
  try {
    const metadata = JSON.parse(fs.readFileSync(path.join(problemsPath, "metadata.json"), "utf8"));
    isStdio = metadata.mode === "stdio";
  } catch {}

  console.log(`Submitting '${slug}' with ${filename}...`);

  try {
    let startTcNo = 0;
    let totalTcCount = 0;
    let passedTcCount = 0;
    let keepRunning = true;
    let accumulatedTimeMs = null;
    let maxMemoryKB = null;

    while (keepRunning) {
      const response = await fetch(`http://localhost:${PORT}/api/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId: slug,
          language: lang,
          code: code,
          startTcNo: startTcNo,
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || response.statusText);
      }

      const { jobId } = await response.json();

      let jobResult = null;
      let attempts = 0;
      // stdio problems run every official test in one job.
      const maxPolls = isStdio ? 3000 : 120;
      while (!jobResult && attempts < maxPolls) {
        attempts++;
        const pollResponse = await fetch(
          `http://localhost:${PORT}/api/submit?jobId=${jobId}`,
        );
        const data = await pollResponse.json();

        if (!pollResponse.ok || data.error) {
          if (data.errorTestCase) {
            const testNo = (data.errorTestIndex ?? startTcNo) + 1;
            const inputStr = Object.entries(data.errorTestCase)
              .filter(([key]) =>
                !["output", "logs", "isCorrect", "correctAnswer", "error"].includes(key)
              )
              .map(([key, value]) => `${key} = ${value}`)
              .join(", ");
            console.log(`\n\x1b[31mFAILED\x1b[0m at Test Case ${testNo}`);
            console.log(`INPUT: ${inputStr}`);
          }
          let msg = data.error || pollResponse.statusText;
          msg = msg.replace(/^Submission failed: details: /i, "");
          msg = msg.replace(/^Error: /i, "");
          if (msg.includes('SIGSEGV')) {
            console.error('\x1b[33mHint: Segmentation fault — check for out-of-bounds array access or null pointer dereference.\x1b[0m');
          } else if (msg.includes('SIGFPE')) {
            console.error('\x1b[33mHint: Floating point exception — check for division by zero or arithmetic overflow.\x1b[0m');
          } else if (msg.includes('SIGABRT')) {
            console.error('\x1b[33mHint: Abort — check for assertion failures or unhandled exceptions.\x1b[0m');
          }
          throw new Error(msg);
        }

        if (data.ready) {
          if (data.timeout) throw new Error("Time Limit Exceeded");
          jobResult = data;
        } else {
          await new Promise((r) => setTimeout(r, 100));
        }
      }

      if (!jobResult) throw new Error("Submission timed out");

      if (jobResult.executionTimeMs != null) {
        accumulatedTimeMs = (accumulatedTimeMs || 0) + jobResult.executionTimeMs;
      }
      if (jobResult.memoryKB != null) {
        maxMemoryKB = Math.max(maxMemoryKB || 0, jobResult.memoryKB);
      }

      totalTcCount = jobResult.totalTc || totalTcCount;

      const firstFailed = (jobResult.results || []).find((r) => !r.isCorrect);

      if (firstFailed) {
        const passedInThisBatch = (jobResult.results || []).filter((r, idx) => {
          const failedIdx = (jobResult.results || []).findIndex(
            (res) => !res.isCorrect,
          );
          return idx < failedIdx;
        }).length;

        passedTcCount = startTcNo + passedInThisBatch;

        console.log(
          `\n\x1b[31mFAILED\x1b[0m at Test Case ${passedTcCount + 1}`,
        );

        const inputStr = Object.entries(firstFailed)
          .filter(
            ([key]) =>
              ![
                "output",
                "logs",
                "isCorrect",
                "correctAnswer",
                "error",
                "verdict",
                "timeMs",
              ].includes(key),
          )
          .map(([key, value]) => `${key} = ${value}`)
          .join(", ");

        console.log(`INPUT: ${inputStr}`);
        console.log(`EXPECTED: ${firstFailed.correctAnswer}`);
        console.log(`ACTUAL: ${firstFailed.output}`);
        if (firstFailed.error) {
          console.log(`ERROR: ${firstFailed.error}`);
        }
        if (firstFailed.logs && firstFailed.logs.trim()) {
          console.log(`CONSOLE: ${firstFailed.logs.trim()}`);
        }

        console.log(
          `\nSummary: ${passedTcCount}/${totalTcCount} test cases passed.`,
        );

        const metricsParts = [];
        if (accumulatedTimeMs != null) metricsParts.push(`Time: ${accumulatedTimeMs.toFixed(2)} ms`);
        if (maxMemoryKB != null) metricsParts.push(`Memory: ${(maxMemoryKB / 1024).toFixed(1)} MB`);
        if (metricsParts.length > 0) console.log(`\x1b[2m${metricsParts.join("  |  ")}\x1b[0m`);

        process.exit(1);
      }

      startTcNo += (jobResult.results || []).length;

      // stdio jobs (and an exhausted function-mode batch) report completion
      // via allAccepted with no per-test results.
      if (jobResult.allAccepted || startTcNo >= totalTcCount) {
        passedTcCount = totalTcCount;
        keepRunning = false;
        console.log(`\n\x1b[32mACCEPTED\x1b[0m`);
        console.log(
          `Summary: ${passedTcCount}/${totalTcCount} test cases passed.`,
        );

        const metricsParts = [];
        if (accumulatedTimeMs != null) metricsParts.push(`Time: ${accumulatedTimeMs.toFixed(2)} ms`);
        if (maxMemoryKB != null) metricsParts.push(`Memory: ${(maxMemoryKB / 1024).toFixed(1)} MB`);
        if (metricsParts.length > 0) console.log(`\x1b[2m${metricsParts.join("  |  ")}\x1b[0m`);

        markProblem(slug, true);
      } else {
        process.stdout.write(
          `Testing... ${startTcNo}/${totalTcCount} passed\r`,
        );
      }
    }
  } catch (e) {
    let msg = e.message;
    msg = msg.replace(/^Submission failed: details: /i, "");
    msg = msg.replace(/^Error: /i, "");
    console.error(`\x1b[31m${msg}\x1b[0m`);
    process.exit(1);
  }
}
