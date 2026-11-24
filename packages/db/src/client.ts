import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;

export function createDatabase(url: string) {
  const client = postgres(url, { max: 5, connect_timeout: 5 });
  return { client, db: drizzle(client, { schema }) };
}

const globalForDb = globalThis as unknown as { hermioneDb?: Database };

export function getDb(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!globalForDb.hermioneDb) {
    globalForDb.hermioneDb = createDatabase(url).db;
  }
  return globalForDb.hermioneDb;
}
