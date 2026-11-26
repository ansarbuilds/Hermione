import "server-only";
import { fetchNet, type AssistantIO, type AssistantNet } from "@hermione/core/assistant";
import { commit, commitAll } from "./commit";
import { readWorkspace } from "./local-store";

// Where the assistant reads, saves and reaches the network on the Node server.
// The single-page app swaps this file for apps/app/src/assistant.ts.

export const assistantIO: AssistantIO = { read: readWorkspace, commit, commitAll };
export const assistantNet: AssistantNet = fetchNet;
