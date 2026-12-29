### SQLite

```sql
SELECT s.machine_id,round(avg(e.timestamp-s.timestamp),3) AS processing_time FROM Activity s JOIN Activity e ON e.machine_id=s.machine_id AND e.process_id=s.process_id AND e.activity_type='end' WHERE s.activity_type='start' GROUP BY s.machine_id;
```
