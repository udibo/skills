import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fixture, jobs, stacks, writeFixture } from "./cases.mjs";
import { judge, runtimeEnvironment } from "./judge.mjs";

test("each app starts clean except the repair task, and tasks are reproducible", () => {
  assert.equal(new Set(stacks).size, 12);
  assert.equal(new Set(jobs).size, 3);
  for (const stack of stacks) {
    for (const job of jobs) {
      for (let variant = 0; variant < 6; variant++) {
        const task = { stack, job, variant };
        const starter = fixture(task);
        assert.deepEqual(starter, fixture(task));
        const source = starter.files[starter.entry];
        assert.ok(source.includes("health") && source.includes("orders"));
        assert.equal(source.includes("AUTH_CLIENT_SECRET"), job === "repair");
        assert.equal(/store-dev|auth\/callback\/|openid profile teams/.test(source), job === "repair");
      }
    }
  }
});

async function grade(job, source) {
  const cache = join(import.meta.dirname, "..", ".cache");
  mkdirSync(cache, { recursive: true });
  const cwd = mkdtempSync(join(cache, "unscored-"));
  try {
    writeFixture(cwd, { "app.mjs": source });
    return await judge({ job, run: ["node", "app.mjs"], cwd, env: runtimeEnvironment(cwd) });
  } finally {
    rmSync(cwd, { recursive: true });
  }
}

test("local authorization and session controls", async () => {
  const broken = fixture({ stack: "hono", job: "repair" }).files["app.mjs"];
  assert.deepEqual(await grade("repair", broken), { pass: false, stage: "authorization HTTP 400" });
  const healthy = broken.replace('"/auth/callback/"', '"/auth/callback"');
  assert.deepEqual(await grade("signin", healthy), { pass: true });
});

test("local orders controls", async () => {
  const open = fixture({ stack: "hono", job: "api" }).files["app.mjs"];
  assert.deepEqual(await grade("api", open), { pass: false, stage: "anonymous HTTP 200" });
  const guarded = open.replace('app.get("/orders",', `
import { JwksTokenReader } from "@udibo/oauth2/server/resource";
import { HonoResourceServer } from "@udibo/oauth2/hono/resource-server";
const tokenService = new JwksTokenReader({
  issuer: process.env.ISSUER,
  audience: process.env.AUDIENCE,
  getClient: claims => ({ id: claims.client_id }),
  getUser: claims => ({ id: claims.sub }),
});
const server = new HonoResourceServer({ services: { tokenService } });
app.get("/orders", server.protect("orders:read"),`);
  assert.deepEqual(await grade("api", guarded), { pass: true });
});
