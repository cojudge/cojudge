# Adding a Problem to Cojudge

This guide explains how to add a new problem to Cojudge, with examples for both standard function-based problems and class-based design problems.

## Where content lives (`~/cojudge`)

For local use, Cojudge keeps all editable content in your home folder:

```
~/cojudge/
├── problems/<slug>/
│   ├── statement.md        # Problem description (Markdown)
│   ├── metadata.json       # Metadata, starter code, sample tests, hints
│   ├── official-tests.json # Comprehensive test cases for submission
│   ├── Marker.java         # Reference solution + validation logic
│   └── solution.md         # Optional — Approach, complexity, and Python solution
└── courses/<course-id>/courseinfo.json
```

On first start, Cojudge copies (seeds) the repo's bundled `problems/` and `courses/` into `~/cojudge`. Afterwards `~/cojudge` is the source of truth: view / edit / add problems, test cases, solutions, and courses by managing files there — changes take effect immediately (refresh the browser or re-run the CLI, no restart needed). Missing files are re-seeded from the bundled copy, unedited copies auto-update when a new Cojudge version ships fixes, and your edits are never overwritten. If a problem shows as "Modified" but you never edited it, reset it in Manage Problems (or `cojudge sync --reset <slug>`). Set `COJUDGE_CONTENT_DIR` (or `COJUDGE_HOME`) to use a different folder.

Only `statement.md`, `metadata.json`, `official-tests.json`, and `Marker.java` are required. `solution.md` is optional — if present, a "Reference Solution" button appears in the UI.

After creating the problem files, register it in `~/cojudge/courses/blind75/courseinfo.json`.

> Problems for the LeetCode 1000 pack (or any other pack) belong in that pack's repo, not here. See [`PLUGINS.md`](PLUGINS.md).

> Contributing to the repo itself? Edit `problems/` / `courses/` in the repo — those are the seed contents that get copied to `~/cojudge` on first start.

---

## 1. `statement.md`

Write the problem description in Markdown. Include examples and constraints.

```markdown
Given an array of integers `nums` and an integer `target`, return indices of the two numbers
such that they add up to `target`. If no such pair exists, return an empty array.

**Example 1:**
```
Input: nums = [2,7,11,15], target = 9
Output: [0,1]
Explanation: Because nums[0] + nums[1] == 9, we return [0, 1].
```

**Constraints:**
- `2 <= nums.length <= 10^4`
- `-10^9 <= nums[i] <= 10^9`
```

---

## 2. `metadata.json`

### Required Fields

| Field | Description |
|---|---|
| `id` | Slug matching the folder name |
| `title` | Display title (e.g. `"1. Two Sum"`) |
| `difficulty` | `"Easy"`, `"Medium"`, or `"Hard"` |
| `link` | LeetCode problem URL |
| `category` | Category slug (e.g. `"array"`, `"tree"`, `"heap"`) |
| `examples` | Array of `{input, output, explanation?}` for the UI |
| `starterCode` | Object mapping language keys to starter code strings |
| `testCases` | Array of sample test cases (used by `cojudge run`) |
| `functionName` | The method name the user implements |
| `params` | Array of `{name, type}` descriptors |
| `outputType` | The return type of the function |
| `hints` | Array of hint strings for the UI |

### Supported Parameter / Output Types

| Type | Description | Example Value |
|---|---|---|
| `int` | Integer | `42` |
| `string` | String | `"hello"` |
| `boolean` | Boolean | `true` |
| `int_array` | 1D integer array | `"[1,2,3]"` |
| `int_array_2d` | 2D integer array | `"[[1,2],[3,4]]"` |
| `string_array` | String array | `"[\"a\",\"b\"]"` |
| `string_list` | List of strings (output only) | `["null","1.0"]` |
| `string_list_2d` | 2D list of strings | `[["a","b"],["c"]]` |
| `int_list` | List of integers | `[1,2,3]` |
| `int_list_2d` | 2D list of integers | `[[1,2],[3,4]]` |
| `list_node` | Linked list node | `"[1,2,3]"` |
| `list_node_array` | Array of linked lists | `"[[1,2],[3,4]]"` |
| `tree_node` | Binary tree (BFS serialization) | `"[4,2,7,1,3,6,9]"` |
| `char_array_2d` | 2D char array | `"[[\"a\",\"b\"],[\"c\"]]"` |

### Starter Code Per Language

Include starter code for each supported language. The class/method names follow each language's conventions:

