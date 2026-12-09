#!/usr/bin/env node
// Fails on any high/critical advisory in production dependencies that is not in
// security/audit-allowlist.json (or whose allowlist entry has expired).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const allow = JSON.parse(readFileSync(new URL("../security/audit-allowlist.json", import.meta.url), "utf8")).advisories;
const today = new Date().toISOString().slice(0, 10);
let raw;
try {
  raw = execFileSync("npm", ["audit", "--omit=dev", "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
} catch (e) {
  raw = e.stdout; // npm audit exits non-zero when it finds anything
}
const report = JSON.parse(raw);
const failures = [];
const accepted = new Set();
for (const [name, v] of Object.entries(report.vulnerabilities ?? {})) {
  for (const via of v.via) {
    if (typeof via !== "object" || !["high", "critical"].includes(via.severity)) continue;
    const id = via.url.split("/").pop();
    const entry = allow.find((a) => a.id === id);
    if (entry && entry.expires >= today) accepted.add(`${id} (${name}) until ${entry.expires}`);
    else failures.push(`${via.severity.toUpperCase()} ${id} in ${name}: ${via.title}${entry ? " [allowlist entry expired]" : ""}`);
  }
}
for (const a of accepted) console.log(`accepted: ${a}`);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("npm audit: no unaccepted high/critical advisories in production dependencies");
