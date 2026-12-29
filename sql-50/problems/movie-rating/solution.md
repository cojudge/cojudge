### SQLite

```sql
SELECT results FROM (SELECT u.name AS results FROM Users u JOIN MovieRating USING(user_id) GROUP BY u.user_id ORDER BY count(*) DESC,u.name ASC LIMIT 1) UNION ALL SELECT results FROM (SELECT m.title AS results FROM Movies m JOIN MovieRating USING(movie_id) WHERE substr(created_at,1,7)='2020-02' GROUP BY m.movie_id ORDER BY avg(rating) DESC,m.title ASC LIMIT 1);
```
