import { spawn } from "node:child_process";

const npm = process.env.npm_execpath;
if (!npm) {
  throw new Error("Run this check through npm.");
}

function run(script) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [npm, "run", script], {
      stdio: "inherit",
    });
    child.once("error", (error) => {
      console.error(`Failed to start npm run ${script}`, error);
      resolve(1);
    });
    child.once("close", (code) => resolve(code ?? 1));
  });
}

if (process.env.DEEPTUTOR_WEB_PARALLEL_UNIT_LINT === "1") {
  const lint = run("lint");
  const [unitStatus, lintStatus] = await Promise.all([run("test:unit"), lint]);
  process.exitCode = unitStatus || lintStatus;
} else {
  process.exitCode = (await run("test:unit")) || (await run("lint"));
}
