import type { Param } from "./util";
import type { InteractiveConfig } from "./interactiveUtil";
import { interactiveBudget, isTranscriptKind } from "./interactiveUtil";

export const javaImage = 'alpine/java:22-jdk';

/**
 * javac invocation for judge compiles. javac is a short-lived JVM whose cost
 * is dominated by startup and JIT warm-up: restricting *the compiler's own*
 * JVM to the C1 tier with the serial GC cuts a typical compile from ~1.9s to
 * ~1.0s. These flags only affect how javac runs, not the bytecode it emits;
 * user programs still run on the default JVM configuration.
 */
export const JAVAC = 'javac -J-XX:TieredStopAtLevel=1 -J-XX:+UseSerialGC';

/**
 * Argument vectors for local (runtime plugin) runs, which spawn without a
 * shell. Sources and stdout are pinned to UTF-8: on Windows a piped stdout
 * otherwise uses the ANSI code page and mangles non-ASCII output.
 */
export const LOCAL_JAVAC_ARGS = ['-J-XX:TieredStopAtLevel=1', '-J-XX:+UseSerialGC', '-encoding', 'UTF-8'];
export const LOCAL_JAVA_ARGS = ['-Dline.separator=\n', '-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8', '-Dfile.encoding=UTF-8'];

// Master judge for interactive guess-word problems. The runner builds one
// per test case from (secret, wordlist); user code calls master.guess(word).
export const javaMasterClass = `
import java.util.*;
public class Master {
    private final String secret;
    private final Set<String> wordSet;
    private final int maxGuesses;
    private int guessCount = 0;
    private boolean solved = false;
    private final List<String> history = new ArrayList<>();
    private final List<Integer> scores = new ArrayList<>();
    public Master(String secret, String[] wordlist, int maxGuesses) {
        this.secret = secret;
        this.wordSet = new HashSet<>(Arrays.asList(wordlist));
        this.maxGuesses = maxGuesses;
    }
    public int guess(String word) {
        guessCount++;
        history.add(word);
        int m;
        if (!wordSet.contains(word)) {
            m = -1;
        } else {
            m = 0;
            int n = Math.min(word.length(), secret.length());
            for (int i = 0; i < n; i++) if (word.charAt(i) == secret.charAt(i)) m++;
            if (word.equals(secret)) solved = true;
        }
        scores.add(m);
        return m;
    }
    public int getGuessCount() { return guessCount; }
    public boolean isSolved() { return solved; }
    public int getMaxGuesses() { return maxGuesses; }
    public List<String> getHistory() { return history; }
    public List<Integer> getScores() { return scores; }
    public String getSecret() { return secret; }
}
`;

export const javaListNodeClass = `
    public class ListNode {
        int val;
        ListNode next;
        ListNode() {}
        ListNode(int val) { this.val = val; }
        ListNode(int val, ListNode next) { this.val = val; this.next = next; }
    }
`;

export const javaTreeNodeClass = `
    public class TreeNode {
        int val;
        TreeNode left;
        TreeNode right;
        TreeNode() {}
        TreeNode(int val) { this.val = val; }
        TreeNode(int val, TreeNode left, TreeNode right) { this.val = val; this.left = left; this.right = right; }
    }
`;

export const javaGraphNodeClass = `
    import java.util.*;
    public class GraphNode {
        int val;
        List<GraphNode> neighbors;
        GraphNode() { neighbors = new ArrayList<>(); }
        GraphNode(int val) { this.val = val; neighbors = new ArrayList<>(); }
        GraphNode(int val, List<GraphNode> neighbors) { this.val = val; this.neighbors = neighbors; }
    }
`;

