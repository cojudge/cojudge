import type { Param } from './util';
import type { InteractiveConfig } from './interactiveUtil';
import { interactiveBudget, isTranscriptKind } from './interactiveUtil';
import { env } from '$env/dynamic/private';

export const cppImage = env.COJUDGE_CPP_IMAGE || 'gcc:13';

/**
 * Local (runtime plugin) C++ toolchain: `zig c++` (Clang + libc++). libc++
 * has no GCC <bits/stdc++.h>, which competitive code relies on, so every
 * local compile gets this shim on its include path.
 */
export const CPP_LOCAL_INCLUDE_DIR = 'cojudge_include';
export const CPP_STDCXX_SHIM = `// Cojudge shim: GCC's <bits/stdc++.h> for Clang/libc++ (zig c++).
#pragma once
#include <cassert>
#include <cctype>
#include <cerrno>
#include <cfloat>
#include <climits>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <algorithm>
#include <array>
#include <atomic>
#include <bitset>
#include <chrono>
#include <complex>
#include <deque>
#include <exception>
#include <functional>
#include <iomanip>
#include <iostream>
#include <istream>
#include <iterator>
#include <limits>
#include <list>
#include <map>
#include <memory>
#include <numeric>
#include <optional>
#include <ostream>
#include <queue>
#include <random>
#include <regex>
#include <set>
#include <sstream>
#include <stack>
#include <stdexcept>
#include <string>
#include <string_view>
#include <tuple>
#include <type_traits>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <variant>
#include <vector>
#if __cplusplus >= 202002L
#include <bit>
#include <numbers>
#include <ranges>
#include <span>
#endif
`;

/** `zig c++` arguments compiling `source` to `output` (no shell). */
export function localCppCompileArgs(source: string, output: string): string[] {
    return ['c++', '-std=c++17', '-O2', '-I', CPP_LOCAL_INCLUDE_DIR, '-o', output, source];
}

/** Files every local C++ workspace needs besides the sources. */
export function localCppSupportFiles(): Record<string, string> {
    return { [`${CPP_LOCAL_INCLUDE_DIR}/bits/stdc++.h`]: CPP_STDCXX_SHIM };
}

export const cppListNodeClass = `
struct ListNode {
    int val;
    ListNode *next;
    ListNode(): val(0), next(nullptr) {}
    ListNode(int x): val(x), next(nullptr) {}
    ListNode(int x, ListNode* next): val(x), next(next) {}
};
`;

export const cppTreeNodeClass = `
struct TreeNode {
    int val;
    TreeNode *left;
    TreeNode *right;
    TreeNode(): val(0), left(nullptr), right(nullptr) {}
    TreeNode(int x): val(x), left(nullptr), right(nullptr) {}
    TreeNode(int x, TreeNode* left, TreeNode* right): val(x), left(left), right(right) {}
};
`;

export const cppGraphNodeClass = `
#include <vector>
using namespace std;
struct GraphNode {
    int val;
    vector<GraphNode*> neighbors;
    GraphNode(): val(0) {}
    GraphNode(int x): val(x) {}
    GraphNode(int x, vector<GraphNode*> neighbors): val(x), neighbors(neighbors) {}
};
`;

