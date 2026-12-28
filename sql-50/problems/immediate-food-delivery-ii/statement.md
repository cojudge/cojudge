Consider only the earliest order per customer. What percentage requested delivery on the order date? Round to two decimals.

### Schema

```sql
Delivery(delivery_id INTEGER, customer_id INTEGER, order_date TEXT, customer_pref_delivery_date TEXT)
```

Return columns: `immediate_percentage`. Any row order is accepted. Use one SQLite statement.
