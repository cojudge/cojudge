### SQLite

```sql
SELECT user_id AS buyer_id,join_date,count(order_id) AS orders_in_2019 FROM Users LEFT JOIN Orders ON user_id=buyer_id AND order_date LIKE '2019-%' GROUP BY user_id;
```