// Helper methods in C++ to normalize IO and parsing
export const cppHelperMethods = `
#include <bits/stdc++.h>
#include "ListNode.cpp"
#include "TreeNode.cpp"
#include "GraphNode.cpp"
using namespace std;
#include "Solution.cpp"

static string display_output(ListNode* head) {
    string s;
    ListNode* cur = head;
    s += "[";
    while (cur != nullptr) {
        s += to_string(cur->val);
        if (cur->next != nullptr) {
            s += ", ";
        }
        cur = cur->next;
    }
    s += "]";
    return s;
}
static string display_output(const vector<ListNode*> &v) {
    string s = "[";
    for (size_t i = 0; i < v.size(); i++) {
        if (i > 0) s += ",";
        s += display_output(v[i]);
    }
    s += "]";
    return s;
}
static string display_output(TreeNode* root) {
    if (!root) return "[]";
    vector<string> out;
    deque<TreeNode*> q;
    q.push_back(root);
    while (!q.empty()) {
        TreeNode* node = q.front(); q.pop_front();
        if (!node) {
            out.push_back("null");
            continue;
        }
        out.push_back(to_string(node->val));
        q.push_back(node->left);
        q.push_back(node->right);
    }
    // trim trailing nulls
    int i = (int)out.size() - 1;
    while (i >= 0 && out[i] == "null") i--;
    string s = "[";
    for (int j = 0; j <= i; ++j) {
        if (j) s += ", ";
        s += out[j];
    }
    s += "]";
    return s;
}
static string display_output(const string &s) { return s; }
static string display_output(const char *s) { return string(s); }
static string display_output(int val) { return to_string(val); }
static string display_output(long long val) { return to_string(val); }
static string display_output(bool val) { return val ? "true" : "false"; }
static string display_output(const vector<int> &v) {
    string s = "[";
    for (size_t i = 0; i < v.size(); ++i) {
        if (i) s += ", ";
        s += to_string(v[i]);
    }
    s += "]";
    return s;
}

static string display_output(const vector<vector<int>> &vv) {
    string s = "[";
    for (size_t i = 0; i < vv.size(); ++i) {
        if (i) s += ", ";
        s += display_output(vv[i]);
    }
    s += "]";
    return s;
}

static string display_output(const vector<char> &v) {
    string s = "[";
    for (size_t i = 0; i < v.size(); ++i) {
        if (i) s += ", ";
        s += string(1, v[i]);
    }
    s += "]";
    return s;
}

static string display_output(const vector<vector<char>> &vv) {
    string s = "[";
    for (size_t i = 0; i < vv.size(); ++i) {
        if (i) s += ", ";
        s += display_output(vv[i]);
    }
    s += "]";
    return s;
}

static string display_output(const vector<string> &v) {
    string s = "[";
    for (size_t i = 0; i < v.size(); ++i) {
        if (i) s += ", ";
        s += '"' + v[i] + '"';
    }
    s += "]";
    return s;
}

static string display_output(const vector<vector<string>> &vv) {
    string s = "[";
    for (size_t i = 0; i < vv.size(); ++i) {
        if (i) s += ", ";
        s += display_output(vv[i]);
    }
    s += "]";
    return s;
}

static vector<int> to_int_array(const string &s) {
    vector<int> res;
    if (s.empty() || s == "[]") return res;
    string inner = s;
    if (inner.front() == '[' && inner.back() == ']') {
        inner = inner.substr(1, inner.size() - 2);
    }
    string cur; 
    stringstream ss(inner);
    while (getline(ss, cur, ',')) {
        // trim spaces
        size_t b = cur.find_first_not_of(' ');
        size_t e = cur.find_last_not_of(' ');
        if (b == string::npos) continue;
        string t = cur.substr(b, e - b + 1);
        if (!t.empty()) res.push_back(stoi(t));
    }
    return res;
}

static vector<vector<int>> to_int_array_2d(const string &s) {
    vector<vector<int>> res;
    if (s.empty()) return res;
    string t = s;
    // Trim spaces
    auto trim = [](const string &str) {
        size_t b = str.find_first_not_of(" \\t\\n\\r");
        if (b == string::npos) return string();
        size_t e = str.find_last_not_of(" \\t\\n\\r");
        return str.substr(b, e - b + 1);
    };
    t = trim(t);
    if (t == "[]") return res;
    if (t.front() == '[') t = t.substr(1);
    if (!t.empty() && t.back() == ']') t = t.substr(0, t.size()-1);

    int depth = 0; size_t start = 0;
    for (size_t i = 0; i < t.size(); ++i) {
        char c = t[i];
        if (c == '[') depth++;
        else if (c == ']') depth--;
        else if (c == ',' && depth == 0) {
            string part = trim(t.substr(start, i - start));
            if (!part.empty()) res.push_back(to_int_array(part));
            start = i + 1;
        }
    }
    string last = trim(t.substr(start));
    if (!last.empty()) res.push_back(to_int_array(last));
    return res;
}

static string unquote(const string &x) {
    if (x.size() >= 2) {
        if ((x.front() == '"' && x.back() == '"') || (x.front() == '\\'' && x.back() == '\\'')) {
            return x.substr(1, x.size() - 2);
        }
    }
    return x;
}

static vector<string> to_string_array(const string &s) {
    vector<string> res;
    if (s.empty()) return res;
    string t = s;
    // Trim spaces
    auto trim = [](const string &str) {
        size_t b = str.find_first_not_of(" \\t\\n\\r");
        if (b == string::npos) return string();
        size_t e = str.find_last_not_of(" \\t\\n\\r");
        return str.substr(b, e - b + 1);
    };
    t = trim(t);
    if (t == "[]") return res;
    if (t.front() == '[' && t.back() == ']') {
        t = t.substr(1, t.size() - 2);
    }
    int depth = 0;
    bool inDQ = false, inSQ = false;
    string cur;
    for (size_t i = 0; i < t.size(); ++i) {
        char c = t[i];
        if (c == '"' && !inSQ) { inDQ = !inDQ; continue; }
        if (c == '\\'' && !inDQ) { inSQ = !inSQ; continue; }
        if (c == '[') depth++;
        else if (c == ']') depth--;
        if (c == ',' && !inDQ && !inSQ && depth == 0) {
            string token = trim(cur);
            res.push_back(unquote(token));
            cur.clear();
        } else {
            cur.push_back(c);
        }
    }
    string last = trim(cur);
    res.push_back(unquote(last));
    return res;
}

static vector<string> to_string_list(const string &s) {
    return to_string_array(s);
}

static vector<vector<string>> to_string_list_2d(const string &s) {
    vector<vector<string>> res;
    if (s.empty()) return res;
    string t = s;
    // Trim spaces
    auto trim = [](const string &str) {
        size_t b = str.find_first_not_of(" \\t\\n\\r");
        if (b == string::npos) return string();
        size_t e = str.find_last_not_of(" \\t\\n\\r");
        return str.substr(b, e - b + 1);
    };
    t = trim(t);
    if (t == "[]") return res;
    if (t.front() == '[') t = t.substr(1);
    if (!t.empty() && t.back() == ']') t = t.substr(0, t.size()-1);

    int depth = 0; size_t start = 0;
    for (size_t i = 0; i < t.size(); ++i) {
        char c = t[i];
        if (c == '[') depth++;
        else if (c == ']') depth--;
        else if (c == ',' && depth == 0) {
            string part = trim(t.substr(start, i - start));
            if (!part.empty()) res.push_back(to_string_array(part));
            start = i + 1;
        }
    }
    string last = trim(t.substr(start));
    if (!last.empty()) res.push_back(to_string_array(last));
    return res;
}

static vector<char> to_char_array(const string &s) {
    vector<char> res;
    vector<string> tokens = to_string_array(s);
    for (const auto &tok : tokens) {
        if (!tok.empty()) res.push_back(tok[0]);
    }
    return res;
}

static vector<vector<char>> to_char_array_2d(const string &s) {
    vector<vector<char>> res;
    if (s.empty()) return res;
    string t = s;
    // Trim spaces
    auto trim = [](const string &str) {
        size_t b = str.find_first_not_of(" \\t\\n\\r");
        if (b == string::npos) return string();
        size_t e = str.find_last_not_of(" \\t\\n\\r");
        return str.substr(b, e - b + 1);
    };
    t = trim(t);
    if (t == "[]") return res;
    if (t.front() == '[') t = t.substr(1);
    if (!t.empty() && t.back() == ']') t = t.substr(0, t.size()-1);

    int depth = 0; size_t start = 0;
    for (size_t i = 0; i < t.size(); ++i) {
        char c = t[i];
        if (c == '[') depth++;
        else if (c == ']') depth--;
        else if (c == ',' && depth == 0) {
            string part = trim(t.substr(start, i - start));
            if (!part.empty()) res.push_back(to_char_array(part));
            start = i + 1;
        }
    }
    string last = trim(t.substr(start));
    if (!last.empty()) res.push_back(to_char_array(last));
    return res;
}

static ListNode* to_list_node(const string &s) {
    vector<int> nums = to_int_array(s);
    int n = nums.size();
    if (n == 0) return nullptr;
    ListNode* head = new ListNode(nums[0]);
    ListNode* cur = head;
    for (int i = 1; i < n; i++) {
        cur->next = new ListNode(nums[i]);
        cur = cur->next;
    }
    return head;
}

static ListNode* add_cycle(ListNode* head, int pos) {
    if (pos < 0 || head == nullptr) return head;
    ListNode* cur = head;
    ListNode* cycleNode = nullptr;
    int i = 0;
    while (cur != nullptr) {
        if (i == pos) cycleNode = cur;
        if (cur->next == nullptr) break;
        cur = cur->next;
        i++;
    }
    if (cycleNode != nullptr) {
        cur->next = cycleNode;
    }
    return head;
}

static vector<ListNode*> to_list_node_array(const string &s) {
    vector<string> sarr = to_string_array(s);
    vector<ListNode*> ans(sarr.size());
    for (int i = 0; i < sarr.size(); i++) {
        ans[i] = to_list_node(sarr[i]);
    }
    return ans;
}

static vector<string> split_tree_tokens(const string &s) {
    vector<string> res;
    if (s.empty()) return res;
    string t = s;
    // trim
    auto trim = [](const string &str) {
        size_t b = str.find_first_not_of(" \\t\\n\\r");
        if (b == string::npos) return string();
        size_t e = str.find_last_not_of(" \\t\\n\\r");
        return str.substr(b, e - b + 1);
    };
    t = trim(t);
    if (t.size() >= 2 && t.front() == '[' && t.back() == ']') {
        t = t.substr(1, t.size() - 2);
    }
    string cur;
    int depth = 0;
    for (size_t i = 0; i < t.size(); ++i) {
        char c = t[i];
        if (c == ',' && depth == 0) {
            string token = trim(cur);
            if (!token.empty()) res.push_back(token);
            cur.clear();
        } else {
            if (c == '[') depth++;
            if (c == ']') depth--;
            cur.push_back(c);
        }
    }
    string last = trim(cur);
    if (!last.empty()) res.push_back(last);
    return res;
}

static TreeNode* to_tree_node(const string &s) {
    vector<string> tok = split_tree_tokens(s);
    if (tok.empty()) return nullptr;
    auto parseVal = [](const string &x, bool &ok) -> int {
        string t = x;
        // remove quotes if any
        if ((t.size() >= 2 && ((t.front() == '"' && t.back() == '"') || (t.front() == '\\'' && t.back() == '\\'')))) {
            t = t.substr(1, t.size() - 2);
        }
        if (t == "null" || t == "None" || t == "NULL") { ok = false; return 0; }
        ok = true; return stoi(t);
    };
    bool ok = false;
    int v0 = 0;
    v0 = parseVal(tok[0], ok);
    if (!ok) return nullptr;
    TreeNode* root = new TreeNode(v0);
    deque<TreeNode*> q; q.push_back(root);
    size_t i = 1;
    while (!q.empty() && i < tok.size()) {
        TreeNode* node = q.front(); q.pop_front();
        // left
        bool okL = false; int lv = 0;
        lv = parseVal(tok[i++], okL);
        if (okL) { node->left = new TreeNode(lv); q.push_back(node->left); }
        if (i >= tok.size()) break;
        // right
        bool okR = false; int rv = 0;
        rv = parseVal(tok[i++], okR);
        if (okR) { node->right = new TreeNode(rv); q.push_back(node->right); }
    }
    return root;
}

static string display_output(GraphNode* node) {
    if (!node) return "[]";
    map<int, vector<int>> adj;
    unordered_set<GraphNode*> visited;
    deque<GraphNode*> q;
    q.push_back(node);
    visited.insert(node);
    while (!q.empty()) {
        GraphNode* cur = q.front(); q.pop_front();
        vector<int> neighbors;
        for (GraphNode* n : cur->neighbors) {
            neighbors.push_back(n->val);
            if (!visited.count(n)) {
                visited.insert(n);
                q.push_back(n);
            }
        }
        adj[cur->val] = neighbors;
    }
    string s = "[";
    bool first = true;
    for (auto& p : adj) {
        if (!first) s += ",";
        first = false;
        s += "[";
        for (size_t j = 0; j < p.second.size(); j++) {
            if (j > 0) s += ",";
            s += to_string(p.second[j]);
        }
        s += "]";
    }
    s += "]";
    return s;
}

static GraphNode* to_graph_node(const string &s) {
    vector<vector<int>> adj = to_int_array_2d(s);
    if (adj.empty()) return nullptr;
    unordered_map<int, GraphNode*> map;
    for (size_t i = 0; i < adj.size(); i++) {
        map[i + 1] = new GraphNode(i + 1);
    }
    for (size_t i = 0; i < adj.size(); i++) {
        GraphNode* node = map[i + 1];
        for (int neighbor : adj[i]) {
            node->neighbors.push_back(map[neighbor]);
        }
    }
    return map[1];
}

// escape helper for static usage if needed
`;

