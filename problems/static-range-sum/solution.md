## Prefix sums

Let `p[0] = 0` and `p[i] = p[i-1] + a[i]`. Then

```
a[l] + ... + a[r] = p[r] - p[l-1]
```

Building `p` takes O(n), and each query then takes O(1), so the total is O(n + q). A naive loop per query is O(n·q) = 4·10^10 in the worst case, which is far too slow.

Two CP-specific pitfalls:

- **Overflow:** a sum can reach about 2·10^14, so use `long` / `long long` / `i64`.
- **I/O speed:** up to about 6·10^5 numbers. Use buffered readers and writers, e.g. `ios::sync_with_stdio(false)` in C++, `sys.stdin.readline` or `sys.stdin.buffer.read()` in Python, and `BufferedReader` with a `StringBuilder` in Java.
