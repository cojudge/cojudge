Pivot monthly revenue to one row per ID with twelve month columns in calendar order. Leave missing months NULL.

### Schema

```sql
Department(id INTEGER, revenue INTEGER, month TEXT)
```

Return columns: `id`, `Jan_Revenue`, `Feb_Revenue`, `Mar_Revenue`, `Apr_Revenue`, `May_Revenue`, `Jun_Revenue`, `Jul_Revenue`, `Aug_Revenue`, `Sep_Revenue`, `Oct_Revenue`, `Nov_Revenue`, `Dec_Revenue`. Any row order is accepted. Use one SQLite statement.