function cppEscapeStringLiteral(str: string): string {
    if (str === null || str === undefined) return '""';
    const escaped = String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `"${escaped}"`;
}

export function cppGetFullParam(params: Param[], tc: any): string {
    const parts: string[] = [];
    for (const p of params) {
        const val = tc[p.name];
        if (p.type === 'string') {
            parts.push(cppEscapeStringLiteral(val ?? ''));
        } else if (p.type === 'string_list_2d') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_string_list_2d(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'string_list') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_string_list(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'string_array') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_string_array(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'int_array') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_int_array(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'int_array_2d' || p.type === 'int_matrix') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_int_array_2d(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'char_array_2d') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_char_array_2d(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'int') {
            parts.push(`${val}`);
        } else if (p.type === 'boolean') {
            parts.push(String(val) === 'true' ? 'true' : 'false');
        } else if (p.type === 'list_node') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`add_cycle(to_list_node(${cppEscapeStringLiteral(strVal)}), ${tc.pos !== undefined ? tc.pos : -1})`);
        } else if (p.type === 'list_node_array') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_list_node_array(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'tree_node') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_tree_node(${cppEscapeStringLiteral(strVal)})`);
        } else if (p.type === 'graph_node') {
            let strVal: string;
            if (Array.isArray(val)) {
                try { strVal = JSON.stringify(val); } catch { strVal = '[]'; }
            } else {
                strVal = String(val ?? '[]');
            }
            parts.push(`to_graph_node(${cppEscapeStringLiteral(strVal)})`);
        } else {
            // default pass as string
            parts.push(cppEscapeStringLiteral(String(val ?? '')));
        }
    }
    return parts.join(', ');
}

const cppStringOpMap: Record<string, { void: boolean, code: string }> = {
    addWord: { void: true, code: 'obj->addWord(values[i]);' },
    insert: { void: true, code: 'obj->insert(values[i]);' },
    search: { void: false, code: 'obj->search(values[i]) ? "true" : "false"' },
    startsWith: { void: false, code: 'obj->startsWith(values[i]) ? "true" : "false"' },
};

function generateCppBranches(operations: string[], isInt: boolean): string {
    return operations.map((op, i) => {
        const cond = i === 0 ? 'if' : 'else if';
        if (isInt) {
            if (op === 'addNum') {
                return `            } ${cond} (op == "addNum") {\n                obj->addNum(values[i][0]);\n                result.push_back("null");`;
            } else if (op === 'findMedian') {
                return `            } ${cond} (op == "findMedian") {\n                double med = obj->findMedian();\n                if (med == (long)med) {\n                    ostringstream ss;\n                    ss << (long)med << ".0";\n                    result.push_back(ss.str());\n                } else {\n                    ostringstream ss;\n                    ss << med;\n                    result.push_back(ss.str());\n                }`;
            }
            return '';
        }
        const entry = cppStringOpMap[op];
        if (!entry) return '';
        if (entry.void) {
            return `            } ${cond} (op == "${op}") {\n                ${entry.code}\n                result.push_back("null");`;
        } else {
            return `            } ${cond} (op == "${op}") {\n                result.push_back(${entry.code});`;
        }
    }).join('\n');
}

export function generateCppClassSolution(className: string, params?: Param[], outputType?: string, operations?: string[]): string {
    if (params && params.length > 0 && params[0]?.type === 'tree_node') {
        return `#include <string>
#include <sstream>
#include <deque>
using namespace std;
#include "${className}.cpp"

class Solution {
public:
    TreeNode* solve(TreeNode* root) {
        ${className} ser;
        ${className} deser;
        return deser.deserialize(ser.serialize(root));
    }
};
`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string' && params[0]?.name === 'data') {
        return `#include <string>
#include <vector>
#include "${className}.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(string data) {
        ${className} codec;
        string binA = codec.encode(data);
        string binB = codec.encode(data);
        string nary = codec.decode(binA);
        return {binA, binB, nary};
    }
};
`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string_array' && params[0]?.name === 'urls') {
        return `#include <string>
