List salespeople who have never sold to RED, even if they made no sales.

### Schema

```sql
SalesPerson(sales_id INTEGER, name TEXT, salary INTEGER, commission_rate INTEGER, hire_date TEXT)
Company(com_id INTEGER, name TEXT, city TEXT)
Orders(order_id INTEGER, order_date TEXT, com_id INTEGER, sales_id INTEGER, amount INTEGER)
```

Return columns: `name`. Any row order is accepted. Use one SQLite statement.