export const javaHelperMethods = `
    private static ListNode[] to_list_node_array(String s) throws Exception {
        String[] sarr = to_string_array(s);
        ListNode[] res = new ListNode[sarr.length];
        for (int i = 0; i < sarr.length; i++) {
            res[i] = to_list_node(sarr[i]);
        }
        return res;
    }
    private static ListNode to_list_node(String s) throws Exception {
        int[] arr = to_int_array(s);
        ListNode dummy = new ListNode(0);
        ListNode cur = dummy;
        for (int i = 0; i < arr.length; i++) {
            cur.next = new ListNode(arr[i]);
            cur = cur.next;
        }
        return dummy.next;
    }
    private static ListNode add_cycle(ListNode head, int pos) throws Exception {
        if (pos < 0 || head == null) return head;
        ListNode cur = head;
        ListNode cycleNode = null;
        int i = 0;
        while (cur != null) {
            if (i == pos) cycleNode = cur;
            if (cur.next == null) break;
            cur = cur.next;
            i++;
        }
        if (cycleNode != null) {
            cur.next = cycleNode;
        }
        return head;
    }
    private static String displayOutput(ListNode head) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        boolean first = true;
        for (ListNode p = head; p != null; p = p.next) {
            if (!first) sb.append(", ");
            first = false;
            sb.append(p.val);
        }
        sb.append("]");
        return sb.toString();
    }
    private static String displayOutput(ListNode[] arr) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        for (int i = 0; i < arr.length; i++) {
            if (i > 0) sb.append(",");
            sb.append(displayOutput(arr[i]));
        }
        sb.append("]");
        return sb.toString();
    }
    private static String displayOutput(TreeNode root) {
        if (root == null) return "[]";
        List<String> out = new ArrayList<>();
        Queue<TreeNode> q = new LinkedList<>();
        q.add(root);
        while (!q.isEmpty()) {
            var node = q.poll();
            if (node == null) {
                out.add("null");
            } else {
                out.add(""+node.val);
                q.add(node.left);
                q.add(node.right);
            }
        }
        int i = out.size() - 1;
        while (i >= 0 && out.get(i).equals("null")) i--;
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        for (int j = 0; j <= i; j++) {
            if (j > 0) sb.append(",");
            sb.append(out.get(j));
        }
        sb.append("]");
        return sb.toString();
    }
    private static String displayOutput(String s) { return s; }
    private static String displayOutput(int val) { return val+""; }
    private static String displayOutput(int[] val) { return Arrays.toString(val); }
    private static String displayOutput(int[][] val) { return Arrays.deepToString(val).replace(" ", ""); }
    private static String displayOutput(boolean val) { return val+""; }
    private static String displayOutputStringList(List<String> lst) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        int sz = lst.size(), idx = 0;
        for (String s : lst) {
            sb.append(s);
            boolean isLast = idx == sz - 1;
            if (!isLast) {
                sb.append(",");
            }
            idx++;
        }
        sb.append("]");
        return sb.toString();
    }
    private static String displayOutputStringList2d(List<List<String>> lst) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        int sz = lst.size(), idx = 0;
        for (var l : lst) {
            sb.append(displayOutputStringList(l));
            boolean isLast = idx == sz - 1;
            if (!isLast) {
                sb.append(",");
            }
            idx++;
        }
        sb.append("]");
        return sb.toString();
    }
    private static String displayOutputIntList(List<Integer> lst) {
        return displayOutput(lst.stream()
                .mapToInt(Integer::intValue)
                .toArray());
    }
    private static String displayOutputIntList2d(List<List<Integer>> lst) {
        return displayOutput(lst.stream()
                .map(list -> list.stream().mapToInt(Integer::intValue).toArray())
                .toArray(int[][]::new));
    }
    private static String joinString(String[] s) { return String.join("", s); }
    private static int to_int(String s) { return Integer.parseInt(s); }
    private static String to_string(String s) { return s; }
    private static boolean to_boolean(String s) { return s.equals("true"); }
    // Parse a JSON-like array string to a List<String>, tolerant to single/double quotes and spaces
    private static List<String> to_string_list(String s) {
        List<String> res = new ArrayList<>();
        if (s == null) return res;
        String t = s.trim();
        if (t.length() == 0 || t.equals("[]")) return res;
        if (t.startsWith("[")) t = t.substring(1);
        if (t.endsWith("]")) t = t.substring(0, t.length()-1);
        StringBuilder cur = new StringBuilder();
        int depth = 0;
        boolean inDQ = false, inSQ = false;
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            if (c == '"' && !inSQ) { inDQ = !inDQ; continue; }
            if (c == '\\'' && !inDQ) { inSQ = !inSQ; continue; }
            if (c == '[') depth++;
            else if (c == ']') depth--;
            if (c == ',' && !inDQ && !inSQ && depth == 0) {
                String token = cur.toString().trim();
                res.add(token);
                cur.setLength(0);
            } else {
                cur.append(c);
            }
        }
        String last = cur.toString().trim();
        res.add(last);
        // unescape wrapping quotes if any remained
        for (int i = 0; i < res.size(); i++) {
            String x = res.get(i);
            if ((x.startsWith("\\"") && x.endsWith("\\"")) || (x.startsWith("'") && x.endsWith("'"))) {
                res.set(i, x.substring(1, x.length()-1));
            } else {
                res.set(i, x);
            }
        }
        return res;
    }
    private static String[] to_string_array(String s) {
        return to_string_list(s).toArray(new String[0]);
    }
    private static int[] to_int_array(String s) throws Exception {
        if (s == null || s.length() == 0 || s.equals("[]")) return new int[] {};
        s = s.substring(1, s.length() - 1);
        String[] sarr = s.split(", *");
        int[] res = new int[sarr.length];
        for (int i = 0; i < res.length; i++) {
            String token = sarr[i].trim();
            if (token.length() == 0) continue;
            res[i] = Integer.parseInt(token);
        }
        return res;
    }
    private static List<Integer> to_int_list(String s) throws Exception {
        if (s == null || s.length() == 0 || s.equals("[]")) return new ArrayList<Integer>();
        s = s.substring(1, s.length() - 1);
        String[] sarr = s.split(", *");
        List<Integer> res = new ArrayList<>();
        for (int i = 0; i < sarr.length; i++) {
            String token = sarr[i].trim();
            res.add(Integer.parseInt(token));
        }
        return res;
    }
    private static List<List<Integer>> to_int_list_2d(String s) throws Exception {
        List<List<String>> stringList = to_string_list_2d(s);
        List<List<Integer>> res = new ArrayList<>();
        for (var lst : stringList) {
            List<Integer> cur = new ArrayList<>();
            for (var x : lst) {
                cur.add(Integer.parseInt(x));
            }
            res.add(cur);
        }
        return res;
    }
    private static List<List<String>> to_string_list_2d(String s) throws Exception {
        List<List<String>> res = new ArrayList<>();
        if (s == null || s.length() == 0 || s.equals("[]")) return res;
        // Expect format like [["a","b"],["c"]] possibly with spaces and single/double quotes
        s = s.trim();
        if (s.startsWith("[")) s = s.substring(1);
        if (s.endsWith("]")) s = s.substring(0, s.length()-1);
        int depth = 0; int start = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '[') depth++;
            if (c == ']') depth--;
            if (depth == 0 && c == ',') {
                String part = s.substring(start, i).trim();
                if (part.length() > 0) res.add(to_string_list(part));
                start = i + 1;
            }
        }
        String last = s.substring(start).trim();
        if (last.length() > 0) res.add(to_string_list(last));
        return res;
    }
    private static int[][] to_int_array_2d(String s) throws Exception {
        if (s == null || s.length() == 0 || s.equals("[]")) return new int[][] {};
        // Expect format like [[a,b,c],[d,e,f]] possibly with spaces
        s = s.trim();
        if (s.startsWith("[")) s = s.substring(1);
        if (s.endsWith("]")) s = s.substring(0, s.length()-1);
        List<int[]> rows = new ArrayList<>();
        int depth = 0; int start = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '[') depth++;
            if (c == ']') depth--;
            if (depth == 0 && c == ',') {
                String part = s.substring(start, i).trim();
                if (part.length() > 0) rows.add(to_int_array(part));
                start = i + 1;
            }
        }
        String last = s.substring(start).trim();
        if (last.length() > 0) rows.add(to_int_array(last));
        int[][] res = new int[rows.size()][];
        for (int i = 0; i < rows.size(); i++) res[i] = rows.get(i);
        return res;
    }

    private static char[] to_char_array(String s) throws Exception {
        List<String> tokens = to_string_list(s);
        char[] res = new char[tokens.size()];
        for (int i = 0; i < tokens.size(); i++) {
            String t = tokens.get(i);
            res[i] = t.length() > 0 ? t.charAt(0) : '\0';
        }
        return res;
    }

    private static char[][] to_char_array_2d(String s) throws Exception {
        if (s == null || s.length() == 0 || s.equals("[]")) return new char[][] {};
        s = s.trim();
        if (s.startsWith("[")) s = s.substring(1);
        if (s.endsWith("]")) s = s.substring(0, s.length()-1);
        List<char[]> rows = new ArrayList<>();
        int depth = 0; int start = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '[') depth++;
            if (c == ']') depth--;
            if (depth == 0 && c == ',') {
                String part = s.substring(start, i).trim();
                if (part.length() > 0) rows.add(to_char_array(part));
                start = i + 1;
            }
        }
        String last = s.substring(start).trim();
        if (last.length() > 0) rows.add(to_char_array(last));
        char[][] res = new char[rows.size()][];
        for (int i = 0; i < rows.size(); i++) res[i] = rows.get(i);
        return res;
    }
    private static GraphNode to_graph_node(String s) throws Exception {
        if (s == null || s.equals("null") || s.trim().equals("[]")) return null;
        int[][] adj = to_int_array_2d(s);
        if (adj.length == 0) return null;
        Map<Integer, GraphNode> map = new HashMap<>();
        for (int i = 0; i < adj.length; i++) {
            map.put(i + 1, new GraphNode(i + 1));
        }
        for (int i = 0; i < adj.length; i++) {
            GraphNode node = map.get(i + 1);
            for (int neighbor : adj[i]) {
                node.neighbors.add(map.get(neighbor));
            }
        }
        return map.get(1);
    }
    private static String displayOutput(GraphNode node) {
        if (node == null) return "[]";
        Map<Integer, List<Integer>> adj = new LinkedHashMap<>();
        Set<GraphNode> visited = new HashSet<>();
        Queue<GraphNode> q = new LinkedList<>();
        q.add(node);
        visited.add(node);
        while (!q.isEmpty()) {
            GraphNode cur = q.poll();
            List<Integer> neighbors = new ArrayList<>();
            for (GraphNode n : cur.neighbors) {
                neighbors.add(n.val);
                if (!visited.contains(n)) {
                    visited.add(n);
                    q.add(n);
                }
            }
            adj.put(cur.val, neighbors);
        }
        TreeSet<Integer> keys = new TreeSet<>(adj.keySet());
        StringBuilder sb = new StringBuilder("[");
        boolean first = true;
        for (int key : keys) {
            if (!first) sb.append(",");
            first = false;
            sb.append("[");
            List<Integer> neighbors = adj.get(key);
            for (int j = 0; j < neighbors.size(); j++) {
                if (j > 0) sb.append(",");
                sb.append(neighbors.get(j));
            }
            sb.append("]");
        }
        sb.append("]");
        return sb.toString();
    }
    private static TreeNode to_tree_node(String s) throws Exception {
        if (s == null) return null;
        String t = s.trim();
        if (t.length() == 0 || t.equals("[]")) return null;
        if (t.startsWith("[")) t = t.substring(1);
        if (t.endsWith("]")) t = t.substring(0, t.length()-1);
        // split by comma, trim, keep tokens like numbers or null
        List<String> tokens = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            if (c == ',') {
                String part = cur.toString().trim();
                if (part.length() > 0) tokens.add(part);
                cur.setLength(0);
            } else {
                cur.append(c);
            }
        }
        String last = cur.toString().trim();
        if (last.length() > 0) tokens.add(last);
        if (tokens.isEmpty()) return null;
        int idx = 0;
        String first = tokens.get(idx++);
        if (first.equals("null") || first.equals("None")) return null;
        TreeNode root = new TreeNode(Integer.parseInt(first));
        Deque<TreeNode> q = new ArrayDeque<>();
        q.add(root);
        while (!q.isEmpty() && idx < tokens.size()) {
            TreeNode node = q.poll();
            String lv = tokens.get(idx++);
            if (!lv.equals("null") && !lv.equals("None")) {
                node.left = new TreeNode(Integer.parseInt(lv));
                q.add(node.left);
            }
            if (idx >= tokens.size()) break;
            String rv = tokens.get(idx++);
            if (!rv.equals("null") && !rv.equals("None")) {
                node.right = new TreeNode(Integer.parseInt(rv));
                q.add(node.right);
            }
        }
        return root;
    }
`;

