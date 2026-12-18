/**
 * Starter programs for stdio ("mode": "stdio") problems, by language. Shared
 * by the server (editor templates) and the CLI (`cojudge init`).
 */
export const STDIO_STARTER_CODE = {
    java: `import java.util.*;
import java.io.*;

public class Main {
    public static void main(String[] args) throws IOException {
        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
        PrintWriter out = new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out)));
        // your code goes here
        out.flush();
    }
}`,
    python: `import sys
input = sys.stdin.readline

def main():
    # your code goes here
    pass

main()
`,
    cpp: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // your code goes here
    return 0;
}`,
    csharp: `using System;
using System.IO;

class Program
{
    static void Main()
    {
        var reader = new StreamReader(Console.OpenStandardInput());
        var writer = new StreamWriter(Console.OpenStandardOutput());
        // your code goes here
        writer.Flush();
    }
}`,
    rust: `use std::io::{self, Read, Write};

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let mut it = input.split_ascii_whitespace();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());
    // your code goes here
    out.flush().unwrap();
}`,
    go: `package main

import (
    "bufio"
    "fmt"
    "os"
)

func main() {
    reader := bufio.NewReader(os.Stdin)
    writer := bufio.NewWriter(os.Stdout)
    defer writer.Flush()
    _ = reader
    fmt.Fprintln(writer)
}`,
    typescript: `import * as fs from "fs";

const data = fs.readFileSync(0, "utf8").split(/\\s+/).filter(Boolean);
let pos = 0;
const next = () => data[pos++];
// your code goes here
`,
    php: `<?php
$input = stream_get_contents(STDIN);
$tokens = preg_split('/\\s+/', trim($input));
// your code goes here
`,
};
