Count exam appearances for every student and subject combination, including zeros. Order by student ID then subject name ascending.

### Schema

```sql
Students(student_id INTEGER, student_name TEXT)
Subjects(subject_name TEXT)
Examinations(student_id INTEGER, subject_name TEXT)
```

Return columns: `student_id`, `student_name`, `subject_name`, `attended_exams`. Row order matters. Use one SQLite statement.
