Board in ascending turn order until the next person would exceed 1000 kg total. Return the last person who boards. The first always fits.

### Schema

```sql
Queue(person_id INTEGER, person_name TEXT, weight INTEGER, turn INTEGER)
```

Return columns: `person_name`. Any row order is accepted. Use one SQLite statement.
