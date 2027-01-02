import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export type RunningPostgres = AsyncDisposable & { url: string };

/** Starts an empty PostgreSQL on a private socket. `PG_BIN` names the programs when they are not under /usr/lib/postgresql. */
export async function startPostgres(): Promise<RunningPostgres> {
  const bin = process.env["PG_BIN"] ?? (await postgresBin());
  const dir = await mkdtemp(path.join(os.tmpdir(), "pg-"));
  const data = path.join(dir, "data");
  try {
    execFileSync(path.join(bin, "initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-sync"], { stdio: "ignore", timeout: 60_000 });
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
  const postgres = spawn(path.join(bin, "postgres"), ["-D", data, "-k", dir, "-c", "listen_addresses=", "-c", "fsync=off"], { stdio: "ignore" });
  process.once("exit", () => postgres.kill("SIGKILL"));
  const stop = async (): Promise<void> => {
    if (postgres.exitCode === null) {
      postgres.kill("SIGINT");
      await once(postgres, "exit");
    }
    await rm(dir, { recursive: true, force: true });
  };
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      execFileSync(path.join(bin, "pg_isready"), ["-h", dir, "-U", "postgres"], { stdio: "ignore" });
      return { url: `postgres://postgres@/postgres?host=${encodeURIComponent(dir)}`, [Symbol.asyncDispose]: stop };
    } catch {
      await delay(100);
    }
  }
  await stop();
  throw new Error("PostgreSQL did not start");
}

async function postgresBin(): Promise<string> {
  const versions = (await readdir("/usr/lib/postgresql")).sort((a, b) => Number(b) - Number(a));
  return path.join("/usr/lib/postgresql", versions[0]!, "bin");
}
