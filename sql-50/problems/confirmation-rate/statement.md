Find the confirmation rate of each signed-up user, rounded to 2 decimal places. Users who requested no confirmations have rate 0.

### Schema

```sql
Signups(user_id INTEGER, time_stamp TEXT)
Confirmations(user_id INTEGER, time_stamp TEXT, action TEXT)
```

Return columns: `user_id`, `confirmation_rate`. Any row order is accepted. Use one SQLite statement.
