List every person with their city and state. Keep people without an address, using NULL for both location fields.

### Schema

```sql
Person(personId INTEGER, lastName TEXT, firstName TEXT)
Address(addressId INTEGER, personId INTEGER, city TEXT, state TEXT)
```

Return columns: `firstName`, `lastName`, `city`, `state`. Any row order is accepted. Use one SQLite statement.
