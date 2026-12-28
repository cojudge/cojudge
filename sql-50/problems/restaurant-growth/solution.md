### SQLite

```sql
WITH daily AS (SELECT visited_on,sum(amount) receipts FROM Customer GROUP BY visited_on), rolling AS (SELECT visited_on,sum(receipts) OVER win amount,count(*) OVER win days FROM daily WINDOW win AS (ORDER BY visited_on ROWS 6 PRECEDING)) SELECT visited_on,amount,round(amount/7.0,2) AS average_amount FROM rolling WHERE days=7 ORDER BY visited_on;
```