```json
{
  "starterCode": {
    "java": "class Solution {\n    public int[] twoSum(int[] nums, int target) {\n        \n    }\n}",
    "python": "from typing import List\nclass Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        ",
    "cpp": "#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<int> twoSum(vector<int>& nums, int target) {\n        return {};\n    }\n};",
    "csharp": "public class Solution {\n    public int[] TwoSum(int[] nums, int target) {\n        \n    }\n}",
    "rust": "pub struct Solution;\n\nimpl Solution {\n    pub fn two_sum(nums: Vec<i32>, target: i32) -> Vec<i32> {\n        \n    }\n}"
  }
}
```

**Naming conventions by language:**

| Language | Class Name | Method Name | Conventions |
|---|---|---|---|
| Java | `Solution` | `camelCase` | Standard Java |
| Python | `Solution` | `snake_case` | PEP 8 |
| C++ | `Solution` | `camelCase` | Common C++ style |
| C# | `Solution` | `PascalCase` | .NET conventions |
| Rust | `Solution` (struct) | `snake_case` | Rust conventions |

### Test Cases

`testCases` in `metadata.json` are the sample tests shown to the user and used by `cojudge run`. Each test case object has keys matching `params` names:

```json
{
  "testCases": [
    { "nums": "[2,7,11,15]", "target": 9 },
    { "nums": "[3,2,4]", "target": 6 }
  ]
}
```

Array values are stored as **JSON strings**. For example, `int_array` value `[2,7,11,15]` is written as `"[2,7,11,15]"`.

### Complete Example (Standard Function-Based Problem)

```json
{
  "id": "two-sum",
  "title": "1. Two Sum",
  "difficulty": "Easy",
  "link": "https://leetcode.com/problems/two-sum/",
  "category": "array",
  "examples": [
    {
      "input": "nums = [2,7,11,15], target = 9",
      "output": "[0,1]",
      "explanation": "Because nums[0] + nums[1] == 9, we return [0, 1]."
    }
  ],
  "starterCode": {
    "java": "class Solution {\n    public int[] twoSum(int[] nums, int target) {\n        \n    }\n}",
    "python": "from typing import List\nclass Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        ",
    "cpp": "#include <vector>\nusing namespace std;\n\nclass Solution {\npublic:\n    vector<int> twoSum(vector<int>& nums, int target) {\n        return {};\n    }\n};",
    "csharp": "public class Solution {\n    public int[] TwoSum(int[] nums, int target) {\n        \n    }\n}",
    "rust": "pub struct Solution;\n\nimpl Solution {\n    pub fn two_sum(nums: Vec<i32>, target: i32) -> Vec<i32> {\n        \n    }\n}"
  },
  "testCases": [
    { "nums": "[2,7,11,15]", "target": 9 },
    { "nums": "[3,2,4]", "target": 6 },
    { "nums": "[3,3]", "target": 6 }
  ],
  "functionName": "twoSum",
  "params": [
    { "name": "nums", "type": "int_array" },
    { "name": "target", "type": "int" }
  ],
  "outputType": "int_array",
  "hints": [
    "Use HashMap. The key will be `nums[i]` while the value will be `i`."
  ]
}
```

---

## 3. `official-tests.json`

An array of test case objects with the same shape as `testCases` in `metadata.json`, but more comprehensive. The system runs these when the user clicks **Submit**.

**No need to write expected outputs.** The judge automatically computes them from `Marker.java`.

```json
[
  { "nums": "[2,7,11,15]", "target": 9 },
  { "nums": "[3,2,4]", "target": 6 },
  { "nums": "[1,2,3,4,5]", "target": 9 },
  { "nums": "[-1,-2,-3,-4,-5]", "target": -8 },
  { "nums": "[2147483647, -2147483648, 1]", "target": -1 }
]
```

### Large Test Cases

For large inputs that would slow down batching, mark them with `_isLargeTest`:

```json
{
  "nums": "@javascript:JSON.stringify([...Array(500000).fill(1), 2, 2])",
  "target": 4,
  "_isLargeTest": true
}
```

The `@javascript:` prefix lets you generate data dynamically. Large tests are executed alone rather than batched.

---

## 4. `Marker.java`

The marker class is always written in **Java** and must contain two methods:

### 4.1 Reference Solution

A method matching the `functionName` signature from `metadata.json`. This is the correct solution.

