import { createRootRoute, createRoute, createRouter, Outlet, redirect, useLoaderData, useSearch } from "@tanstack/react-router";
import { AppShellView } from "@/views/app-shell-view";
import { BacklogView } from "@/views/backlog-view";
import { BoardView } from "@/views/board-view";
import { EditIssueView } from "@/views/edit-issue-view";
import { IssueView } from "@/views/issue-view";
import { IssuesView } from "@/views/issues-view";
import { NewIssueView } from "@/views/new-issue-view";
import { NavigationSignal } from "./shims/navigation";
import Link from "./shims/link";
import { useSyncExternalStore } from "react";
import { cachedWorkspace, lastOpenedWorkspace, listWorkspaces, loadWorkspace, readProfile, readRevision, rememberOpened, subscribeData } from "./data";

// Pages ported so far. Everything else under a workspace shows a note and a
// link back; later B8 slices move the rest over.

function NotFound() {
  return (
    <section className="page">
      <div className="empty-state">
        <strong>That page doesn't exist.</strong>
        <p>It may have been deleted or moved.</p>
        <Link className="button" href="/">
          Back to Hermione
        </Link>
      </div>
    </section>
  );
}

/** What a page shows when it throws: notFound() and redirect() from shared views, or a real error. */
function PageError({ error }: { error: unknown }) {
  if (error instanceof NavigationSignal) return error.href ? null : <NotFound />;
  return (
    <section className="page">
      <div className="empty-state">
        <strong>Something went wrong.</strong>
        <p>{error instanceof Error ? error.message : "This page couldn't be shown."}</p>
      </div>
    </section>
  );
}

const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: NotFound,
  errorComponent: PageError,
});

/** The current workspace: the page cache, kept fresh by commit() (src/data.ts). */
function useWorkspace() {
  const loaded = useLoaderData({ from: "/w/$workspace" }).workspace;
  const cached = useSyncExternalStore(subscribeData, () => cachedWorkspace(loaded.slug));
  return cached ?? loaded;
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  loader: async () => {
    const slug = await lastOpenedWorkspace();
    throw redirect({ to: "/w/$workspace/board", params: { workspace: slug ?? "hermione" }, search: { peek: undefined } });
  },
});

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspace",
  loader: async ({ params }) => {
    const [workspace, workspaces, revision, profile] = await Promise.all([
      loadWorkspace(params.workspace),
      listWorkspaces(),
      readRevision(),
      readProfile(),
    ]);
    if (!workspace) throw redirect({ to: "/" });
    if ((await lastOpenedWorkspace()) !== workspace.slug) await rememberOpened(workspace.slug).catch(() => {});
    return { workspace, workspaces, revision, role: profile?.role ?? "" };
  },
  errorComponent: PageError,
  component: function WorkspaceLayout() {
    const data = useLoaderData({ from: "/w/$workspace" });
    const workspace = useWorkspace();
    return (
      <AppShellView {...data} workspace={workspace} version={null}>
        <Outlet />
      </AppShellView>
    );
  },
});

const boardRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "board",
  validateSearch: (search: Record<string, unknown>) => ({ peek: typeof search.peek === "string" ? search.peek : undefined }),
  component: function Board() {
    const workspace = useWorkspace();
    const { peek } = useSearch({ from: "/w/$workspace/board" });
    return <BoardView workspace={workspace} canSave peek={peek} />;
  },
});

const issuesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "issues",
  component: () => <IssuesView workspace={useWorkspace()} />,
});

const newIssueRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "issues/new",
  component: () => <NewIssueView workspace={useWorkspace()} />,
});

const issueRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "issues/$key",
  component: function Issue() {
    const { key } = issueRoute.useParams();
    return <IssueView workspace={useWorkspace()} issueKey={key} />;
  },
});

const editIssueRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "issues/$key/edit",
  component: function EditIssue() {
    const { key } = editIssueRoute.useParams();
    return <EditIssueView workspace={useWorkspace()} issueKey={key} />;
  },
});

const backlogRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "backlog",
  component: () => <BacklogView workspace={useWorkspace()} />,
});

const notYetRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "$",
  component: function NotYet() {
    const workspace = useWorkspace();
    return (
      <section className="page">
        <div className="empty-state">
          <strong>This page isn't in the new app yet.</strong>
          <p>The board, backlog and issues are. The rest of Hermione moves over in the next steps.</p>
          <Link className="button" href={`/w/${workspace.slug}/board`}>
            Go to the board
          </Link>
        </div>
      </section>
    );
  },
});

const routeTree = rootRoute.addChildren([indexRoute, workspaceRoute.addChildren([boardRoute, issuesRoute, newIssueRoute, issueRoute, editIssueRoute, backlogRoute, notYetRoute])]);

export const router = createRouter({ routeTree, defaultPreload: false, defaultErrorComponent: PageError, defaultNotFoundComponent: NotFound });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
