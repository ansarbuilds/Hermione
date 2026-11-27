import type { Issue, Priority, Workspace } from "@hermione/domain";

/**
 * Suggestions for a new issue's labels, assignee and priority (D12), from the
 * project's own history: the issues most like it by words, and a few plain
 * signals in the text ("crash", "data loss"). Runs on this machine with no
 * model, so it works for everyone; the person applies each with one click.
 */
export type Triage = {
  labels: string[];
  assigneeId: string | null;
  priority: Priority | null;
  /** The issues the suggestions came from, most alike first. */
  basis: string[];
};

const stop = new Set("a an and are as at be but by for from has have in into is it its of on or so that the their then there this to was were when where which will with not no do does did can cant can't should would after before".split(" "));

export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => word.length > 2 && !stop.has(word)).map((word) => word.replace(/(ing|ed|es|s)$/, ""));
}

const urgent: [RegExp, Priority][] = [
  [/\b(data loss|lost (all|my|their) data|security|vulnerab|leak|outage|down for everyone|can'?t (log ?in|sign ?in)|crash(es|ed|ing)? on (launch|start))\b/i, "highest"],
  [/\b(crash(es|ed|ing)?|broken|fails?|failing|errors?|regression|blocker|blocking|can'?t|cannot|doesn'?t work|not working)\b/i, "high"],
  [/\b(typo|polish|nice to have|cosmetic|tweak|minor|copy change|someday)\b/i, "low"],
];

export function suggestTriage(workspace: Workspace, issue: Pick<Issue, "id" | "summary" | "description" | "labels" | "assigneeId" | "priority" | "type">): Triage {
  const mine = new Set(words(`${issue.summary} ${issue.summary} ${issue.description ?? ""}`));
  const empty: Triage = { labels: [], assigneeId: null, priority: null, basis: [] };
  if (!mine.size) return empty;
  // How rare each word is across the project, so "login" counts more than "page".
  const others = workspace.issues.filter((other) => other.id !== issue.id && !other.archived);
  const seen = new Map<string, number>();
  const bags = others.map((other) => {
    const bag = new Set(words(`${other.summary} ${other.summary} ${other.description ?? ""}`));
    for (const word of bag) seen.set(word, (seen.get(word) ?? 0) + 1);
    return { other, bag };
  });
  const weight = (word: string) => Math.log(1 + others.length / (1 + (seen.get(word) ?? 0)));
  const scored = bags
    .map(({ other, bag }) => {
      let score = 0;
      for (const word of mine) if (bag.has(word)) score += weight(word);
      return { other, score };
    })
    .filter((item) => item.score >= 1.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const tally = <T>(values: T[]) => {
    const counts = new Map<T, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  };
  const have = new Set(issue.labels.map((label) => label.toLowerCase()));
  // A label two of the alike issues share, or one the text names outright.
  const labelCounts = tally(scored.flatMap(({ other }) => other.labels));
  const known = new Set(others.flatMap((other) => other.labels));
  const labels = [
    ...labelCounts.filter(([, count]) => count >= 2 || (scored.length === 1 && count === 1)).map(([label]) => label),
    ...[...known].filter((label) => mine.has(words(label)[0] ?? "\0")),
  ].filter((label, at, all) => !have.has(label.toLowerCase()) && all.indexOf(label) === at).slice(0, 3);

  const people = tally(scored.map(({ other }) => other.assigneeId).filter((id): id is string => Boolean(id) && workspace.users.some((user) => user.id === id)));
  const assigneeId = !issue.assigneeId && people[0] && people[0][1] >= 2 ? people[0][0] : null;

  const text = `${issue.summary} ${issue.description ?? ""}`;
  const signal = urgent.find(([pattern]) => pattern.test(text))?.[1] ?? null;
  const priority = signal && signal !== issue.priority && (issue.priority === "medium" || (signal === "highest" && issue.priority !== "highest")) ? signal : null;

  return { labels, assigneeId, priority, basis: scored.map(({ other }) => other.key) };
}

/**
 * Issues whose summaries share the rarer words of `text` (C5): "Similar:
 * HER-12" while a new issue is typed. Needs two shared words, or one rare one
 * in a short summary.
 */
export function similarIssues<T extends { summary: string }>(text: string, items: T[], limit = 3): T[] {
  const mine = new Set(words(text));
  if (mine.size === 0) return [];
  const bags = items.map((item) => ({ item, bag: new Set(words(item.summary)) }));
  const seen = new Map<string, number>();
  for (const { bag } of bags) for (const word of bag) seen.set(word, (seen.get(word) ?? 0) + 1);
  return bags
    .map(({ item, bag }) => {
      let shared = 0;
      let score = 0;
      for (const word of mine) {
        if (!bag.has(word)) continue;
        shared += 1;
        score += Math.log(1 + items.length / (seen.get(word) ?? 1));
      }
      return { item, shared, score: score / Math.sqrt(bag.size + mine.size) };
    })
    .filter(({ shared, score }) => shared >= 2 || (shared === 1 && mine.size <= 2 && score > 0.9))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ item }) => item);
}
