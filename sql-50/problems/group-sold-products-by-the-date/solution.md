### SQLite

```sql
SELECT sell_date,count(DISTINCT product) AS num_sold,group_concat(product) AS products FROM (SELECT DISTINCT sell_date,product FROM Activities ORDER BY sell_date,product) GROUP BY sell_date ORDER BY sell_date;
```
