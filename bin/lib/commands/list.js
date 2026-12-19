import fs from "fs";
import { isCourseDisabled } from "../plugins.js";
import { getDifficultyOrder } from "../utils.js";
import { loadProgress } from "../progress.js";
import {
  ensureUserContentSeededSync,
  getContentRoot,
  listProblemSlugsSync,
  resolveCourseFileSync,
  resolveProblemFileSync,
} from "../contentPaths.js";

export function listProblems() {
  ensureUserContentSeededSync();
  console.log(`Content: ${getContentRoot()}`);
  const blind75Path = resolveCourseFileSync("blind75", "courseinfo.json");

  try {
    let orderedSlugs = [];
    // A hidden Blind 75 no longer orders the list (its problems still show
    // under "Other problems" via listProblemSlugsSync below).
    if (fs.existsSync(blind75Path) && !isCourseDisabled("blind75")) {
      const courseInfo = JSON.parse(fs.readFileSync(blind75Path, "utf8"));
      const categories = courseInfo["category-order"] || [];
      const categoryProblems = courseInfo["problems-of-category"] || {};

      categories.forEach((cat) => {
        const slugs = categoryProblems[cat] || [];
        const problemsWithMetadata = slugs.map((slug) => {
          const metaPath = resolveProblemFileSync(slug, "metadata.json");
          let difficulty = "unknown";
          let title = slug;
          if (fs.existsSync(metaPath)) {
            try {
              const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
              difficulty = meta.difficulty || "unknown";
              title = meta.title || slug;
            } catch (e) {}
          }
          return { slug, difficulty, title };
        });

        problemsWithMetadata.sort((a, b) => {
          const diffA = getDifficultyOrder(a.difficulty);
          const diffB = getDifficultyOrder(b.difficulty);
          if (diffA !== diffB) return diffA - diffB;
          return a.title.localeCompare(b.title);
        });

        orderedSlugs.push(...problemsWithMetadata.map((p) => p.slug));
      });
    } else {
      orderedSlugs = listProblemSlugsSync();
    }

    const progress = loadProgress();
    const solved = new Set(progress.solvedSlugs || []);

    console.log(
      orderedSlugs.length > 0 && !isCourseDisabled("blind75") && fs.existsSync(blind75Path)
        ? "Available problem slugs (ordered by Blind 75 categories & difficulty):"
        : "Available problem slugs:",
    );
    orderedSlugs.forEach((s) => {
      const mark = solved.has(s) ? "\u2705" : "  ";
      console.log(`  ${mark} ${s}`);
    });

    const allFolders = listProblemSlugsSync();
    const extraSlugs = allFolders
      .filter((f) => !orderedSlugs.includes(f))
      .sort();

    if (extraSlugs.length > 0) {
      console.log("\nOther problems:");
      extraSlugs.forEach((s) => {
        const mark = solved.has(s) ? "\u2705" : "  ";
        console.log(`  ${mark} ${s}`);
      });
    }

    const totalCount = orderedSlugs.length + extraSlugs.length;
    console.log(
      `\nProgress: ${solved.size}/${totalCount} (${Math.round((solved.size / totalCount) * 100)}%)`,
    );
  } catch (e) {
    console.error("Could not list problems:", e.message);
  }
}
