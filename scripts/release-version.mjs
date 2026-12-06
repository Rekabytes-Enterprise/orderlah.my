import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  "package.json",
  "packages/frontend/package.json",
  "packages/backend/package.json",
  "packages/shop/package.json",
  "packages/admin/package.json",
  "packages/db/package.json",
];
try {
  const args = process.argv.slice(2);
  if (args[0] !== "--check" || args.length > 2)
    throw new Error("Usage: release-version.mjs --check [vX.Y.Z]");
  const manifests = await Promise.all(
    files.map(async (file) => ({
      file,
      value: JSON.parse(await readFile(path.join(root, file), "utf8")),
    })),
  );
  const version = (args[1] ?? manifests[0].value.version).replace(/^v/, "");
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw new Error("Only stable semantic release tags are allowed.");
  for (const { file, value } of manifests)
    if (value.version !== version)
      throw new Error(file + " does not match " + version);
  const cargo = await readFile(path.join(root, "Cargo.toml"), "utf8");
  if (!cargo.includes('version = "' + version + '"'))
    throw new Error("Rust workspace version mismatch.");
  const lock = await readFile(path.join(root, "Cargo.lock"), "utf8");
  for (const name of ["orderlah-backend", "orderlah-db"]) {
    const entry = lock
      .split("[[package]]")
      .find((text) => text.includes('name = "' + name + '"'));
    if (!entry?.includes('version = "' + version + '"'))
      throw new Error(name + " lockfile version mismatch.");
  }
  console.log("Release versions synchronized at " + version + ".");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
