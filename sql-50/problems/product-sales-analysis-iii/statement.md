For each product return all individual sales in its earliest sale year.

### Schema

```sql
Sales(sale_id INTEGER, product_id INTEGER, year INTEGER, quantity INTEGER, price INTEGER)
Product(product_id INTEGER, product_name TEXT)
```

Return columns: `product_id`, `first_year`, `quantity`, `price`. Any row order is accepted. Use one SQLite statement.
