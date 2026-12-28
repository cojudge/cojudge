### SQLite

```sql
SELECT query_name,round(avg(1.0*rating/position),2) AS quality,round(100*avg(rating<3),2) AS poor_query_percentage FROM Queries GROUP BY query_name;
```
