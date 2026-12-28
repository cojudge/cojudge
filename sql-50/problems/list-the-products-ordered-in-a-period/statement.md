For February 2020 total units by product. Show the names and totals for products reaching at least 100 units.

### Schema

```sql
Products(product_id INTEGER, product_name TEXT, product_category TEXT)
Orders(product_id INTEGER, order_date TEXT, unit INTEGER)
```

Return columns: `product_name`, `unit`. Any row order is accepted. Use one SQLite statement.
