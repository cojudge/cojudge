# SQL 50

Install from the SQL-enabled Cojudge checkout with `node bin/cojudge plugin install ./sql-50`, then refresh the course list. This also installs `runtime-sqlite` (portable CPython with SQLite). No system Python, Java or Docker is needed after installation. If the runtime download fails, retry with `node bin/cojudge plugin install runtime-sqlite`. The grader falls back to an enabled Python runtime or system Python 3.11+ with SQLite. SQL runs in a separate local process, not Docker. Use only on a trusted local installation.

These are independent SQLite adaptations of the first 50 non-Premium [Database problems](https://leetcode.com/problemset/database/) in numeric order, from 175 to 1327. Statements, examples and tests are local, not LeetCode judge data. Problem 177 uses a one-row Params table instead of a stored function. Problems 196 and 627 check the final table after DELETE and UPDATE respectively.

```sh
node bin/cojudge init sql-50/combine-two-tables --lang sql
node bin/cojudge run sql-50/combine-two-tables solution.sql
node bin/cojudge submit sql-50/combine-two-tables solution.sql
```

Edit `solution.sql` before running. In the browser, edit the `tables` JSON to try other inputs. Row values follow the column order in the schema. Run computes the expected result using the reference query in a fresh database. Submit uses stored answers. Column names are case-insensitive; column order, duplicate counts and NULLs matter. Only tasks marked ordered enforce row order. Use SQLite rounding as requested.
