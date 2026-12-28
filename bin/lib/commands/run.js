import path from "path";
import fs from "fs";
import { getPIDs, getLangFromExt, ensureExecutor } from "../utils.js";
import { startServer } from "../server.js";
import {
  ensureUserContentSeededSync,
  resolveProblemArgSync,
  resolveProblemDirSync,
  resolveProblemFileSync,
} from "../contentPaths.js";

function parseDebugLines(args) {
  const debugIdx = args.findIndex(a => a === '--debug-lines');
  if (debugIdx === -1) return null;
  const val = args[debugIdx + 1];
  if (!val) return null;
  return val.split(',').map(Number).filter(n => !isNaN(n) && n > 0);
}

function stripDebugArgs(args) {
  const result = [];
  let i = 0;
  while (i < args.length) {
    if (args[i] === '--debug-lines') {
      i += 2;
    } else {
      result.push(args[i]);
      i++;
    }
  }
  return result;
}

function parseInputFile(args) {
  const idx = args.findIndex((a) => a === '--input' || a === '--stdin-file');
  if (idx === -1) return undefined;
  const val = args[idx + 1];
  if (!val || val.startsWith('-')) return null;
  return val;
}

function stripInputArgs(args) {
  const result = [];
  let i = 0;
  while (i < args.length) {
    if (args[i] === '--input' || args[i] === '--stdin-file') {
      i += 2;
    } else {
      result.push(args[i]);
      i++;
    }
  }
  return result;
}

