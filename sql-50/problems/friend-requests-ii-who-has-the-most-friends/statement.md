Each accepted pair counts for both people. Return the unique leader and their friend count.

### Schema

```sql
RequestAccepted(requester_id INTEGER, accepter_id INTEGER, accept_date TEXT)
```

Return columns: `id`, `num`. Any row order is accepted. Use one SQLite statement.