```java
import java.util.*;
class Marker {
    public int[] twoSum(int[] nums, int target) {
        Map<Integer, Integer> map = new HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            int want = target - nums[i];
            if (map.containsKey(want))
                return new int[]{map.get(want), i};
            map.put(nums[i], i);
        }
        return new int[]{};
    }
}
```

### 4.2 Validation Method

A method `isCorrect` that receives the same input parameters plus the user's output, and returns `boolean`.

The output parameter type matches `outputType` from `metadata.json`:
- `int_array` → `int[]`
- `string_list` → `List<String>`
- `tree_node` → `TreeNode`
- `boolean` → `boolean`

```java
public boolean isCorrect(int[] nums, int target, int[] output) {
    if (output.length == 0) return twoSum(nums, target).length == 0;
    return nums[output[0]] + nums[output[1]] == target;
}
```

### Example with Tree Nodes

```java
class Marker {
    public TreeNode invertTree(TreeNode root) {
        if (root == null) return null;
        TreeNode left = invertTree(root.left);
        root.left = invertTree(root.right);
        root.right = left;
        return root;
    }
    
    public boolean isCorrect(TreeNode root, TreeNode output) {
        return equalTrees(output, invertTree(root));
    }
    
    private boolean equalTrees(TreeNode a, TreeNode b) {
        if (a == null && b == null) return true;
        if (a == null || b == null) return false;
        return a.val == b.val && equalTrees(a.left, b.left) && equalTrees(a.right, b.right);
    }
}
```

---

## 5. `solution.md` (Optional)

A Markdown file with a walkthrough of the solution approach. When present, the UI shows a "Reference Solution" button on the problem page. It should follow this format:

````markdown
## Approach

[2-4 sentences explaining the algorithm]

## Complexity Analysis

- **Time Complexity:** O(?)
- **Space Complexity:** O(?)

## Implementation

```python
from typing import List
class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        ...
```
````

The implementation should be **Python** and must pass all official tests (`cojudge submit`).

---

## 6. Class-Based Problems (Design Problems)

For problems like **74. Find Median from Data Stream** where the user implements a class with multiple methods (not a single function), add a `classProblem` field to `metadata.json`:

```json
{
  "classProblem": {
    "userClassName": "MedianFinder"
  },
  "functionName": "solve",
  "params": [
    { "name": "operations", "type": "string_array" },
    { "name": "values", "type": "int_array_2d" }
  ],
  "outputType": "string_list"
}
```

### How It Works

Test cases are encoded as parallel arrays of operations and their values:

```
Operations: ["MedianFinder", "addNum", "findMedian", "addNum", "findMedian"]
Values:     [[],          [1],      [],          [2],      []]
Output:     [null,        null,     1.0,         null,     1.5]
```

The user writes their class (e.g. `MedianFinder`) directly. The runner auto-generates a `Solution` wrapper that dispatches operations to the user's class. **The user never writes a `solve` function.**

### Starter Code for Class Problems

```json
{
  "starterCode": {
    "java": "class MedianFinder {\n    public MedianFinder() {\n        \n    }\n    public void addNum(int num) {\n        \n    }\n    public double findMedian() {\n        return 0.0;\n    }\n}",
    "python": "class MedianFinder:\n    def __init__(self):\n        \n    def addNum(self, num: int) -> None:\n        \n    def findMedian(self) -> float:\n        return 0.0",
    "cpp": "class MedianFinder {\npublic:\n    MedianFinder() {}\n    void addNum(int num) {}\n    double findMedian() { return 0.0; }\n};",
    "csharp": "public class MedianFinder {\n    public MedianFinder() {}\n    public void AddNum(int num) {}\n    public double FindMedian() { return 0.0; }\n}",
    "rust": "pub struct MedianFinder {}\n\nimpl MedianFinder {\n    pub fn new() -> Self { MedianFinder {} }\n    pub fn add_num(&mut self, num: i32) {}\n    pub fn find_median(&self) -> f64 { 0.0 }\n}"
  }
}
```

**Method naming conventions for class problems:**

| Language | Constructor | Methods |
|---|---|---|
| Java | `MedianFinder()` | `addNum`, `findMedian` |
| Python | `__init__` | `addNum`, `findMedian` |
| C++ | `MedianFinder()` | `addNum`, `findMedian` |
| C# | `MedianFinder()` | `AddNum`, `FindMedian` |
| Rust | `new()` | `add_num`, `find_median` |

### Marker.java for Class Problems

