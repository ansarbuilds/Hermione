/**
 * What to say when nothing could be done. A request the assistant understood
 * but can't carry out gets a straight answer and where to go instead; a
 * request it half understood says which half; only a request it truly
 * couldn't read gets "I'm not sure", with examples.
 */

export const capabilities = `Here's what I can do in this project:
- **Issues**: “Create a bug: checkout fails on Safari, high priority, for @priya”, “Move AB-5 to done”, “Push AB-5's deadline by a week”, “Make AB-7 a subtask of AB-1”, “Log 2h on AB-5”
- **Many at once**: “Move all bugs in review to done”, “Assign all unassigned bugs to me”, “Create 3 tasks: design, build, test”
- **Questions**: “What should I work on next?”, “Who's working on what?”, “What's blocked?”, “Tell me about AB-5”, “What's due this week?”
- **Sprints and releases**: “Plan the next sprint with 20 points”, “Set the sprint goal to ship sign-in”, “Create a release called 1.0”, “Write the retro”
- **Pages**: “Summarise this page”, “Add a section to How we work about code review”, “What do our docs say about deploys?”, “Turn this page into tasks”, “Write a spec for AB-1”
- **Clean up**: “Delete AB-7”, “Archive everything that's done”, “Clear the project and start fresh”, “Restore everything from the Trash”
- **The app**: “Switch to dark mode”, “Open reports”, “Open settings for automations”
After an answer: “same for AB-6”, “oops, I meant in progress”, “undo”.`;

