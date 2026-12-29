For each user, return the number of followers. Order by user ID ascending.

### Schema

```sql
Followers(user_id INTEGER, follower_id INTEGER)
```

Return columns: `user_id`, `followers_count`. Row order matters. Use one SQLite statement.
