### SQLite

```sql
SELECT s.user_id,coalesce(round(1.0*sum(c.action='confirmed')/count(c.action),2),0) AS confirmation_rate FROM Signups s LEFT JOIN Confirmations c USING(user_id) GROUP BY s.user_id;
```
