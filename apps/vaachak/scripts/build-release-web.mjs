import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { validateReleaseEnvironment } from "./release-config.js";

process.env.VAACHAK_RELEASE = "1";
validateReleaseEnvironment(process.env);
const result = spawnSync(process.execPath, ["node_modules/expo/bin/cli", "export", "--platform", "web", "--clear"], {
  stdio: "inherit",
  env: process.env,
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
// Valid environment settings alone do not establish that Metro embedded them.
// This also protects the warm-cache development -> release sequence used in CI.
const bundles = path.join("dist", "_expo", "static", "js", "web");
const embedded = readdirSync(bundles)
  .filter((file) => file.endsWith(".js"))
  .some((file) => readFileSync(path.join(bundles, file), "utf8").includes(process.env.EXPO_PUBLIC_API_URL));
if (!embedded) throw new Error("Release bundle does not contain the configured API origin. Refusing to publish stale assets.");
