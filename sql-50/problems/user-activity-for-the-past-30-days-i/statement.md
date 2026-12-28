Count unique active users per day from June 28 through July 27, 2019 inclusive. Any event counts; omit empty days.

### Schema

```sql
Activity(user_id INTEGER, session_id INTEGER, activity_date TEXT, activity_type TEXT)
```

Return columns: `day`, `active_users`. Any row order is accepted. Use one SQLite statement.
