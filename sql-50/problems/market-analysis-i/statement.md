For every user report their join date and number of purchases in 2019, including zero.

### Schema

```sql
Users(user_id INTEGER, join_date TEXT, favorite_brand TEXT)
Orders(order_id INTEGER, order_date TEXT, item_id INTEGER, buyer_id INTEGER, seller_id INTEGER)
Items(item_id INTEGER, item_brand TEXT)
```

Return columns: `buyer_id`, `join_date`, `orders_in_2019`. Any row order is accepted. Use one SQLite statement.
