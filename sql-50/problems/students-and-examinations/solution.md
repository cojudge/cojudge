### SQLite

```sql
SELECT student_id,student_name,subject_name,count(e.student_id) AS attended_exams FROM Students CROSS JOIN Subjects LEFT JOIN Examinations e USING(student_id,subject_name) GROUP BY student_id,subject_name ORDER BY student_id,subject_name;
```