#include <vector>
#include <sstream>
#include "${className}.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& urls) {
        ${className} codec;
        vector<string> result;
        for (string& url : urls) {
            string shortA = codec.encode(url);
            string shortB = codec.encode(url);
            string decoded = codec.decode(shortA);
            result.push_back(shortA);
            result.push_back(shortB);
            result.push_back(decoded);
        }
        return result;
    }
};
`;
    }
    if (params && params.length === 1 && params[0]?.type === 'string_array') {
        return `#include <string>
#include <vector>
#include <sstream>
#include "${className}.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& strs) {
        ${className} codec;
        string encoded = codec.encode(strs);
        return codec.decode(encoded);
    }
};
`;
    }
    if (params && params.length > 1 && params[1]?.type === 'string_array') {
        const ops = operations || ['addWord', 'insert', 'search', 'startsWith'];
        const branches = generateCppBranches(ops, false);
        return `#include <vector>
#include <string>
#include <sstream>
#include "${className}.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<string>& values) {
        vector<string> result;
        ${className}* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "${className}") {
                delete obj;
                obj = new ${className}();
                result.push_back("null");
${branches}
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    // Stateful flip/reset design (e.g. Random Flip Matrix as FlipMatrix):
    // constructor takes (m, n) from values[i]; flip() returns vector<int>{r, c}.
    if (operations && operations.includes('flip')) {
        return `#include <vector>
#include <string>
#include <sstream>
#include "${className}.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        ${className}* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "${className}") {
                delete obj;
                obj = new ${className}(values[i][0], values[i][1]);
                result.push_back("null");
            } else if (op == "flip") {
                vector<int> c = obj->flip();
                result.push_back("[" + to_string(c[0]) + "," + to_string(c[1]) + "]");
            } else if (op == "reset") {
                obj->reset();
                result.push_back("null");
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    // Class-design problems: constructor args and value-returning methods.
    if (className === 'Shuffler') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "Shuffler.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        Shuffler* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "Shuffler") {
                delete obj;
                obj = new Shuffler(values[i]);
                result.push_back("null");
            } else if (op == "shuffle") {
                result.push_back(intArrayToString(obj->shuffle()));
            } else if (op == "reset") {
                result.push_back(intArrayToString(obj->reset()));
            }
        }
        delete obj;
        return result;
    }
private:
    static string intArrayToString(const vector<int>& a) {
        ostringstream ss;
        ss << "[";
        for (size_t j = 0; j < a.size(); j++) {
            if (j > 0) ss << ",";
            ss << a[j];
        }
        ss << "]";
        return ss.str();
    }
};
`;
    }
    if (className === 'RandPoint') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "RandPoint.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        RandPoint* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "RandPoint") {
                delete obj;
                obj = new RandPoint(values[i][0], values[i][1], values[i][2]);
                result.push_back("null");
            } else if (op == "randPoint") {
                vector<double> p = obj->randPoint();
                ostringstream ss;
                ss << "[" << p[0] << "," << p[1] << "]";
                result.push_back(ss.str());
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'WeightedPicker') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "WeightedPicker.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        WeightedPicker* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "WeightedPicker") {
                delete obj;
                obj = new WeightedPicker(values[i]);
                result.push_back("null");
            } else if (op == "pickIndex") {
                result.push_back(to_string(obj->pickIndex()));
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'RandomPickIndex') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "RandomPickIndex.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        RandomPickIndex* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "RandomPickIndex") {
                delete obj;
                obj = new RandomPickIndex(values[i]);
                result.push_back("null");
            } else if (op == "pick") {
                result.push_back(to_string(obj->pick(values[i][0])));
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'TwoSum') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "TwoSum.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        TwoSum* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "TwoSum") {
                delete obj;
                obj = new TwoSum();
                result.push_back("null");
            } else if (op == "add") {
                obj->add(values[i][0]);
                result.push_back("null");
            } else if (op == "find") {
                result.push_back(obj->find(values[i][0]) ? "true" : "false");
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'MaxStack') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "MaxStack.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        MaxStack* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "MaxStack") {
                delete obj;
                obj = new MaxStack();
                result.push_back("null");
            } else if (op == "push") {
                obj->push(values[i][0]);
                result.push_back("null");
            } else if (op == "pop") {
                result.push_back(to_string(obj->pop()));
            } else if (op == "top") {
                result.push_back(to_string(obj->top()));
            } else if (op == "peekMax") {
                result.push_back(to_string(obj->peekMax()));
            } else if (op == "popMax") {
                result.push_back(to_string(obj->popMax()));
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'MyHashSet') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "MyHashSet.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        MyHashSet* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "MyHashSet") {
                delete obj;
                obj = new MyHashSet();
                result.push_back("null");
            } else if (op == "add") {
                obj->add(values[i][0]);
                result.push_back("null");
            } else if (op == "remove") {
                obj->remove(values[i][0]);
                result.push_back("null");
            } else if (op == "contains") {
                result.push_back(obj->contains(values[i][0]) ? "true" : "false");
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'HitCounter') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "HitCounter.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        HitCounter* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "HitCounter") {
                delete obj;
                obj = new HitCounter();
                result.push_back("null");
            } else if (op == "hit") {
                obj->hit(values[i][0]);
                result.push_back("null");
            } else if (op == "getHits") {
                result.push_back(to_string(obj->getHits(values[i][0])));
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'StockSpanner') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "StockSpanner.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        StockSpanner* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "StockSpanner") {
                delete obj;
                obj = new StockSpanner();
                result.push_back("null");
            } else if (op == "next") {
                result.push_back(to_string(obj->next(values[i][0])));
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'RandomizedSet' || className === 'RandomizedCollection') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "${className}.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        ${className}* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "${className}") {
                delete obj;
                obj = new ${className}();
                result.push_back("null");
            } else if (op == "insert") {
                result.push_back(obj->insert(values[i][0]) ? "true" : "false");
            } else if (op == "remove") {
                result.push_back(obj->remove(values[i][0]) ? "true" : "false");
            } else if (op == "getRandom") {
                result.push_back(to_string(obj->getRandom()));
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    if (className === 'MyHashMap') {
        return `#include <vector>
#include <string>
#include <sstream>
#include "MyHashMap.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        MyHashMap* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "MyHashMap") {
                delete obj;
                obj = new MyHashMap();
                result.push_back("null");
            } else if (op == "put") {
                obj->put(values[i][0], values[i][1]);
                result.push_back("null");
            } else if (op == "get") {
                result.push_back(to_string(obj->get(values[i][0])));
            } else if (op == "remove") {
                obj->remove(values[i][0]);
                result.push_back("null");
            }
        }
        delete obj;
        return result;
    }
};
`;
    }
    const ops = operations || ['addNum', 'findMedian'];
    const branches = generateCppBranches(ops, true);
    return `#include <vector>
#include <string>
#include <sstream>
#include "${className}.cpp"
using namespace std;

class Solution {
public:
    vector<string> solve(vector<string>& operations, vector<vector<int>>& values) {
        vector<string> result;
        ${className}* obj = nullptr;
        for (int i = 0; i < operations.size(); i++) {
            string& op = operations[i];
            if (op == "${className}") {
                delete obj;
                obj = new ${className}();
                result.push_back("null");
${branches}
            }
        }
        delete obj;
        return result;
    }
};
`;
}

