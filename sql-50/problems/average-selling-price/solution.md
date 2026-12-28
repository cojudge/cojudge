### SQLite

```sql
SELECT p.product_id,coalesce(round(1.0*sum(price*units)/sum(units),2),0) AS average_price
FROM Prices p LEFT JOIN UnitsSold u ON p.product_id=u.product_id
    AND purchase_date BETWEEN start_date AND end_date
GROUP BY p.product_id;
```
