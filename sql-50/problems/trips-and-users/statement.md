For October 1–3, 2013 inclusive, exclude trips with either user banned. For each remaining day report the fraction not completed rounded to 2 decimals.

### Schema

```sql
Trips(id INTEGER, client_id INTEGER, driver_id INTEGER, city_id INTEGER, status TEXT, request_at TEXT)
Users(users_id INTEGER, banned TEXT, role TEXT)
```

Return columns: `Day`, `Cancellation Rate`. Any row order is accepted. Use one SQLite statement.