export function generateCppRunner(functionName: string, params: Param[], testCases: any[], checkGraphClone?: boolean): string {    const calls = testCases
        .map((tc, caseIndex) => {
            const decls: string[] = [];
            const args: string[] = [];
            params.forEach((p, i) => {
                const vname = `p${i}`;
                const raw = tc[p.name];
                if (p.type === 'int_array') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`vector<int> ${vname} = to_int_array(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'int_array_2d' || p.type === 'int_matrix') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`vector<vector<int>> ${vname} = to_int_array_2d(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'char_array_2d') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`vector<vector<char>> ${vname} = to_char_array_2d(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'string_array') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`vector<string> ${vname} = to_string_array(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'string_list') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`vector<string> ${vname} = to_string_list(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'string_list_2d') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`vector<vector<string>> ${vname} = to_string_list_2d(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'string') {
                    decls.push(`string ${vname} = ${cppEscapeStringLiteral(raw ?? '')};`);
                    args.push(vname);
                } else if (p.type === 'int') {
                    decls.push(`int ${vname} = ${raw};`);
                    args.push(vname);
                } else if (p.type === 'boolean') {
                    decls.push(`bool ${vname} = ${String(raw) === 'true' ? 'true' : 'false'};`);
                    args.push(vname);
                } else if (p.type === 'list_node') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`ListNode* ${vname} = to_list_node(${cppEscapeStringLiteral(strVal)});`);
                    if (tc.pos !== undefined && tc.pos >= 0) {
                        decls.push(`add_cycle(${vname}, ${tc.pos});`);
                    }
                    args.push(vname);
                } else if (p.type === 'list_node_array') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`vector<ListNode*> ${vname} = to_list_node_array(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'tree_node') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`TreeNode* ${vname} = to_tree_node(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else if (p.type === 'graph_node') {
                    let strVal: string;
                    if (Array.isArray(raw)) {
                        try { strVal = JSON.stringify(raw); } catch { strVal = '[]'; }
                    } else {
                        strVal = String(raw ?? '[]');
                    }
                    decls.push(`GraphNode* ${vname} = to_graph_node(${cppEscapeStringLiteral(strVal)});`);
                    args.push(vname);
                } else {
                    // Default to string
                    decls.push(`string ${vname} = ${cppEscapeStringLiteral(String(raw ?? ''))};`);
                    args.push(vname);
                }
            });
            const hasGraphNode = checkGraphClone && params.some(p => p.type === 'graph_node');
            const graphNodeVar = hasGraphNode ? args.find((_, i) => params[i]?.type === 'graph_node') : null;
            if (hasGraphNode && graphNodeVar) {
                return `{
        ${decls.join('\n        ')}
        auto __t0 = std::chrono::high_resolution_clock::now();
        auto __res = sol.${functionName}(${args.join(', ')});
        auto __t1 = std::chrono::high_resolution_clock::now();
        cout << ":::TIME:::" << std::chrono::duration_cast<std::chrono::nanoseconds>(__t1 - __t0).count() << "\\n";
        if (${graphNodeVar} != nullptr && __res == ${graphNodeVar}) {
            cout << ":::ERROR:::invalid clone - same object" << "\\n";
        } else {
            cout << ":::RESULT:::" << display_output(__res) << "\\n";
        }
        cout << "---\\n" << flush;
    }`;
            }
            return `{
        ${decls.join('\n        ')}
        auto __t0 = std::chrono::high_resolution_clock::now();
        auto __res = sol.${functionName}(${args.join(', ')});
        auto __t1 = std::chrono::high_resolution_clock::now();
        cout << ":::TIME:::" << std::chrono::duration_cast<std::chrono::nanoseconds>(__t1 - __t0).count() << "\\n";
        cout << ":::RESULT:::" << display_output(__res) << "\\n";
        cout << "---\\n" << flush;
    }`;
        })
        .join('\n    ');

    const crashHandlerCode = `
#include <signal.h>
#include <cstdlib>
#if __has_include(<execinfo.h>)
#include <execinfo.h>
#include <unistd.h>
#define COJUDGE_HAS_BACKTRACE 1
#endif
#include <iostream>
#include <chrono>

static void crash_handler(int sig) {
    std::cerr << "Crash: signal " << sig;
    if (sig == SIGSEGV) std::cerr << " (SIGSEGV - null pointer or invalid access)";
    else if (sig == SIGFPE) std::cerr << " (SIGFPE - divide by zero or arithmetic error)";
    else if (sig == SIGABRT) std::cerr << " (SIGABRT - abort)";
    std::cerr << std::endl;
#ifdef COJUDGE_HAS_BACKTRACE
    void* array[16];
    size_t size = backtrace(array, 16);
    std::cerr << "Backtrace:" << std::endl;
    backtrace_symbols_fd(array, size, STDERR_FILENO);
#endif
    _exit(1);
}
`;

    return `${crashHandlerCode}
${cppHelperMethods}
int main() {
    signal(SIGSEGV, crash_handler);
    signal(SIGFPE, crash_handler);
    signal(SIGABRT, crash_handler);
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    cout << unitbuf;
    try {
    Solution sol;
    ${calls}
    } catch (const std::exception &e) {
        std::cerr << "Unhandled exception: " << e.what() << std::endl;
        throw;
    }
    return 0;
}
`;
}

