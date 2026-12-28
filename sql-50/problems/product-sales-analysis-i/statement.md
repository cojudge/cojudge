For each sale show the product name, sale year and unit price. Preserve repeated rows.

### Schema

```sql
Sales(sale_id INTEGER, product_id INTEGER, year INTEGER, quantity INTEGER, price INTEGER)
Product(product_id INTEGER, product_name TEXT)
```

Return columns: `product_name`, `year`, `price`. Any row order is accepted. Use one SQLite statement.
