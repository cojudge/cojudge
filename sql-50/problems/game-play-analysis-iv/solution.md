### SQLite

```sql
WITH first AS (SELECT player_id,min(event_date) start FROM Activity GROUP BY player_id) SELECT round(avg(EXISTS(SELECT 1 FROM Activity a WHERE a.player_id=f.player_id AND a.event_date=date(start,'+1 day'))),2) AS fraction FROM first f;
```
