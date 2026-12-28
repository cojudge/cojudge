Report products sold at least once and only within January through March 2019 inclusive.

### Schema

```sql
Product(product_id INTEGER, product_name TEXT, unit_price INTEGER)
Sales(seller_id INTEGER, product_id INTEGER, buyer_id INTEGER, sale_date TEXT, quantity INTEGER, price INTEGER)
```

Return columns: `product_id`, `product_name`. Any row order is accepted. Use one SQLite statement.