// Splits a long string into multiple, concatenated Java string literals
// to avoid the 65535-byte limit for a single literal.
export function formatAndSplitJavaString(str: string, chunkSize = 3000, funcName = 'joinString'): string {
    if (str === null || str === undefined) {
        return 'null';
    }
    if (typeof str !== 'string') {
        str = JSON.stringify(str);
    }
    const escapeChunk = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t');
    const escapedStr = escapeChunk(str);
    if (escapedStr.length <= chunkSize) {
        return `"${escapedStr}"`;
    }
    const chunks: string[] = [];
    let chunk = '';
    let escapedLength = 0;
    for (const char of str) {
        const escapedChar = escapeChunk(char);
        if (chunk && escapedLength + escapedChar.length > chunkSize) {
            chunks.push(`"${escapeChunk(chunk)}"`);
            chunk = '';
            escapedLength = 0;
        }
        chunk += char;
        escapedLength += escapedChar.length;
    }
    if (chunk) chunks.push(`"${escapeChunk(chunk)}"`);
    const res = chunks.join(' ,\n');
    if (!funcName || funcName.length === 0) return res;
    return `${funcName}(new String[]{${res}})`;
}

export function javaGetFullParam(params: Param[], tc: any): string {
    let fullParam = '';
    let index = 0;
    for (const param of params) {
        const val = tc[param.name];
        if (param.type === 'string') {
            fullParam += formatAndSplitJavaString(val);
        } else if ((param.type as any) === 'list_node') {
            // Parse string like "[1,2,3]" into a linked list using user's ListNode
            fullParam += `add_cycle(to_list_node(${formatAndSplitJavaString(val)}), ${tc.pos !== undefined ? tc.pos : -1})`;
        } else if ((param.type as any) === 'tree_node') {
            fullParam += `to_tree_node(${formatAndSplitJavaString(val)})`;
        } else if ((param.type as any) === 'graph_node') {
            fullParam += `to_graph_node(${formatAndSplitJavaString(val)})`;
        } else if (param.type === 'string_array') {
            // Accept either a raw string like "[\"a\",\"b\"]" or an actual array ["a","b"]
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            fullParam += `to_string_array(${formatAndSplitJavaString(strVal)})`;
        } else if (param.type === 'int_array') {
            fullParam += `to_int_array(${formatAndSplitJavaString(val)})`;
        } else if (param.type === 'int') {
            fullParam += `${val}`;
        } else if (param.type === 'int_array_2d') {
            fullParam += `to_int_array_2d(${formatAndSplitJavaString(val)})`;
        } else if (param.type === 'char_array_2d') {
            fullParam += `to_char_array_2d(${formatAndSplitJavaString(val)})`;
        } else if (param.type === 'list_node_array') {
            fullParam += `to_list_node_array(${formatAndSplitJavaString(val)})`;
        } else if (param.type === 'string_list_2d') {
            fullParam += `to_string_list_2d(${formatAndSplitJavaString(val)})`;
        }
        index++;
        const isLast = index == params.length;
        if (!isLast) {
            fullParam += ',';
        }
    }
    return fullParam;
}

