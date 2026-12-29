Count, per customer, the visits that produced no transaction.

### Schema

```sql
Visits(visit_id INTEGER, customer_id INTEGER)
Transactions(transaction_id INTEGER, visit_id INTEGER, amount INTEGER)
```

Return columns: `customer_id`, `count_no_trans`. Any row order is accepted. Use one SQLite statement.
