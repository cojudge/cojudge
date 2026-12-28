Find the earliest login date per player, including sessions with zero games.

### Schema

```sql
Activity(player_id INTEGER, device_id INTEGER, event_date TEXT, games_played INTEGER)
```

Return columns: `player_id`, `first_login`. Any row order is accepted. Use one SQLite statement.
