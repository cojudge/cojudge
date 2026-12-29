# SQL 50

Requires Cojudge 0.17.0 or newer. Install SQL 50 from Explore or run `cojudge plugin install sql-50`, then refresh the course list. This also installs `runtime-sqlite` (portable CPython with SQLite). No system Python, Java or Docker is needed after installation. If the runtime download fails, retry with `cojudge plugin install runtime-sqlite`. The grader falls back to an enabled Python runtime or system Python 3.11+ with SQLite. SQL runs in a separate local process, not Docker. Use only on a trusted local installation.

These are independent SQLite adaptations of the 50 problems in LeetCode's [Top SQL 50](https://leetcode.com/studyplan/top-sql-50/) study plan, grouped by its categories: Select, Basic Joins, Basic Aggregate Functions, Sorting and Grouping, Advanced Select and Joins, Subqueries, and Advanced String Functions / Regex / Clause. Statements, examples and tests are local, not LeetCode judge data. Problems 196 and 627 check the final table after DELETE and UPDATE respectively.

```sh
cojudge init sql-50/rising-temperature --lang sql
cojudge run sql-50/rising-temperature solution.sql
cojudge submit sql-50/rising-temperature solution.sql
```

Edit `solution.sql` before running. In the browser, edit the `tables` JSON to try other inputs. Row values follow the column order in the schema. Run computes the expected result using the reference query in a fresh database. Submit uses stored answers. Column names are case-insensitive; column order, duplicate counts and NULLs matter. Only tasks marked ordered enforce row order. Use SQLite rounding as requested.
