Find the percentage of all users registered in each contest, rounded to 2 decimals. Order by percentage descending, then contest ID ascending.

### Schema

```sql
Users(user_id INTEGER, user_name TEXT)
Register(contest_id INTEGER, user_id INTEGER)
```

Return columns: `contest_id`, `percentage`. Row order matters. Use one SQLite statement.
