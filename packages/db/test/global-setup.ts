import { fileURLToPath } from "node:url";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { TestProject } from "vitest/node";
import { runMigrations } from "../src/migrate.js";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

/** One real Postgres per test run, migrated with the same files production uses. */
export async function setup(project: TestProject) {
  container = await new PostgreSqlContainer("postgres:18-alpine").start();
  const url = container.getConnectionUri();
  await runMigrations(url, fileURLToPath(new URL("../migrations", import.meta.url)));
  project.provide("databaseUrl", url);
}

export async function teardown() {
  await container?.stop();
}