export function getDisplayFuncName(outputType: string): string {
    return outputType === 'string_list' ? 'displayOutputStringList' :
            outputType === 'string_list_2d' ? 'displayOutputStringList2d' :
            outputType === 'int_list' ? 'displayOutputIntList' : 
            outputType === 'int_list_2d' ? 'displayOutputIntList2d' : 
            'displayOutput';
}

const javaStringOpMap: Record<string, { void: boolean, code: string }> = {
    addWord: { void: true, code: 'obj.addWord(values[i]);' },
    insert: { void: true, code: 'obj.insert(values[i]);' },
    search: { void: false, code: 'String.valueOf(obj.search(values[i]))' },
    startsWith: { void: false, code: 'String.valueOf(obj.startsWith(values[i]))' },
    addNum: { void: true, code: 'obj.addNum(values[i][0]);' },
    findMedian: { void: false, code: 'String.valueOf(obj.findMedian())' },
};

function generateJavaClassSolutionBranches(operations: string[]): string {
    return operations.map((op, i) => {
        const entry = javaStringOpMap[op];
        if (!entry) return '';
        const cond = i === 0 ? 'if' : 'else if';
        if (entry.void) {
            return `            } ${cond} (op.equals("${op}")) {\n                ${entry.code}\n                result.add("null");`;
        } else {
            return `            } ${cond} (op.equals("${op}")) {\n                result.add(${entry.code});`;
        }
    }).join('\n');
}

