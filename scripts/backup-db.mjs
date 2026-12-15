import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const backupDir = path.join(process.cwd(), ".backups");
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const sqlitePath = path.join(process.cwd(), ".data", "loyalty.db");

if (fs.existsSync(sqlitePath)) {
  const raw = fs.readFileSync(sqlitePath);
  const gz = zlib.gzipSync(raw);
  const outPath = path.join(backupDir, `loyalty-sqlite-${stamp}.db.gz`);
  fs.writeFileSync(outPath, gz);
  console.log(`SQLite backup written: ${outPath} (${gz.length} bytes compressed)`);
} else {
  console.log("No local SQLite database at .data/loyalty.db — skipping local file backup.");
}
