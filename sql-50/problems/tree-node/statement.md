Label each node Root if it has no parent, Inner if it has a parent and children, otherwise Leaf.

### Schema

```sql
Tree(id INTEGER, p_id INTEGER)
```

Return columns: `id`, `type`. Any row order is accepted. Use one SQLite statement.
