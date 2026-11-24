const PROJECT_KEY = /^[A-Z][A-Z0-9]{1,9}$/;
const ISSUE_KEY = /^([A-Z][A-Z0-9]{1,9})-(\d+)$/;

export function formatIssueKey(projectKey: string, number: number): string {
  if (!PROJECT_KEY.test(projectKey)) {
    throw new Error(`Invalid project key: ${projectKey}`);
  }
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`Invalid issue number: ${number}`);
  }
  return `${projectKey}-${number}`;
}

export function parseIssueKey(value: string): { projectKey: string; number: number } | null {
  const match = ISSUE_KEY.exec(value.trim());
  if (!match) return null;
  return { projectKey: match[1], number: Number(match[2]) };
}