export function generateJavaClassSolution(className: string, params?: Param[], outputType?: string, operations?: string[]): string {
    if (params && params.length > 0 && params[0]?.type === 'tree_node') {
        return `
import java.util.*;
class Solution {
    public TreeNode solve(TreeNode root) {
        ${className} ser = new ${className}();
        ${className} deser = new ${className}();
        return deser.deserialize(ser.serialize(root));
    }
}`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string' && params[0]?.name === 'data') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String data) {
        ${className} codec = new ${className}();
        String binA = codec.encode(data);
        String binB = codec.encode(data);
        String nary = codec.decode(binA);
        return Arrays.asList(binA, binB, nary);
    }
}`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string_array' && params[0]?.name === 'urls') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] urls) {
        ${className} codec = new ${className}();
        List<String> result = new ArrayList<>();
        for (String url : urls) {
            String shortA = codec.encode(url);
            String shortB = codec.encode(url);
            String decoded = codec.decode(shortA);
            result.add(shortA);
            result.add(shortB);
            result.add(decoded);
        }
        return result;
    }
}`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string_array') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] strs) {
        ${className} codec = new ${className}();
        String encoded = codec.encode(strs);
        return codec.decode(encoded);
    }
}`;
    }
    if (params && params.length > 1 && params[1]?.type === 'string_array') {
        const ops = operations || ['addWord', 'insert', 'search', 'startsWith'];
        const branches = generateJavaClassSolutionBranches(ops);
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, String[] values) {
        List<String> result = new ArrayList<>();
        ${className} obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("${className}")) {
                obj = new ${className}();
                result.add("null");
${branches}
            }
        }
        return result;
    }
}`;
    }
    // Stateful flip/reset design (e.g. Random Flip Matrix as FlipMatrix):
    // constructor takes (m, n) from values[i]; flip() returns int[2].
    if (operations && operations.includes('flip')) {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        ${className} obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("${className}")) {
                obj = new ${className}(values[i][0], values[i][1]);
                result.add("null");
            } else if (op.equals("flip")) {
                int[] c = obj.flip();
                result.add("[" + c[0] + "," + c[1] + "]");
            } else if (op.equals("reset")) {
                obj.reset();
                result.add("null");
            }
        }
        return result;
    }
}`;
    }
    // Class-design problems: constructor args and value-returning methods.
    if (className === 'Shuffler') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        Shuffler obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("Shuffler")) {
                obj = new Shuffler(values[i]);
                result.add("null");
            } else if (op.equals("shuffle")) {
                result.add(arrayToString(obj.shuffle()));
            } else if (op.equals("reset")) {
                result.add(arrayToString(obj.reset()));
            }
        }
        return result;
    }
    private static String arrayToString(int[] a) {
        StringBuilder sb = new StringBuilder();
        sb.append("[");
        for (int j = 0; j < a.length; j++) {
            if (j > 0) sb.append(",");
            sb.append(a[j]);
        }
        sb.append("]");
        return sb.toString();
    }
}`;
    }
    if (className === 'RandPoint') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        RandPoint obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("RandPoint")) {
                obj = new RandPoint(values[i][0], values[i][1], values[i][2]);
                result.add("null");
            } else if (op.equals("randPoint")) {
                double[] p = obj.randPoint();
                result.add("[" + p[0] + "," + p[1] + "]");
            }
        }
        return result;
    }
}`;
    }
    if (className === 'WeightedPicker') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        WeightedPicker obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("WeightedPicker")) {
                obj = new WeightedPicker(values[i]);
                result.add("null");
            } else if (op.equals("pickIndex")) {
                result.add(String.valueOf(obj.pickIndex()));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'RandomPickIndex') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        RandomPickIndex obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("RandomPickIndex")) {
                obj = new RandomPickIndex(values[i]);
                result.add("null");
            } else if (op.equals("pick")) {
                result.add(String.valueOf(obj.pick(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'TwoSum') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        TwoSum obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("TwoSum")) {
                obj = new TwoSum();
                result.add("null");
            } else if (op.equals("add")) {
                obj.add(values[i][0]);
                result.add("null");
            } else if (op.equals("find")) {
                result.add(String.valueOf(obj.find(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'MaxStack') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        MaxStack obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("MaxStack")) {
                obj = new MaxStack();
                result.add("null");
            } else if (op.equals("push")) {
                obj.push(values[i][0]);
                result.add("null");
            } else if (op.equals("pop")) {
                result.add(String.valueOf(obj.pop()));
            } else if (op.equals("top")) {
                result.add(String.valueOf(obj.top()));
            } else if (op.equals("peekMax")) {
                result.add(String.valueOf(obj.peekMax()));
            } else if (op.equals("popMax")) {
                result.add(String.valueOf(obj.popMax()));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'MyHashSet') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        MyHashSet obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("MyHashSet")) {
                obj = new MyHashSet();
                result.add("null");
            } else if (op.equals("add")) {
                obj.add(values[i][0]);
                result.add("null");
            } else if (op.equals("remove")) {
                obj.remove(values[i][0]);
                result.add("null");
            } else if (op.equals("contains")) {
                result.add(String.valueOf(obj.contains(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'HitCounter') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        HitCounter obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("HitCounter")) {
                obj = new HitCounter();
                result.add("null");
            } else if (op.equals("hit")) {
                obj.hit(values[i][0]);
                result.add("null");
            } else if (op.equals("getHits")) {
                result.add(String.valueOf(obj.getHits(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'StockSpanner') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        StockSpanner obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("StockSpanner")) {
                obj = new StockSpanner();
                result.add("null");
            } else if (op.equals("next")) {
                result.add(String.valueOf(obj.next(values[i][0])));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'RandomizedSet' || className === 'RandomizedCollection') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        ${className} obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("${className}")) {
                obj = new ${className}();
                result.add("null");
            } else if (op.equals("insert")) {
                result.add(String.valueOf(obj.insert(values[i][0])));
            } else if (op.equals("remove")) {
                result.add(String.valueOf(obj.remove(values[i][0])));
            } else if (op.equals("getRandom")) {
                result.add(String.valueOf(obj.getRandom()));
            }
        }
        return result;
    }
}`;
    }
    if (className === 'MyHashMap') {
        return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        MyHashMap obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("MyHashMap")) {
                obj = new MyHashMap();
                result.add("null");
            } else if (op.equals("put")) {
                obj.put(values[i][0], values[i][1]);
                result.add("null");
            } else if (op.equals("get")) {
                result.add(String.valueOf(obj.get(values[i][0])));
            } else if (op.equals("remove")) {
                obj.remove(values[i][0]);
                result.add("null");
            }
        }
        return result;
    }
}`;
    }
    const intOps = operations || ['addNum', 'findMedian'];
    const branches = intOps.map((op, i) => {
        const cond = i === 0 ? 'if' : 'else if';
        if (op === 'addNum') {
            return `            } ${cond} (op.equals("addNum")) {\n                obj.addNum(values[i][0]);\n                result.add("null");`;
        } else if (op === 'findMedian') {
            return `            } ${cond} (op.equals("findMedian")) {\n                double med = obj.findMedian();\n                if (med == (long) med) {\n                    result.add(String.valueOf((long) med) + ".0");\n                } else {\n                    result.add(String.valueOf(med));\n                }`;
        }
        return '';
    }).join('\n');
    return `
import java.util.*;
class Solution {
    public List<String> solve(String[] operations, int[][] values) {
        List<String> result = new ArrayList<>();
        ${className} obj = null;
        for (int i = 0; i < operations.length; i++) {
            String op = operations[i];
            if (op.equals("${className}")) {
                obj = new ${className}();
                result.add("null");
${branches}
            }
        }
        return result;
    }
}`;
}

export function generateJavaRunner(functionName: string, params: Param[], testCases: any[], outputType: string, checkGraphClone?: boolean): string {
    const hasGraphNode = checkGraphClone && params.some(p => p.type === 'graph_node');
    const testCalls = testCases
        .map((tc, idx) => {
            let fullParam = javaGetFullParam(params, tc);
            if (hasGraphNode) {
                const decls: string[] = [];
                const args: string[] = [];
                params.forEach((p, i) => {
                    if (p.type === 'graph_node') {
                        const val = tc[p.name];
                        const varName = `__in${idx}_${i}`;
                        decls.push(`GraphNode ${varName} = to_graph_node(${formatAndSplitJavaString(val ?? '[]')});`);
                        args.push(varName);
                    } else {
                        args.push(javaGetFullParam([p], tc));
                    }
                });
                return [
                    ...decls,
                    `long __t${idx} = System.nanoTime();`,
                    `var __res${idx} = sol.${functionName}(${args.join(', ')});`,
                    `long __time${idx} = System.nanoTime() - __t${idx};`,
                    `System.out.println(":::TIME:::" + __time${idx});`,
                    `if (${args[0]} != null && __res${idx} == ${args[0]}) {`,
                    `    System.out.println(":::ERROR:::invalid clone - same object");`,
                    `} else {`,
                    `    System.out.println(":::RESULT:::" + ${getDisplayFuncName(outputType)}(__res${idx}));`,
                    `}`,
                    `System.out.println("---");`
                ].join('\n        ');
            }
            return `long __t${idx} = System.nanoTime();\nvar __res${idx} = sol.${functionName}(${fullParam});\nlong __time${idx} = System.nanoTime() - __t${idx};\nSystem.out.println(":::TIME:::" + __time${idx});\nSystem.out.println(":::RESULT:::" + ${getDisplayFuncName(outputType)}(__res${idx}));\nSystem.out.println("---");`;
        })
        .join('\n        ');

    return `
import java.util.*;
public class Main {
    ${javaHelperMethods}
    public static void main(String[] args) throws Exception {
        Solution sol = new Solution();
        ${testCalls}
    }
}`;
}

export function generateJavaRunnerWithMarker(functionName: string, params: Param[], testCases: any[], outputType: string, checkGraphClone?: boolean): string {
    const displayFunc = getDisplayFuncName(outputType);
    const hasGraphNode = checkGraphClone && params.some(p => p.type === 'graph_node');
    const testCalls = testCases
        .map((tc, idx) => {
            let fullParam = javaGetFullParam(params, tc);
            if (hasGraphNode) {
                const decls: string[] = [];
                const args: string[] = [];
                params.forEach((p, i) => {
                    if (p.type === 'graph_node') {
                        const val = tc[p.name];
                        const varName = `__in${idx}_${i}`;
                        decls.push(`GraphNode ${varName} = to_graph_node(${formatAndSplitJavaString(val ?? '[]')});`);
                        args.push(varName);
                    } else {
                        args.push(javaGetFullParam([p], tc));
                    }
                });
                return [
                    ...decls,
                    `long __t${idx} = System.nanoTime();`,
                    `var __res${idx} = sol.${functionName}(${args.join(', ')});`,
                    `long __time${idx} = System.nanoTime() - __t${idx};`,
                    `System.out.println(":::TIME:::" + __time${idx});`,
                    `System.out.println(":::RESULT:::" + ${displayFunc}(__res${idx}));`,
                    `System.out.println(":::VERDICT:::" + marker.isCorrect(${args.join(', ')}, __res${idx}));`,
                    `System.out.println(":::ANSWER:::" + ${displayFunc}(marker.${functionName}(${args.join(', ')})));`,
                    `System.out.println("---");`
                ].join('\n        ');
            }
            return [
                `long __t${idx} = System.nanoTime();`,
                `var __res${idx} = sol.${functionName}(${fullParam});`,
                `long __time${idx} = System.nanoTime() - __t${idx};`,
                `System.out.println(":::TIME:::" + __time${idx});`,
                `System.out.println(":::RESULT:::" + ${displayFunc}(__res${idx}));`,
                `System.out.println(":::VERDICT:::" + marker.isCorrect(${fullParam}, __res${idx}));`,
                `System.out.println(":::ANSWER:::" + ${displayFunc}(marker.${functionName}(${fullParam})));`,
                `System.out.println("---");`
            ].join('\n');
        })
        .join('\n        ');

    return `
import java.util.*;
public class Main {
    ${javaHelperMethods}
    public static void main(String[] args) throws Exception {
        Solution sol = new Solution();
        Marker marker = new Marker();
        ${testCalls}
    }
}`;

}

function javaInteractiveWordlistLiteral(tc: any, interactive: InteractiveConfig): string {
    const raw = tc['wordlist'];
    let strVal: string;
    if (Array.isArray(raw)) {
        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
    } else {
        strVal = String(raw ?? '[]');
    }
    return `to_string_array(${formatAndSplitJavaString(strVal)})`;
}

function javaInteractiveSecretLiteral(tc: any, interactive: InteractiveConfig): string {
    return formatAndSplitJavaString(String(tc[interactive.secretField] ?? ''));
}

export function generateJavaInteractiveRunner(
    functionName: string, testCases: any[], interactive: InteractiveConfig
): string {
    if (!isTranscriptKind(interactive.kind)) {
        return generateJavaJudgeRunner(functionName, testCases, interactive);
    }
    const maxG = interactive.maxGuesses;
    const testCalls = testCases
        .map((tc, idx) => {
            const wl = javaInteractiveWordlistLiteral(tc, interactive);
            const sec = javaInteractiveSecretLiteral(tc, interactive);
            return [
                `String[] __wl${idx} = ${wl};`,
                `String __sec${idx} = ${sec};`,
                `Master __m${idx} = new Master(__sec${idx}, __wl${idx}, ${maxG});`,
                `long __t${idx} = System.nanoTime();`,
                `try { sol.${functionName}(__wl${idx}, __m${idx}); } catch (Exception __e) { System.out.println("ERROR: " + __e); }`,
                `long __time${idx} = System.nanoTime() - __t${idx};`,
                `System.out.println(":::TIME:::" + __time${idx});`,
                `for (int __k${idx} = 0; __k${idx} < __m${idx}.getHistory().size(); __k${idx}++) {`,
                `    System.out.println("guess #" + (__k${idx}+1) + ": " + __m${idx}.getHistory().get(__k${idx}) + " -> " + __m${idx}.getScores().get(__k${idx}));`,
                `}`,
                `String __tr${idx} = (__m${idx}.isSolved() && __m${idx}.getGuessCount() <= ${maxG}) ? ("solved:" + __m${idx}.getGuessCount()) : ("failed:" + __m${idx}.getGuessCount());`,
                `System.out.println(":::RESULT:::" + __tr${idx});`,
                `System.out.println("---");`
            ].join('\n        ');
        })
        .join('\n        ');

    return `
import java.util.*;
public class Main {
    ${javaHelperMethods}
    public static void main(String[] args) throws Exception {
        Solution sol = new Solution();
        ${testCalls}
    }
}`;
}

export function generateJavaInteractiveRunnerWithMarker(
    functionName: string, params: Param[], testCases: any[], interactive: InteractiveConfig
): string {
    if (!isTranscriptKind(interactive.kind)) {
        return generateJavaJudgeRunnerWithMarker(functionName, params, testCases, interactive);
    }
    const maxG = interactive.maxGuesses;
    const testCalls = testCases
        .map((tc, idx) => {
            const wl = javaInteractiveWordlistLiteral(tc, interactive);
            const sec = javaInteractiveSecretLiteral(tc, interactive);
            const markerArgs = javaGetFullParam(params, tc);
            return [
                `String[] __wl${idx} = ${wl};`,
                `String __sec${idx} = ${sec};`,
                `Master __m${idx} = new Master(__sec${idx}, __wl${idx}, ${maxG});`,
                `long __t${idx} = System.nanoTime();`,
                `try { sol.${functionName}(__wl${idx}, __m${idx}); } catch (Exception __e) { System.out.println("ERROR: " + __e); }`,
                `long __time${idx} = System.nanoTime() - __t${idx};`,
                `System.out.println(":::TIME:::" + __time${idx});`,
                `for (int __k${idx} = 0; __k${idx} < __m${idx}.getHistory().size(); __k${idx}++) {`,
                `    System.out.println("guess #" + (__k${idx}+1) + ": " + __m${idx}.getHistory().get(__k${idx}) + " -> " + __m${idx}.getScores().get(__k${idx}));`,
                `}`,
                `String __tr${idx} = (__m${idx}.isSolved() && __m${idx}.getGuessCount() <= ${maxG}) ? ("solved:" + __m${idx}.getGuessCount()) : ("failed:" + __m${idx}.getGuessCount());`,
                `System.out.println(":::RESULT:::" + __tr${idx});`,
                `System.out.println(":::VERDICT:::" + marker.isCorrect(${markerArgs}, __tr${idx}));`,
                `System.out.println(":::ANSWER:::" + displayOutput(__sec${idx}));`,
                `System.out.println("---");`
            ].join('\n        ');
        })
        .join('\n        ');

    return `
import java.util.*;
public class Main {
    ${javaHelperMethods}
    public static void main(String[] args) throws Exception {
        Solution sol = new Solution();
        Marker marker = new Marker();
        ${testCalls}
    }
}`;
}

export const javaGuessGameClass = `
public class GuessGame {
    private final int pick;
    private int callCount = 0;
    private final java.util.List<Integer> history = new java.util.ArrayList<>();
    private final java.util.List<Integer> scores = new java.util.ArrayList<>();
    public GuessGame(int pick) { this.pick = pick; }
    public int guess(int num) {
        callCount++;
        history.add(num);
        int r;
        if (num > pick) r = -1;
        else if (num < pick) r = 1;
        else r = 0;
        scores.add(r);
        return r;
    }
    public int getCallCount() { return callCount; }
    public java.util.List<Integer> getHistory() { return history; }
    public java.util.List<Integer> getScores() { return scores; }
}
`;

export const javaVersionControlClass = `
public class VersionControl {
    private final int bad;
    private int callCount = 0;
    private final java.util.List<Integer> history = new java.util.ArrayList<>();
    private final java.util.List<Boolean> scores = new java.util.ArrayList<>();
    public VersionControl(int bad) { this.bad = bad; }
    public boolean isBadVersion(int version) {
        callCount++;
        history.add(version);
        boolean r = version >= bad;
        scores.add(r);
        return r;
    }
    public int getCallCount() { return callCount; }
    public java.util.List<Integer> getHistory() { return history; }
    public java.util.List<Boolean> getScores() { return scores; }
}
`;

export const javaArrayReaderClass = `
public class ArrayReader {
    private final int[] arr;
    private int callCount = 0;
    public ArrayReader(int[] arr) { this.arr = arr.clone(); }
    public int get(int index) {
        callCount++;
        if (index < 0 || index >= arr.length) return 2147483647;
        return arr[index];
    }
    public int getCallCount() { return callCount; }
}
`;

export const javaMountainArrayClass = `
public class MountainArray {
    private final int[] arr;
    private int callCount = 0;
    public MountainArray(int[] arr) { this.arr = arr.clone(); }
    public int get(int index) {
        callCount++;
        return arr[index];
    }
    public int length() { return arr.length; }
    public int getCallCount() { return callCount; }
}
`;

export const javaRelationClass = `
public class Relation {
    private final int[][] graph;
    private int callCount = 0;
    public Relation(int[][] graph) { this.graph = graph.clone(); }
    public boolean knows(int a, int b) {
        callCount++;
        return graph[a][b] == 1;
    }
    public int getCallCount() { return callCount; }
    public int size() { return graph.length; }
}
`;

export function javaJudgeClass(kind: string): string {
    switch (kind) {
        case 'guess-word': return javaMasterClass;
        case 'guess-number': return javaGuessGameClass;
        case 'first-bad': return javaVersionControlClass;
        case 'array-reader': return javaArrayReaderClass;
        case 'mountain-array': return javaMountainArrayClass;
        case 'celebrity': return javaRelationClass;
        default: throw new Error(`Unknown interactive kind: ${kind}`);
    }
}

function javaJudgeSetup(tc: any, idx: number, interactive: InteractiveConfig): { decls: string; call: string; counter: string; history: string } {
    const kind = interactive.kind;
    const secretField = interactive.secretField;
    if (kind === 'guess-number') {
        return {
            decls: `int __n${idx} = ${tc['n']};\nGuessGame __g${idx} = new GuessGame(${tc[secretField]});`,
            call: `sol.__FN__(__n${idx}, __g${idx})`,
            counter: `__g${idx}.getCallCount()`,
            history: `for (int __k${idx} = 0; __k${idx} < __g${idx}.getHistory().size(); __k${idx}++) {\n    System.out.println("guess #" + (__k${idx}+1) + ": " + __g${idx}.getHistory().get(__k${idx}) + " -> " + __g${idx}.getScores().get(__k${idx}));\n}`,
        };
    }
    if (kind === 'first-bad') {
        return {
            decls: `int __n${idx} = ${tc['n']};\nVersionControl __vc${idx} = new VersionControl(${tc[secretField]});`,
            call: `sol.__FN__(__n${idx}, __vc${idx})`,
            counter: `__vc${idx}.getCallCount()`,
            history: `for (int __k${idx} = 0; __k${idx} < __vc${idx}.getHistory().size(); __k${idx}++) {\n    System.out.println("check #" + (__k${idx}+1) + ": " + __vc${idx}.getHistory().get(__k${idx}) + " -> " + __vc${idx}.getScores().get(__k${idx}));\n}`,
        };
    }
    if (kind === 'array-reader') {
        const raw = tc[secretField];
        const strVal = Array.isArray(raw) ? JSON.stringify(raw) : String(raw ?? '[]');
        return {
            decls: `ArrayReader __r${idx} = new ArrayReader(to_int_array(${formatAndSplitJavaString(strVal)}));\nint __tgt${idx} = ${tc['target']};`,
            call: `sol.__FN__(__r${idx}, __tgt${idx})`,
            counter: `__r${idx}.getCallCount()`,
            history: ``,
        };
    }
    if (kind === 'mountain-array') {
        const raw = tc[secretField];
        const strVal = Array.isArray(raw) ? JSON.stringify(raw) : String(raw ?? '[]');
        return {
            decls: `MountainArray __mt${idx} = new MountainArray(to_int_array(${formatAndSplitJavaString(strVal)}));\nint __tgt${idx} = ${tc['target']};`,
            call: `sol.__FN__(__tgt${idx}, __mt${idx})`,
            counter: `__mt${idx}.getCallCount()`,
            history: ``,
        };
    }
    if (kind === 'celebrity') {
        const raw = tc[secretField];
        const strVal = Array.isArray(raw) ? JSON.stringify(raw) : String(raw ?? '[]');
        return {
            decls: `Relation __rel${idx} = new Relation(to_int_array_2d(${formatAndSplitJavaString(strVal)}));\nint __n${idx} = __rel${idx}.size();`,
            call: `sol.__FN__(__n${idx}, __rel${idx})`,
            counter: `__rel${idx}.getCallCount()`,
            history: ``,
        };
    }
    throw new Error(`Unknown interactive kind: ${kind}`);
}

function javaJudgeTestLines(tc: any, idx: number, functionName: string, interactive: InteractiveConfig, markerArgs: string | null): string[] {
    const budget = interactiveBudget(interactive, tc);
    const setup = javaJudgeSetup(tc, idx, interactive);
    const call = setup.call.replace('__FN__', functionName);
    const lines = [
        ...setup.decls.split('\n'),
        `long __t${idx} = System.nanoTime();`,
        `int __res${idx} = 0;`,
        `boolean __ok${idx} = true;`,
        `try { __res${idx} = ${call}; } catch (Exception __e) { __ok${idx} = false; System.out.println("ERROR: " + __e); }`,
        `long __time${idx} = System.nanoTime() - __t${idx};`,
        `System.out.println(":::TIME:::" + __time${idx});`,
    ];
    if (setup.history) lines.push(setup.history);
    lines.push(
        `int __calls${idx} = ${setup.counter};`,
        `System.out.println("api calls: " + __calls${idx} + " (budget ${budget})");`,
        `String __tr${idx} = (!__ok${idx}) ? "error" : ((__calls${idx} > ${budget}) ? ("over-budget:" + __calls${idx}) : ("" + __res${idx}));`,
        `System.out.println(":::RESULT:::" + __tr${idx});`,
    );
    if (markerArgs !== null) {
        lines.push(
            `System.out.println(":::VERDICT:::" + ((!__ok${idx} || __calls${idx} > ${budget}) ? "false" : marker.isCorrect(${markerArgs}, __res${idx})));`,
            `System.out.println(":::ANSWER:::" + displayOutput(marker.${functionName}(${markerArgs})));`,
        );
    }
    lines.push(`System.out.println("---");`);
    return lines;
}

export function generateJavaJudgeRunner(
    functionName: string, testCases: any[], interactive: InteractiveConfig
): string {
    const testCalls = testCases
        .map((tc, idx) => javaJudgeTestLines(tc, idx, functionName, interactive, null).join('\n        '))
        .join('\n        ');

    return `
import java.util.*;
public class Main {
    ${javaHelperMethods}
    public static void main(String[] args) throws Exception {
        Solution sol = new Solution();
        ${testCalls}
    }
}`;
}

export function generateJavaJudgeRunnerWithMarker(
    functionName: string, params: Param[], testCases: any[], interactive: InteractiveConfig
): string {
    const testCalls = testCases
        .map((tc, idx) => javaJudgeTestLines(tc, idx, functionName, interactive, javaGetFullParam(params, tc)).join('\n        '))
        .join('\n        ');

    return `
import java.util.*;
public class Main {
    ${javaHelperMethods}
    public static void main(String[] args) throws Exception {
        Solution sol = new Solution();
        Marker marker = new Marker();
        ${testCalls}
    }
}`;
}