The `Marker.java` must include the `solve` function that dispatches operations to the reference implementation:

```java
class Marker {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        MedianFinder mf = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("MedianFinder")) {
                mf = new MedianFinder();
                result.add("null");
            } else if (op.equals("addNum")) {
                mf.addNum(values[i][0]);
                result.add("null");
            } else if (op.equals("findMedian")) {
                double med = mf.findMedian();
                if (med == (long) med)
                    result.add(String.valueOf((long) med) + ".0");
                else
                    result.add(String.valueOf(med));
            }
        }
        return result;
    }
    
    public boolean isCorrect(String[] operations, int[][] values, List<String> output) {
        return solve(operations, values).equals(output);
    }
    
    class MedianFinder {
        // reference implementation using two heaps
    }
}
```

### Constructors with arguments and value-returning methods

Most design problems use a no-arg constructor, but some (e.g. **519. Random Flip Matrix**) need constructor arguments and methods that return values. The harness supports this: the constructor reads its arguments from `values[i]`, and each call's output is recorded as a string in the result list. Reference: `random-flip-matrix` (`FlipMatrix(m, n)` + `flip()`/`reset()`).

- Test cases use the same `operations` / `values` shape: `values[i]` holds the constructor args (e.g. `[m, n]`) when `operations[i]` is the class name, and `[]` otherwise.
- The auto-generated `Solution.solve` wrapper emits `"null"` for the constructor and `void` methods, and a serialized form for value-returning methods (`flip` emits `"[r,c]"`).
- `Marker.isCorrect` must property-check the trace (bounds, no repeats since the last `reset`) rather than compare against `solve` exactly, since outputs are non-deterministic.
- Name the user class anything **except** `Solution` (the harness reserves that name for its driver wrapper).

---

## 7. Interactive Judge Problems (e.g. Guess the Word)

Some LeetCode problems are interactive: the solution must call a judge API
instead of (only) returning an answer. The harness supports this via an
`interactive` field in `metadata.json`. Two flavors exist:

### 7a. Transcript verdict (e.g. Guess the Word)

The user's function returns nothing (`void`/`None`); success is the judge
state. Used by `kind: "guess-word"`:

```json
{
  "functionName": "findSecretWord",
  "params": [
    { "name": "wordlist", "type": "string_array" },
    { "name": "secret", "type": "string" }
  ],
  "outputType": "string",
  "interactive": { "kind": "guess-word", "secretField": "secret", "maxGuesses": 10 }
}
```

Rules:

- `params` keep the judge-only field (`secret`) so `Marker.isCorrect` can see
  it, but the runner **never passes it to user code**. Instead it builds a
  `Master(secret, wordlist)` and calls `sol.findSecretWord(wordlist, master)`.
- The user's function returns nothing (`void`/`None`); success is the judge
  state. After each test case the runner prints a harness-generated transcript
  as `:::RESULT:::`: `solved:N` (secret guessed in N calls, N <= max) or
  `failed:N`. User code cannot forge it.
- `Master` API per language: Java `master.guess(String)->int`, Python
  `master.guess(str)->int`, C++ `master.guess(string)->int`, C#
  `master.Guess(string)->int`, Rust `master.guess(&str)->i32` (takes
  `&mut Master`), Go `master.Guess(string) int` (takes `*Master`), TypeScript
  `master.guess(string): number` (`import { Master } from './Master'`),
  PHP `$master->guess($word)`. `guess` returns match count, or `-1` if the
  word is not in `wordlist`. Every call counts, including misses.
- `Marker.java` implements **only**
  `isCorrect(wordlist, secret, transcript)` (e.g. `transcript.startsWith("solved:")`
  with count `<= 10`). No reference `findSecretWord` is needed: the displayed
  correct answer is the secret itself.
- Add at least one large test (e.g. 30 words) to `official-tests.json` so a
  naive guess-everything strategy exceeds the budget while minimax passes.

Reference: `guess-the-word`.

### 7b. Return-value judges (binary-search / query APIs)

Most interactive problems return an answer but must obtain the hidden data
through a judge API (`guess`, `isBadVersion`, `ArrayReader.get`,
`MountainArray.get/length`, `knows`). These use a judge kind with a call
budget; the runner builds the judge from the hidden field and calls the user
function with it:

```json
{
  "functionName": "guessNumber",
  "params": [
    { "name": "n", "type": "int" },
    { "name": "pick", "type": "int" }
  ],
  "outputType": "int",
  "interactive": { "kind": "guess-number", "secretField": "pick", "maxGuesses": 100 }
}
```

