### SQLite

```sql
SELECT name AS Customers FROM Customers WHERE NOT EXISTS (SELECT 1 FROM Orders WHERE customerId=Customers.id);
```
