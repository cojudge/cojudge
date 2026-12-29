Find the name of the user who rated the most movies (ties: lexicographically smaller name), and the movie with the highest average February 2020 rating (ties: lexicographically smaller title).

### Schema

```sql
Movies(movie_id INTEGER, title TEXT)
Users(user_id INTEGER, name TEXT)
MovieRating(movie_id INTEGER, user_id INTEGER, rating INTEGER, created_at TEXT)
```

Return columns: `results`. Any row order is accepted. Use one SQLite statement.