Supported kinds (`secretField` names the hidden param that user code never sees):

| `kind` | Hidden field | User signature | Judge API | Budget |
|---|---|---|---|---|
| `guess-number` (374) | `pick: int` | `guessNumber(n, game)` | `guess(num)` → `-1`/`1`/`0` | 100 calls |
| `first-bad` (278) | `bad: int` | `firstBadVersion(n, vc)` | `isBadVersion(v)` → `bool` | 100 calls |
| `array-reader` (702) | `secret: int_array` | `search(reader, target)` | `get(i)` → value or `2147483647` past the end | 10000 calls |
| `mountain-array` (1095) | `mountainArr: int_array` | `findInMountainArray(target, mountainArr)` | `get(i)` / `length()` | 100 `get` calls |
| `celebrity` (277) | `graph: int_array_2d` | `findCelebrity(n, relation)` (`n` = matrix rows) | `knows(a, b)` → `bool` | `maxGuesses + perN * n` |

Rules:

- The runner calls the user function, prints the returned answer as
  `:::RESULT:::`, and separately counts judge API calls. Calls beyond the
  budget print `over-budget:N` instead of the answer, which every marker
  rejects as Wrong Answer. Exceptions print `error` (also rejected).
- `Marker.java` keeps a normal reference solution plus
  `isCorrect(hidden..., visible..., output)` comparing the returned answer —
  no transcript handling is needed (`markerRunner` only uses the transcript
  path for `kind: "guess-word"`).
- Method names follow each language's conventions (e.g. C# `Guess` /
  `IsBadVersion` / `Get` / `Knows`, Python `guess` / `is_bad_version` /
  `get` / `knows`, Rust `&mut` judge receivers, TypeScript
  `import { GuessGame } from './GuessGame'`). Copy the exact API comment from
  the problem's `starterCode` in `metadata.json`.
- Add large tests (e.g. `n = 2^31 - 1`, a 10⁴-element array, a 100-person
  party) to `official-tests.json` so linear scans / brute-force `knows`
  matrices exceed the budget while `O(log n)` / `O(n)` solutions pass.

References: `guess-number-higher-or-lower`, `first-bad-version`,
`search-in-a-sorted-array-of-unknown-size`, `find-in-mountain-array`,
`find-the-celebrity`.

---

## 8. Registering in a Course

Add the problem slug to `~/cojudge/courses/blind75/courseinfo.json` under the appropriate category:

```json
{
  "problems-of-category": {
    "heap": ["find-median-from-data-stream", "top-k-frequent-elements"]
  }
}
```

You can also add problems to categories that don't exist yet:

```json
{
  "category-order": ["array", "binary", "dp", "graph", "interval", "linked-list", "matrix", "string", "tree", "heap", "new-category"],
  "problems-of-category": {
    "new-category": ["your-new-problem"]
  }
}
```

Category keys are shown title-cased ("sliding-window" → "Sliding Window").
To show a different name, add an optional `category-labels` map; keys
without a label keep the default:

```json
{
  "category-labels": {
    "array": "Arrays & Hashing",
    "dp-1d": "1-D Dynamic Programming"
  }
}
```

---

## 9. Verification

### 9.1 Initialize starter code

```bash
cojudge init <slug> --lang java --output /tmp/solution.java
```

Verify the generated starter code looks correct for each language.

### 9.2 Run sample tests with a correct solution

Create a correct implementation and test it:

```bash
cojudge run <slug> /tmp/solution.java      # Java
cojudge run <slug> /tmp/solution.py        # Python
cojudge run <slug> /tmp/solution.cpp       # C++
cojudge run <slug> /tmp/solution.cs        # C#
cojudge run <slug> /tmp/solution.rs        # Rust
```

All sample tests should pass.

### 9.3 Test with wrong solutions to verify `isCorrect`

Create an intentionally wrong solution to ensure the judge correctly rejects it.

### 9.4 Run submission tests (optional)

```bash
cojudge submit <slug> /tmp/solution.java
```

### 9.5 Test the web UI

1. Start the server: `cojudge`
2. Open the browser and navigate to the problem
3. Load a solution file and click "Run" and "Submit"

### Verification Checklist

