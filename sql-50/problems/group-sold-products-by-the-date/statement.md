For each sale date, find the number of different products sold and their names sorted lexicographically and comma-separated. Order by date.

### Schema

```sql
Activities(sell_date TEXT, product TEXT)
```

Return columns: `sell_date`, `num_sold`, `products`. Row order matters. Use one SQLite statement.
