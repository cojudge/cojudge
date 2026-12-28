List each author who viewed their own work at least once. Remove duplicates and sort by ascending author ID.

### Schema

```sql
Views(article_id INTEGER, author_id INTEGER, viewer_id INTEGER, view_date TEXT)
```

Return columns: `id`. Row order matters. Use one SQLite statement.