export const cppMasterStruct = `
struct Master {
    string secret;
    unordered_set<string> wordSet;
    int maxGuesses;
    int guessCount = 0;
    bool solved = false;
    vector<string> history;
    vector<int> scores;
    Master() {}
    Master(const string& s, const vector<string>& wl, int m): secret(s), maxGuesses(m) {
        for (auto &w : wl) wordSet.insert(w);
    }
    int guess(const string& word) {
        guessCount++;
        history.push_back(word);
        int m;
        if (wordSet.find(word) == wordSet.end()) {
            m = -1;
        } else {
            m = 0;
            size_t n = min(word.size(), secret.size());
            for (size_t i = 0; i < n; i++) if (word[i] == secret[i]) m++;
            if (word == secret) solved = true;
        }
        scores.push_back(m);
        return m;
    }
};
`;

export function generateCppInteractiveRunner(functionName: string, testCases: any[], interactive: InteractiveConfig): string {
    if (!isTranscriptKind(interactive.kind)) {
        return generateCppJudgeRunner(functionName, testCases, interactive);
    }
    const maxG = interactive.maxGuesses;
    const secretField = interactive.secretField;
    const calls = testCases
        .map((tc, caseIndex) => {
            const rawWl = (tc as any)['wordlist'];
            let wlStr: string;
            if (Array.isArray(rawWl)) {
                try { wlStr = JSON.stringify(rawWl); } catch { wlStr = '[]'; }
            } else {
                wlStr = String(rawWl ?? '[]');
            }
            const rawSec = String((tc as any)[secretField] ?? '');
            return `{
        vector<string> __wl${caseIndex} = to_string_array(${cppEscapeStringLiteral(wlStr)});
        string __sec${caseIndex} = ${cppEscapeStringLiteral(rawSec)};
        Master __m${caseIndex}(__sec${caseIndex}, __wl${caseIndex}, ${maxG});
        auto __t0 = std::chrono::high_resolution_clock::now();
        try { sol.${functionName}(__wl${caseIndex}, __m${caseIndex}); } catch (const std::exception& __e) { cout << "ERROR: " << __e.what() << "\\n"; }
        auto __t1 = std::chrono::high_resolution_clock::now();
        cout << ":::TIME:::" << std::chrono::duration_cast<std::chrono::nanoseconds>(__t1 - __t0).count() << "\\n";
        for (size_t __k${caseIndex} = 0; __k${caseIndex} < __m${caseIndex}.history.size(); __k${caseIndex}++) {
            cout << "guess #" << (__k${caseIndex}+1) << ": " << __m${caseIndex}.history[__k${caseIndex}] << " -> " << __m${caseIndex}.scores[__k${caseIndex}] << "\\n";
        }
        string __tr${caseIndex} = (__m${caseIndex}.solved && __m${caseIndex}.guessCount <= ${maxG}) ? ("solved:" + to_string(__m${caseIndex}.guessCount)) : ("failed:" + to_string(__m${caseIndex}.guessCount));
        cout << ":::RESULT:::" << __tr${caseIndex} << "\\n";
        cout << "---\\n" << flush;
    }`;
        })
        .join('\n    ');

    const crashHandlerCode = `
#include <signal.h>
#include <cstdlib>
#if __has_include(<execinfo.h>)
#include <execinfo.h>
#include <unistd.h>
#define COJUDGE_HAS_BACKTRACE 1
#endif
#include <iostream>
#include <chrono>

static void crash_handler(int sig) {
    std::cerr << "Crash: signal " << sig << std::endl;
#ifdef COJUDGE_HAS_BACKTRACE
    void* array[16];
    size_t size = backtrace(array, 16);
    backtrace_symbols_fd(array, size, STDERR_FILENO);
#endif
    _exit(1);
}
`;
    const interactiveHelpers = cppHelperMethods.replace(
        '#include "Solution.cpp"',
        `${cppMasterStruct}\n#include "Solution.cpp"`
    );

    return `${crashHandlerCode}
${interactiveHelpers}
int main() {
    signal(SIGSEGV, crash_handler);
    signal(SIGFPE, crash_handler);
    signal(SIGABRT, crash_handler);
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    cout << unitbuf;
    try {
    Solution sol;
    ${calls}
    } catch (const std::exception &e) {
        std::cerr << "Unhandled exception: " << e.what() << std::endl;
        throw;
    }
    return 0;
}
`;
}

