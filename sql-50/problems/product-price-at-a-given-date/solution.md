### SQLite

```sql
SELECT DISTINCT product_id,coalesce((SELECT new_price FROM Products b WHERE b.product_id=a.product_id AND change_date<='2019-08-16' ORDER BY change_date DESC LIMIT 1),10) AS price FROM Products a;
```
