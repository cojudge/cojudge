### SQLite

```sql
SELECT product_id,product_name FROM Product JOIN Sales USING(product_id) GROUP BY product_id HAVING min(sale_date)>='2019-01-01' AND max(sale_date)<='2019-03-31';
```