export const cppGuessGameStruct = `
struct GuessGame {
    int pick;
    int callCount = 0;
    vector<int> history;
    vector<int> scores;
    GuessGame() {}
    GuessGame(int p): pick(p) {}
    int guess(int num) {
        callCount++;
        history.push_back(num);
        int r;
        if (num > pick) r = -1;
        else if (num < pick) r = 1;
        else r = 0;
        scores.push_back(r);
        return r;
    }
};
`;

export const cppVersionControlStruct = `
struct VersionControl {
    int bad;
    int callCount = 0;
    vector<int> history;
    vector<int> scores;
    VersionControl() {}
    VersionControl(int b): bad(b) {}
    bool isBadVersion(int version) {
        callCount++;
        history.push_back(version);
        bool r = version >= bad;
        scores.push_back(r ? 1 : 0);
        return r;
    }
};
`;

export const cppArrayReaderStruct = `
struct ArrayReader {
    vector<int> arr;
    int callCount = 0;
    ArrayReader() {}
    ArrayReader(const vector<int>& a): arr(a) {}
    int get(int index) {
        callCount++;
        if (index < 0 || index >= (int)arr.size()) return 2147483647;
        return arr[index];
    }
};
`;

export const cppMountainArrayStruct = `
struct MountainArray {
    vector<int> arr;
    int callCount = 0;
    MountainArray() {}
    MountainArray(const vector<int>& a): arr(a) {}
    int get(int index) {
        callCount++;
        return arr[index];
    }
    int length() { return (int)arr.size(); }
};
`;

export const cppRelationStruct = `
struct Relation {
    vector<vector<int>> graph;
    int callCount = 0;
    Relation() {}
    Relation(const vector<vector<int>>& g): graph(g) {}
    bool knows(int a, int b) {
        callCount++;
        return graph[a][b] == 1;
    }
    int size() { return (int)graph.size(); }
};
`;

export function cppJudgeStruct(kind: string): string {
    switch (kind) {
        case 'guess-word': return cppMasterStruct;
        case 'guess-number': return cppGuessGameStruct;
        case 'first-bad': return cppVersionControlStruct;
        case 'array-reader': return cppArrayReaderStruct;
        case 'mountain-array': return cppMountainArrayStruct;
        case 'celebrity': return cppRelationStruct;
        default: throw new Error(`Unknown interactive kind: ${kind}`);
    }
}

