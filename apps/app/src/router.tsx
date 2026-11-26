import { createRootRoute, createRoute, createRouter, Outlet, redirect, useLoaderData, useSearch } from "@tanstack/react-router";
import { AppShellView } from "@/views/app-shell-view";
import { BoardView } from "@/views/board-view";
import Link from "./shims/link";
import { lastOpenedWorkspace, listWorkspaces, readProfile, readRevision, readWorkspace, rememberOpened } from "./data";

// Pages ported so far. Everything else under a workspace shows a note and a
// link back; later B8 slices move the rest over.

const rootRoute = createRootRoute({
  component: () => <Outlet />,
  notFoundComponent: () => (
    <main className="page">
      <h1>Not found</h1>
      <p>
        <Link href="/">Back to Hermione</Link>
      </p>
    </main>
  ),
});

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
      readWorkspace(params.workspace),
      listWorkspaces(),
      readRevision(),
      readProfile(),
    ]);
    if (!workspace) throw redirect({ to: "/" });
    if ((await lastOpenedWorkspace()) !== workspace.slug) await rememberOpened(workspace.slug).catch(() => {});
    return { workspace, workspaces, revision, role: profile?.role ?? "" };
  },
  component: function WorkspaceLayout() {
    const data = useLoaderData({ from: "/w/$workspace" });
    return (
      <AppShellView {...data} version={null}>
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
    const { workspace } = useLoaderData({ from: "/w/$workspace" });
    const { peek } = useSearch({ from: "/w/$workspace/board" });
    return <BoardView workspace={workspace} canSave peek={peek} />;
  },
});

const notYetRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "$",
  component: function NotYet() {
    const { workspace } = useLoaderData({ from: "/w/$workspace" });
    return (
      <section className="page">
        <div className="empty-state">
          <strong>This page isn't in the new app yet.</strong>
          <p>The board is. The rest of Hermione moves over in the next steps.</p>
          <Link className="button" href={`/w/${workspace.slug}/board`}>
            Go to the board
          </Link>
        </div>
      </section>
    );
  },
});

const routeTree = rootRoute.addChildren([indexRoute, workspaceRoute.addChildren([boardRoute, notYetRoute])]);

export const router = createRouter({ routeTree, defaultPreload: false });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
