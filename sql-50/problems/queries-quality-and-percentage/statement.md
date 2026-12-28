Per query name compute the mean of rating divided by position and the percentage of ratings below 3. Round both to two decimals.

### Schema

```sql
Queries(query_name TEXT, result TEXT, position INTEGER, rating INTEGER)
```

Return columns: `query_name`, `quality`, `poor_query_percentage`. Any row order is accepted. Use one SQLite statement.
