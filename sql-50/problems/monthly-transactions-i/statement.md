Group by YYYY-MM and country, including NULL countries. Count and total all transactions and the approved subset separately. Use zero when none are approved.

### Schema

```sql
Transactions(id INTEGER, country TEXT, state TEXT, amount INTEGER, trans_date TEXT)
```

Return columns: `month`, `country`, `trans_count`, `approved_count`, `trans_total_amount`, `approved_total_amount`. Any row order is accepted. Use one SQLite statement.
