export const localDatabaseUrl = "postgres://hermione:hermione@localhost:5432/hermione";

export function databaseUrl(): string {
  return process.env.DATABASE_URL || localDatabaseUrl;
}
