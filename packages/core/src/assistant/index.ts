// The assistant: a built-in engine for common requests, an OpenAI-compatible
// local model for the rest (optionally with web search), and an executor that
// carries the resulting tool calls out through the core. Reading, saving and
// the network are passed in, so it runs on Node and in the single-page app.
export * from "./engine";
export * from "./execute";
export * from "./model";
export * from "./net";
export * from "./prompt";
export * from "./tools";
export * from "./web";
export * from "./plan";
export * from "./drafts";
export * from "./learn";
export * from "./fallback";
