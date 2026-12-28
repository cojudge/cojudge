Use the inclusive price interval covering each purchase. Return the units-weighted average price per product rounded to two decimals, or zero without sales.

### Schema

```sql
Prices(product_id INTEGER, start_date TEXT, end_date TEXT, price INTEGER)
UnitsSold(product_id INTEGER, purchase_date TEXT, units INTEGER)
```

Return columns: `product_id`, `average_price`. Any row order is accepted. Use one SQLite statement.