function cppJudgeSetup(tc: any, idx: number, interactive: InteractiveConfig): { decls: string; call: string; counter: string; history: string } {
    const kind = interactive.kind;
    const secretField = interactive.secretField;
    const arrStr = (field: string) => {
        const raw = tc[field];
        if (Array.isArray(raw)) { try { return JSON.stringify(raw); } catch { return '[]'; } }
        return String(raw ?? '[]');
    };
    if (kind === 'guess-number') {
        return {
            decls: `int __n${idx} = ${tc['n']};\nGuessGame __g${idx}(${tc[secretField]});`,
            call: `sol.__FN__(__n${idx}, __g${idx})`,
            counter: `__g${idx}.callCount`,
            history: `for (size_t __k${idx} = 0; __k${idx} < __g${idx}.history.size(); __k${idx}++) {\n            cout << "guess #" << (__k${idx}+1) << ": " << __g${idx}.history[__k${idx}] << " -> " << __g${idx}.scores[__k${idx}] << "\\n";\n        }`,
        };
    }
    if (kind === 'first-bad') {
        return {
            decls: `int __n${idx} = ${tc['n']};\nVersionControl __vc${idx}(${tc[secretField]});`,
            call: `sol.__FN__(__n${idx}, __vc${idx})`,
            counter: `__vc${idx}.callCount`,
            history: `for (size_t __k${idx} = 0; __k${idx} < __vc${idx}.history.size(); __k${idx}++) {\n            cout << "check #" << (__k${idx}+1) << ": " << __vc${idx}.history[__k${idx}] << " -> " << (__vc${idx}.scores[__k${idx}] ? "true" : "false") << "\\n";\n        }`,
        };
    }
    if (kind === 'array-reader') {
        return {
            decls: `ArrayReader __r${idx}(to_int_array(${cppEscapeStringLiteral(arrStr(secretField))}));\nint __tgt${idx} = ${tc['target']};`,
            call: `sol.__FN__(__r${idx}, __tgt${idx})`,
            counter: `__r${idx}.callCount`,
            history: ``,
        };
    }
    if (kind === 'mountain-array') {
        return {
            decls: `MountainArray __mt${idx}(to_int_array(${cppEscapeStringLiteral(arrStr(secretField))}));\nint __tgt${idx} = ${tc['target']};`,
            call: `sol.__FN__(__tgt${idx}, __mt${idx})`,
            counter: `__mt${idx}.callCount`,
            history: ``,
        };
    }
    if (kind === 'celebrity') {
        return {
            decls: `Relation __rel${idx}(to_int_array_2d(${cppEscapeStringLiteral(arrStr(secretField))}));\nint __n${idx} = __rel${idx}.size();`,
            call: `sol.__FN__(__n${idx}, __rel${idx})`,
            counter: `__rel${idx}.callCount`,
            history: ``,
        };
    }
    throw new Error(`Unknown interactive kind: ${kind}`);
}

export function generateCppJudgeRunner(functionName: string, testCases: any[], interactive: InteractiveConfig): string {
    const calls = testCases
        .map((tc, caseIndex) => {
            const budget = interactiveBudget(interactive, tc);
            const setup = cppJudgeSetup(tc, caseIndex, interactive);
            const call = setup.call.replace('__FN__', functionName);
            const hist = setup.history ? `\n        ${setup.history}` : '';
            return `{
        ${setup.decls.split('\n').join('\n        ')}
        auto __t0 = std::chrono::high_resolution_clock::now();
        int __res${caseIndex} = 0;
        bool __ok${caseIndex} = true;
        try { __res${caseIndex} = ${call}; } catch (const std::exception& __e) { __ok${caseIndex} = false; cout << "ERROR: " << __e.what() << "\\n"; } catch (...) { __ok${caseIndex} = false; cout << "ERROR: unknown\\n"; }
        auto __t1 = std::chrono::high_resolution_clock::now();
        cout << ":::TIME:::" << std::chrono::duration_cast<std::chrono::nanoseconds>(__t1 - __t0).count() << "\\n";${hist}
        int __calls${caseIndex} = ${setup.counter};
        cout << "api calls: " << __calls${caseIndex} << " (budget ${budget})" << "\\n";
        string __tr${caseIndex} = (!__ok${caseIndex}) ? "error" : ((__calls${caseIndex} > ${budget}) ? ("over-budget:" + to_string(__calls${caseIndex})) : ("" + to_string(__res${caseIndex})));
        cout << ":::RESULT:::" << __tr${caseIndex} << "\\n";
        cout << "---\\n" << flush;
    }`;
        })
        .join('\n    ');

    const crashHandlerCode = `
#include <signal.h>
#include <cstdlib>
#if __has_include(<execinfo.h>)
#include <execinfo.h>
#include <unistd.h>
#define COJUDGE_HAS_BACKTRACE 1
#endif
#include <iostream>
#include <chrono>

static void crash_handler(int sig) {
    std::cerr << "Crash: signal " << sig << std::endl;
#ifdef COJUDGE_HAS_BACKTRACE
    void* array[16];
    size_t size = backtrace(array, 16);
    backtrace_symbols_fd(array, size, STDERR_FILENO);
#endif
    _exit(1);
}
`;
    const interactiveHelpers = cppHelperMethods.replace(
        '#include "Solution.cpp"',
        `${cppJudgeStruct(interactive.kind)}\n#include "Solution.cpp"`
    );

    return `${crashHandlerCode}
${interactiveHelpers}
int main() {
    signal(SIGSEGV, crash_handler);
    signal(SIGFPE, crash_handler);
    signal(SIGABRT, crash_handler);
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    cout << unitbuf;
    try {
    Solution sol;
    ${calls}
    } catch (const std::exception &e) {
        std::cerr << "Unhandled exception: " << e.what() << std::endl;
        throw;
    }
    return 0;
}
`;
}
