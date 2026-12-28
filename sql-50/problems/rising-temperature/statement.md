Return IDs where the temperature exceeds that of the previous calendar day. Skip gaps.

### Schema

```sql
Weather(id INTEGER, recordDate TEXT, temperature INTEGER)
```

Return columns: `id`. Any row order is accepted. Use one SQLite statement.
