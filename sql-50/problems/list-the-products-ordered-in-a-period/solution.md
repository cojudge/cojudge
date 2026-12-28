### SQLite

```sql
SELECT product_name,sum(unit) AS unit FROM Products JOIN Orders USING(product_id) WHERE order_date LIKE '2020-02-%' GROUP BY product_id HAVING sum(unit)>=100;
```
