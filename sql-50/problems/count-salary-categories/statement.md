Count bank accounts in each salary category: Low Salary (below 20000), Average Salary (20000 to 50000 inclusive), and High Salary (above 50000). Include categories with no accounts.

### Schema

```sql
Accounts(account_id INTEGER, income INTEGER)
```

Return columns: `category`, `accounts_count`. Any row order is accepted. Use one SQLite statement.