const smallTalk: [RegExp, string][] = [
  [/^(thanks|thank you|thx|ty|cheers|great|perfect|awesome|nice|cool|ok|okay|got it|good|sounds good)[.! ]*$/i, "Glad to help. Anything else?"],
  [/^(never ?mind|nvm|forget it|no worries|stop)[.! ]*$/i, "No problem."],
  [/^(yes|yep|yeah|sure|do it|go ahead|confirm|ok do it|yes please)[.! ]*$/i, "There's nothing waiting for a yes right now. Tell me what to do."],
  [/^(no|nope|cancel|don'?t)[.! ]*$/i, "Okay, nothing changed."],
  [/^(who are you|what are you)\??$/i, "I'm Hermione's assistant. I work inside this project: issues, sprints, pages and settings. I run on this Mac."],
];

const elsewhere: [RegExp, string][] = [
  [/\b(e-?mail|slack|teams|sms|whatsapp|dm|message)\b.*\b(to|someone|them|him|her|team|@)\b|\bsend (an? )?(e-?mail|message|note)\b/i, "I can't send emails or messages. I can mention someone in a comment, and they'll see it in their inbox: “ping @sam on AB-5 about the logs”."],
  [/\b(invite|onboard)\b|\b(add|remove|kick)\b.*\b(people|person|member|teammate|user|someone|colleague)\b|\bnew (member|teammate|user)\b/i, "Adding and removing people is in **Settings → People**. Say “open settings for people” and I'll take you there."],
  [/\b(delete|remove|destroy)\b.*\b(the|this|my) (project|workspace)\b.*\b(itself|for good|permanently|entirely|completely)\b|\bdelete (the|this) (project|workspace) (itself|for good|permanently)\b/i, "I can clear everything out of the project (“clear the project”), which you can undo. To delete the project itself, use **Settings → Project → Delete this project**."],
  [/\bempty (the )?trash\b|\b(delete|purge) .*\b(for good|permanently|forever)\b/i, "I don't delete anything for good: deleted issues and pages stay in the Trash for 30 days. To empty it now, use **Settings → Trash** (“open the trash”)."],
  [/\b(export|import|backup|back up|csv|download (my|the) data)\b/i, "Exports, imports and backups are in **Settings → Your data** (“open settings for export”)."],
  [/\b(add|create|rename|delete|remove|change|reorder)\b.*\b(status|statuses|column|workflow)\b/i, "Statuses, which are the board's columns, are edited in **Settings → Workflow** (“open settings for workflow”). I can limit a column: “set a WIP limit of 3 on in progress”."],
  [/\b(automation|automate|automatically|whenever|every time|each time)\b/i, "Rules that run by themselves are set up in **Settings → Automations** (“open settings for automations”). I can make repeating issues: “every monday: weekly review”."],
  [/\b(custom field|new field|add a field)\b/i, "Custom fields are added in **Settings → Custom fields**."],
  [/\b(github|gitlab|pull request|\bpr\b|commit|deploy|ci|pipeline)\b/i, "I can't reach GitHub, deploys or CI from here; I only work with this project's issues, sprints and pages."],
  [/\b(calendar|meeting|schedule a call|zoom|google meet)\b/i, "I can't see or book calendars. I can set dates (“AB-5 is due friday”), open the calendar (“go to the calendar”), or start meeting notes (“create meeting notes”)."],
  [/\b(attach|attachment|upload|file)\b/i, "Add files on the issue itself: open it and drop them in. I can open it for you: “open AB-5”."],
];

const hints: [RegExp, string][] = [
  [/\b(break|split|divide)\b.*\binto\b.*\b(sub-?tasks?|tasks|pieces|parts|issues)\b/i, "Tell me the pieces and I'll make them: “break AB-1 into subtasks: design, build, test”."],
  [/^(can|could|may) (i|we)\b.*\b(delete|remove|clear|archive)\b/i, "Yes. Say it as a request (“delete AB-5”) and I'll show exactly what would go and wait for your OK. Deleted things stay in the Trash for 30 days, and Undo brings them back."],
  [/^what (happens|would happen) if\b.*\b(delete|clear|remove|archive)\b/i, "Deleted issues and pages go to the Trash for 30 days, and Undo under my answer brings them back at once. Archived issues are only hidden. I always ask before deleting."],
  [/^(should|shall) (i|we)\b/i, "That's your call, but I can help decide: “how's the sprint going?”, “what's blocked?”, or “tell me about AB-5”."],
  [/^how (do|can|would|should) (i|we)\b/i, ""],
  [/\bsave (this|the|that) (filter|search|view)\b/i, "Tell me the filter in words and a name: “save my open bugs as a view called My bugs”."],
  [/\b(it|this|that|them)\b/i, "Which issue? Name it (“AB-5”), or open it and ask again."],
];

/** The reply when no tool call came out of a request. `builtin` is true when no model is set up. */
export function notUnderstood(text: string, builtin: boolean): string {
  const trimmed = text.trim();
  if (/^(hi|hello|hey|yo|help|\?|what can you do|what do you do|how does this work|commands|options|menu)\b/i.test(trimmed) || /\bwhat (can|do) you (do|help with)\b|\bhow (do|can) i use you\b/i.test(trimmed)) {
    return capabilities;
  }
  for (const [pattern, reply] of smallTalk) if (pattern.test(trimmed)) return reply;
  for (const [pattern, reply] of elsewhere) if (pattern.test(trimmed)) return reply;
  for (const [pattern, reply] of hints) if (pattern.test(trimmed)) return reply || capabilities;
  const quoted = trimmed.length > 90 ? `${trimmed.slice(0, 90)}…` : trimmed;
  const tip = builtin
    ? "\n\nRight now I use the built-in engine, which knows set phrasings. For free-form requests, turn on **Hermione AI** in **Settings → Assistant** and I'll understand much more."
    : "";
  return `I'm not sure what to do with “${quoted}”. Try saying it the way you'd ask a teammate, with the issue key if there is one.${tip}\n\n${capabilities}`;
}

/** Part of a request ran and part didn't: say which part, so nothing is silently dropped. */
export function partlyUnderstood(missed: string[]): string {
  const list = missed.map((part) => `“${part.length > 70 ? `${part.slice(0, 70)}…` : part}”`).join(" and ");
  return `I didn't understand ${list}, so I left that part out. Say it another way and I'll do it.`;
}
