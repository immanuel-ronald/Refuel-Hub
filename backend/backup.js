const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const target = process.argv[2];
if (!process.env.DATABASE_URL || !target) throw Error("Set DATABASE_URL and specify a new .dump filename");
const url = new URL(process.env.DATABASE_URL);
if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname.length < 2) throw Error("Invalid PostgreSQL URL");
const env = {
  ...process.env, PGHOST:url.hostname, PGPORT:url.port || "5432",
  PGDATABASE:decodeURIComponent(url.pathname.slice(1)), PGUSER:decodeURIComponent(url.username),
  PGPASSWORD:decodeURIComponent(url.password),
  PGSSLMODE:url.searchParams.get("sslmode") || process.env.PGSSLMODE ||
    (["127.0.0.1","localhost"].includes(url.hostname) ? "prefer" : "verify-full")
};
delete env.DATABASE_URL;
const bin = name => process.env.PG_BIN ? path.join(process.env.PG_BIN,name) : name;
const fd = fs.openSync(target, "wx", 0o600);
let result;
try {
  result = spawnSync(bin("pg_dump"),["--no-password","--format=custom","--no-owner","--no-acl"],{
    env, stdio:["ignore",fd,"inherit"], windowsHide:true
  });
} finally { fs.closeSync(fd); }
if (result.status !== 0 || spawnSync(bin("pg_restore"),["--list",path.resolve(target)],{env,windowsHide:true}).status !== 0)
  throw Error("Backup failed or archive is incomplete. Do not use it for recovery.");
console.log("Backup created and archive index verified");
