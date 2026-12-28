### SQLite

```sql
SELECT request_at AS Day,round(avg(status!='completed'),2) AS [Cancellation Rate] FROM Trips JOIN Users c ON c.users_id=client_id JOIN Users d ON d.users_id=driver_id WHERE c.banned='No' AND d.banned='No' AND request_at BETWEEN '2013-10-01' AND '2013-10-03' GROUP BY request_at;
```
