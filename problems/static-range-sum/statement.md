You are given an array of `n` integers `a[1], a[2], ..., a[n]` and `q` queries. Each query gives two indices `l` and `r`. For each query, print the sum `a[l] + a[l+1] + ... + a[r]`.

This is a **standard input / output** problem: read from stdin and print to stdout. Write a complete program, not a function.

**Input**

- The first line contains two integers `n` and `q`.
- The second line contains `n` integers `a[1..n]`.
- Each of the next `q` lines contains two integers `l` and `r`.

**Output**

Print `q` lines; the `i`-th line is the answer to the `i`-th query.

**Constraints:**

- 1 ≤ n, q ≤ 2·10^5
- -10^9 ≤ a[i] ≤ 10^9
- 1 ≤ l ≤ r ≤ n
