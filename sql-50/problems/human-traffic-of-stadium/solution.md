### SQLite

```sql
WITH groupset AS (SELECT *,id-row_number() OVER (ORDER BY id) grp FROM Stadium WHERE people>=100) SELECT id,visit_date,people FROM groupset WHERE grp IN (SELECT grp FROM groupset GROUP BY grp HAVING count(*)>=3) ORDER BY visit_date;
```
