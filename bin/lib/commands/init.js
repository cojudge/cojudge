import fs from "fs";
import { getParam } from "../utils.js";
import { STDIO_STARTER_CODE } from "../stdioStarters.js";
import {
  ensureUserContentSeededSync,
  resolveProblemArgSync,
  resolveProblemDirSync,
  resolveProblemFileSync,
} from "../contentPaths.js";

export function handleInit(argsToUse) {
  ensureUserContentSeededSync();
  let slug = argsToUse[1];
  try {
    slug = resolveProblemArgSync(slug);
  } catch (e) {
    console.error(`Error: ${e.message}`);
    process.exitCode = 1;
    return;
  }
  if (!slug) {
    console.error("Usage: cojudge init <slug> [--lang <language>] [--output <filename>]");
    process.exit(1);
  }

  const problemsPath = resolveProblemDirSync(slug);
  if (!fs.existsSync(problemsPath)) {
    console.error(`Error: Problem slug '${slug}' not found.`);
    process.exit(1);
  }

  const metadataPath = resolveProblemFileSync(slug, "metadata.json");
  let metadata;
  try {
    metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8"));
  } catch (e) {
    console.error(`Error: Could not read metadata for problem '${slug}'.`);
    process.exit(1);
  }

  const lang = getParam(argsToUse, "--lang");
  // stdio problems are whole programs: metadata has no starterCode, so use
  // the same per-language templates as the editor (metadata may override).
  const starters = metadata.mode === "stdio"
    ? { ...STDIO_STARTER_CODE, ...(metadata.starterCode || {}) }
    : metadata.starterCode || {};
  const availableLangs = Object.keys(starters);

  if (!lang) {
    console.log(`Please specify a language using --lang <language>`);
    console.log(`Available languages for '${slug}': ${availableLangs.join(", ")}`);
    process.exit(1);
  }

  const starterCode = starters[lang];
  if (typeof starterCode !== "string") {
    console.error(`Error: No starter code for '${lang}' in '${slug}'.`);
    console.log(`Available languages for '${slug}': ${availableLangs.join(", ")}`);
    process.exit(1);
  }

  const extMap = {
    sql: ".sql",
    java: ".java",
    python: ".py",
    cpp: ".cpp",
    rust: ".rs",
    csharp: ".cs",
    go: ".go",
    typescript: ".ts",
    php: ".php",
  };

  const extension = extMap[lang] || ".txt";
  let defaultFilename = `solution${extension}`;
  if (["java", "cpp", "csharp", "go", "typescript"].includes(lang)) {
    defaultFilename = `Solution${extension}`;
  }
  const outputFilename = getParam(argsToUse, "--output") || defaultFilename;

  if (fs.existsSync(outputFilename)) {
    console.error(`Error: File '${outputFilename}' already exists. Refusing to overwrite.`);
    process.exit(1);
  }

  try {
    fs.writeFileSync(outputFilename, starterCode, "utf8");
    console.log(`Initialized '${slug}' in ${outputFilename}`);
  } catch (e) {
    console.error(`Error: Could not write to file '${outputFilename}': ${e.message}`);
    process.exit(1);
  }
}
