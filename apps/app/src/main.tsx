import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "./fonts.css";
import { startBridge } from "./bridge";
import { subscribeData } from "./data";
import { router } from "./router";

// After a change, the rest of the layout's data (project list, revision) loads again too.
subscribeData(() => void router.invalidate());

// Claude Code, Delta and other AI apps on this Mac reach Hermione through here (docs/guide/ai-apps.md).
startBridge();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