- [ ] `cojudge init` produces correct starter code for all 7 languages
- [ ] `cojudge run` passes for a correct solution in all 7 languages
- [ ] `cojudge run` fails for an incorrect solution
- [ ] `cojudge submit` passes (official tests)
- [ ] Problem appears in the web UI under the correct category
- [ ] Examples display correctly in the problem statement

---

## Reference: Existing Problems

| Problem | Type | Key Features |
|---|---|---|
| `two-sum` | Standard | Basic `int_array` params/output |
| `invert-binary-tree` | Standard | `tree_node` param/output |
| `reverse-linked-list` | Standard | `list_node` param/output |
| `valid-parentheses` | Standard | `string` param, `boolean` output |
| `merge-intervals` | Standard | `int_array_2d` param/output |
| `group-anagrams` | Standard | `string_array` param, `string_list_2d` output |
| `guess-the-word` | Interactive (`interactive` + `Master` judge, transcript verdict) | `findSecretWord(wordlist, master)`, max 10 `guess` calls |
| `guess-number-higher-or-lower` | Interactive return-value judge (`guess-number` + `GuessGame`) | `guessNumber(n, game)`, max 100 `guess` calls |
| `first-bad-version` | Interactive return-value judge (`first-bad` + `VersionControl`) | `firstBadVersion(n, vc)`, max 100 `isBadVersion` calls |
| `search-in-a-sorted-array-of-unknown-size` | Interactive return-value judge (`array-reader` + `ArrayReader`) | `search(reader, target)`, max 10000 `get` calls |
| `find-in-mountain-array` | Interactive return-value judge (`mountain-array` + `MountainArray`) | `findInMountainArray(target, mountainArr)`, max 100 `get` calls |
| `find-the-celebrity` | Interactive return-value judge (`celebrity` + `Relation`) | `findCelebrity(n, relation)`, max `10 + 5*n` `knows` calls |
| `find-median-from-data-stream` | Class-based | `classProblem` with `string_array`/`int_array_2d` params |
| `random-flip-matrix` | Class-based (ctor args + `void`/`int[]` methods, property-checked) | `FlipMatrix(m, n)` + `flip()`/`reset()`; wrapper emits `"[r,c]"`, marker checks bounds + no repeats per reset epoch |
| `shuffle-an-array` | Class-based (array ctor arg, `int[]` methods) | `Shuffler(nums)` + `shuffle()`/`reset()`; marker checks permutation multiset, exact order for `reset` |
| `generate-random-point-in-a-circle` | Class-based (scalar ctor args, `double[]` method) | `RandPoint(r, xc, yc)` + `randPoint()`; marker checks in-disk (C# method is `NextPoint`: C# forbids a method sharing its class's name) |
| `random-pick-with-weight` | Class-based (array ctor arg, distribution spot-check) | `WeightedPicker(w)` + `pickIndex()`; marker checks range + coverage of all positive weights on long traces |
| `two-sum-iii-data-structure-design` | Class-based (no-arg ctor, int-arg/bool methods) | `TwoSum()` + `add(n)`/`find(v)`; exact marker |
| `max-stack` | Class-based | `MaxStack()` + `push`/`pop`/`top`/`peekMax`/`popMax`; exact marker |
| `design-hashset` / `design-hashmap` | Class-based | `MyHashSet()` + `add`/`remove`/`contains`; `MyHashMap()` + `put`/`get`/`remove`; exact markers |
| `design-hit-counter` | Class-based | `HitCounter()` + `hit(t)`/`getHits(t)`; exact marker over the 300s window |
| `online-stock-span` | Class-based | `StockSpanner()` + `next(price)`; exact marker |
| `insert-delete-getrandom-o1` (+ duplicates) | Class-based (hybrid exact/property marker) | `RandomizedSet()` + `insert`/`remove`→bool (exact) + `getRandom` (membership in live set) |
| `encode-and-decode-tinyurl` | Class-based (stateful `Codec`, property-checked) | `solve(urls)` encodes each URL twice + decodes; wrapper emits `[shortA, shortB, decoded]` triples so the marker checks prefix, idempotency, distinctness, and round-trip |
| `serialize-and-deserialize-bst` | Class-based (`Codec` over `tree_node`) | `solve(root)` serializes then deserializes; marker checks tree equality |
| `encode-n-ary-tree-to-binary-tree` | Class-based (`Codec` string/binary-string, structurally checked) | `solve(data)` encodes twice + decodes; wrapper emits `[binA, binB, nary]` triples so the marker checks idempotency, canonical N-ary form, and the left-child right-sibling binary structure |
