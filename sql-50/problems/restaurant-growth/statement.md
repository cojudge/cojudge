Every day has customers. For each complete seven-day window show the ending day, total receipts and daily average rounded to two decimals, earliest first.

### Schema

```sql
Customer(customer_id INTEGER, name TEXT, visited_on TEXT, amount INTEGER)
```

Return columns: `visited_on`, `amount`, `average_amount`. Row order matters. Use one SQLite statement.
