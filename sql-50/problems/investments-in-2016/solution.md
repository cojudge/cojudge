### SQLite

```sql
SELECT round(sum(tiv_2016),2) AS tiv_2016 FROM (SELECT *,count(*) OVER (PARTITION BY tiv_2015) a,count(*) OVER (PARTITION BY lat,lon) b FROM Insurance) WHERE a>1 AND b=1;
```
