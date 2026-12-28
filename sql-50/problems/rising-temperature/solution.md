### SQLite

```sql
SELECT a.id FROM Weather a JOIN Weather b ON a.recordDate=date(b.recordDate,'+1 day') WHERE a.temperature>b.temperature;
```