function readPipedStdin() {
  try {
    if (process.stdin.isTTY) return '';
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

export async function handleRun(argsToUse, PORT) {
  ensureUserContentSeededSync();
  const debugLines = parseDebugLines(argsToUse);
  let cleanedArgs = argsToUse;
  if (debugLines) cleanedArgs = stripDebugArgs(cleanedArgs);

  const inputFile = parseInputFile(argsToUse);
  if (inputFile === null) {
    console.error('Error: Missing value for --input <file>.');
    process.exit(1);
  }
  if (inputFile) cleanedArgs = stripInputArgs(cleanedArgs);

  let slug = cleanedArgs[1];
  let filename = cleanedArgs[2];

  if (slug === '-h' || slug === '--help') {
    showRunHelp();
    return;
  }

  if (
    slug &&
    !filename &&
    fs.existsSync(slug) &&
    !fs.existsSync(resolveProblemDirSync(slug))
  ) {
    filename = slug;
    slug = "playground";
  }

  if (!slug || !filename) {
    showRunHelp();
    process.exit(1);
  }

  try {
    slug = resolveProblemArgSync(slug);
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  let problemId = slug;
  let isPlayground = slug === "playground";
  let testCases = [];
  let isStdio = false;

  if (!isPlayground) {
    const problemsPath = resolveProblemDirSync(slug);
    if (!fs.existsSync(problemsPath)) {
      console.error(`Error: Problem slug '${slug}' not found.`);
      process.exit(1);
    }

    const metadataPath = resolveProblemFileSync(slug, "metadata.json");
    try {
      const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
      isStdio = metadata.mode === "stdio";
      // stdio problems: samples/NN.in are the test cases (see
      // docs/design/STDIO_PROBLEMS.md); --input / piped stdin replace them below.
      testCases = isStdio ? readStdioSamples(problemsPath) : metadata.testCases || [];
    } catch (e) {
      console.error(`Error: Could not read metadata for problem '${slug}'.`);
      process.exit(1);
    }
  } else {
    problemId = "playground";
    testCases = [{}];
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

  let stdin = "";
  if (inputFile) {
    try {
      stdin = fs.readFileSync(inputFile, "utf8");
    } catch (e) {
      console.error(`Error: Could not read input file '${inputFile}': ${e.message}`);
      process.exit(1);
    }
  } else {
    stdin = readPipedStdin();
  }

  if (isStdio && (inputFile || stdin)) {
    testCases = [{ stdin }];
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

  if (isPlayground) {
    console.log(`Running '${filename}' in playground...`);
  } else {
    console.log(`Running sample tests for '${slug}' with ${filename}...`);
  }

  try {
    let apiEndpoint = isPlayground ? "/api/playground/run" : "/api/run";
    let body = isPlayground
      ? { language: lang, code: code, stdin: stdin }
      : { problemId: slug, language: lang, code: code, testCases: testCases };

    if (debugLines) {
      body.debugLines = debugLines;
    }

    const response = await fetch(`http://localhost:${PORT}${apiEndpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      let message = response.statusText;
      try {
        const errData = await response.json();
        if (errData && errData.error) message = errData.error;
      } catch (e) {}
      throw new Error(message);
    }

    const responseData = await response.json();

    if (responseData.debug) {
      console.log(`\n\x1b[36mDebug session started.\x1b[0m`);
      console.log(`Job ID: \x1b[33m${responseData.jobId}\x1b[0m`);
      console.log("");
      console.log("Commands:");
      console.log(`  cojudge debug ${responseData.jobId}          Show current state`);
      console.log(`  cojudge debug continue ${responseData.jobId}  Continue execution`);
      console.log(`  cojudge debug step ${responseData.jobId}      Step to next line`);
      console.log(`  cojudge debug stop ${responseData.jobId}      Stop debugging`);
      console.log("");

      if (responseData.state) {
        printDebugState(responseData.state, responseData.jobId);
      }
      return;
    }

    const { jobId } = responseData;

    let results = null;
    let executionTimeMs = null;
    let memoryKB = null;
    let attempts = 0;
    // stdio problems compile once and may also run a reference solution.
    const maxPolls = isStdio ? 1800 : 120;
    while (!results && attempts < maxPolls) {
      attempts++;
      const pollResponse = await fetch(
        `http://localhost:${PORT}${apiEndpoint}?jobId=${jobId}`,
      );
      const polledData = await pollResponse.json();

      if (!pollResponse.ok) {
        throw new Error(
          polledData.error || polledData.message || pollResponse.statusText,
        );
      }

      if (polledData.ready) {
        if (polledData.error) {
          throw new Error(polledData.error);
        }
        if (polledData.timeout) {
          throw new Error("Execution timed out");
        }

        if (isPlayground) {
          results = [polledData];
        } else {
          results = polledData.results;
        }
        executionTimeMs = polledData.executionTimeMs;
        memoryKB = polledData.memoryKB;
      } else {
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    if (!results) {
      throw new Error(`Execution timed out after ${maxPolls / 10} seconds`);
    }

    results.forEach((res, index) => {
      if (!isPlayground) {
        console.log(`\nTEST CASE ${String(index + 1).padStart(2, "0")}`);

        const inputStr = Object.entries(res)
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

        if (isStdio) {
          console.log(`INPUT:\n${res.stdin ?? ""}`);
          console.log(`EXPECTED:\n${res.correctAnswer ?? ""}`);
          console.log(`ACTUAL:\n${res.output ?? ""}`);
        } else {
          console.log(`INPUT: ${inputStr}`);
          console.log(`EXPECTED: ${res.correctAnswer}`);
          console.log(`ACTUAL: ${res.output}`);
        }
      } else {
        if (index > 0) console.log("\n---");
      }

      if (res.logs && res.logs.trim()) {
        console.log(`CONSOLE: ${res.logs.trim()}`);
      }

      if (res.error) {
        console.log(`ERROR: ${res.error}`);
      }

      if (res.output && isPlayground) {
        console.log(res.output);
      }

      if (!isPlayground && res.isCorrect !== undefined) {
        if (res.isCorrect) {
          console.log(`VERDICT: \x1b[32mPASS\x1b[0m`);
        } else {
          console.log(`VERDICT: \x1b[31mFAILED\x1b[0m`);
        }
      }
    });

    if (executionTimeMs != null || memoryKB != null) {
      const parts = [];
      if (executionTimeMs != null) parts.push(`Time: ${executionTimeMs.toFixed(2)} ms`);
      if (memoryKB != null) parts.push(`Memory: ${(memoryKB / 1024).toFixed(1)} MB`);
      console.log(`\n\x1b[2m${parts.join("  |  ")}\x1b[0m`);
    }
  } catch (e) {
    let msg = e.message;
    msg = msg.replace(/^Execution failed: details: /i, "");
    msg = msg.replace(/^Error: /i, "");
    msg = msg.replace(/^Error: /i, "");

    console.error(`\x1b[31m${msg}\x1b[0m`);
    process.exit(1);
  }
}

/** samples/NN.in of a stdio problem as `[{ stdin }]`, sorted by name. */
function readStdioSamples(problemDir) {
  const dir = path.join(problemDir, "samples");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".in"))
    .sort()
    .map((n) => ({ stdin: fs.readFileSync(path.join(dir, n), "utf8") }));
}

function cleanDebugOutput(output) {
  return output
    .split('\n')
    .filter((l) => l.trim() !== '---' && !l.startsWith(':::'))
    .join('\n');
}

function printDebugState(data, jobId) {
  if (data.status === 'running') {
    console.log('Status:  \x1b[33mRunning\x1b[0m (waiting to hit a breakpoint)');
    if (data.testCase) {
      console.log(`Test:    \x1b[35mcase ${data.testCase}${data.totalTestCases ? '/' + data.totalTestCases : ''}\x1b[0m`);
    }
  } else if (data.status === 'paused') {
    console.log('Status:  \x1b[36mPaused\x1b[0m');
    if (data.testCase) {
      console.log(`Test:    \x1b[35mcase ${data.testCase}${data.totalTestCases ? '/' + data.totalTestCases : ''}\x1b[0m`);
    }
    console.log(`Line:    \x1b[33m${data.line}\x1b[0m`);

    if (data.vars && Object.keys(data.vars).length > 0) {
      console.log('Variables:');
      for (const [key, value] of Object.entries(data.vars)) {
        const truncated = String(value).length > 120
          ? String(value).slice(0, 120) + '...'
          : value;
        console.log(`  \x1b[32m${key}\x1b[0m = ${truncated}`);
      }
    }

    if (data.output) {
      const cleaned = cleanDebugOutput(data.output).trim();
      if (cleaned) {
        console.log('Output so far:');
        for (const line of cleaned.split('\n')) {
          console.log(`  \x1b[90m${line}\x1b[0m`);
        }
      }
    }
  } else if (data.status === 'completed') {
    console.log('Status:  \x1b[32mCompleted\x1b[0m');
    if (data.output) {
      const cleaned = cleanDebugOutput(data.output).trim();
      if (cleaned) {
        console.log('Output:');
        for (const line of cleaned.split('\n')) {
          console.log(`  ${line}`);
        }
      }
    }
  }
  console.log('');
}

function showRunHelp() {
  console.log(`
cojudge run - Execute code against sample test cases

Usage:
  cojudge run <slug> <file>        Run sample tests for a problem
  cojudge run <file>               Run a standalone playground file
  cojudge run <slug> <file> --debug-lines <lines>  Debug a solution against a problem's test cases
  cojudge run <file> --debug-lines <lines>         Debug a playground file

Stdin (playground and stdio problems):
  For stdio (competitive-programming) problems the samples are run by
  default; piped stdin or --input runs that single input instead, checked
  against the reference solution.
  Piped stdin is forwarded to the program, e.g.:
    echo "5" | cojudge run main.cpp
    cojudge run main.py < input.txt
  Alternatively: cojudge run main.cpp --input input.txt

Options:
  --debug-lines <lines>   Comma-separated line numbers to set breakpoints
                          (e.g. --debug-lines 5,10,15)
                          Breakpoints refer to line numbers in your file.
                          stdio problems debug the whole program like the
                          Playground, fed by --input / piped stdin, or the
                          first sample when neither is given.
  --input <file>          File whose contents are fed to the program on stdin
                          (playground or stdio problems; overrides piped stdin)

Examples:
  cojudge run two-sum Solution.py
  cojudge run my-script.py
  echo "42" | cojudge run main.cpp
  cojudge run main.cpp --input input.txt
  cojudge run two-sum Solution.java --debug-lines 4,7
  cojudge run my-script.rs --debug-lines 3,8,12
  cojudge run static-range-sum main.cpp --debug-lines 8,12 --input input.txt
`);
}
