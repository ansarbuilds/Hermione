import { createRootRoute, createRoute, createRouter, Outlet, redirect, useLoaderData, useRouter, useSearch } from "@tanstack/react-router";
import { AppShellView } from "@/views/app-shell-view";
import { NavigationSignal } from "./shims/navigation";
import Link from "./shims/link";
import { lazy, Suspense, useEffect, useSyncExternalStore, type ComponentType } from "react";
import { cachedWorkspace, lastOpenedWorkspace, listBackups, listWorkspaces, loadWorkspace, readAssistantConfig, readPageVersions, readProfile, readRevision, rememberOpened, subscribeData } from "./data";
import { modelsView } from "./models";
import { planStatus } from "./shims/plan-actions";
import type { SettingsData } from "@/views/settings-view";
import { DesktopFrame } from "@/components/desktop-frame";
import { CaptureForm } from "@/components/capture-form";
import { TodayPanel } from "@/components/today-panel";
import { currentMember, localDay, todayFor } from "@hermione/core";
import { useDueReminders } from "./reminders";
import { useSpotlight } from "./spotlight";
import { useIosExtensions } from "./ios-sync";
import { inTauri, tauriCommands } from "@hermione/core/tauri";
import { settingsSections } from "@hermione/core/assistant";

// Pages ported so far. Everything else under a workspace shows a note and a
// link back; later B8 slices move the rest over.

// Each page's code loads when it is first opened; the shell loads up front.
type WorkspaceProps = { workspace: import("@hermione/domain").Workspace };
const BoardView = lazy(() => import("@/views/board-view").then((m) => ({ default: m.BoardView })));
const IssuesView = lazy(() => import("@/views/issues-view").then((m) => ({ default: m.IssuesView })));
const NewIssueView = lazy(() => import("@/views/new-issue-view").then((m) => ({ default: m.NewIssueView })));
const IssueView = lazy(() => import("@/views/issue-view").then((m) => ({ default: m.IssueView })));
const EditIssueView = lazy(() => import("@/views/edit-issue-view").then((m) => ({ default: m.EditIssueView })));
const EpicsView = lazy(() => import("@/views/epics-view").then((m) => ({ default: m.EpicsView })));
const SprintsView = lazy(() => import("@/views/sprints-view").then((m) => ({ default: m.SprintsView })));
const SprintReportView = lazy(() => import("@/views/sprint-report-view").then((m) => ({ default: m.SprintReportView })));
const RoadmapView = lazy(() => import("@/views/roadmap-view").then((m) => ({ default: m.RoadmapView })));
const ReleasesView = lazy(() => import("@/views/releases-view").then((m) => ({ default: m.ReleasesView })));
const InboxView = lazy(() => import("@/views/inbox-view").then((m) => ({ default: m.InboxView })));
const GoalsView = lazy(() => import("@/views/goals-view").then((m) => ({ default: m.GoalsView })));
const PortfolioView = lazy(() => import("@/views/portfolio-view").then((m) => ({ default: m.PortfolioView })));
const MyDayView = lazy(() => import("@/views/my-day-view").then((m) => ({ default: m.MyDayView })));
const WorkloadView = lazy(() => import("@/views/workload-view").then((m) => ({ default: m.WorkloadView })));
const ReportsView = lazy(() => import("@/views/reports-view").then((m) => ({ default: m.ReportsView })));
const CalendarView = lazy(() => import("@/views/calendar-view").then((m) => ({ default: m.CalendarView })));
const TriageView = lazy(() => import("@/views/triage-view").then((m) => ({ default: m.TriageView })));
const HomeView = lazy(() => import("@/views/home-view").then((m) => ({ default: m.HomeView })));
const PagesView = lazy(() => import("@/views/pages-view").then((m) => ({ default: m.PagesView })));
const WikiPageView = lazy(() => import("@/views/wiki-page-view").then((m) => ({ default: m.WikiPageView })));
const EditPageView = lazy(() => import("@/views/edit-page-view").then((m) => ({ default: m.EditPageView })));
const ComparePagesView = lazy(() => import("@/views/compare-pages-view").then((m) => ({ default: m.ComparePagesView })));
const NewPageView = lazy(() => import("@/views/new-page-view").then((m) => ({ default: m.NewPageView })));
const WelcomeView = lazy(() => import("@/views/welcome-view").then((m) => ({ default: m.WelcomeView })));
const NewProjectView = lazy(() => import("@/views/new-project-view").then((m) => ({ default: m.NewProjectView })));
const SettingsView = lazy(() => import("@/views/settings-view").then((m) => ({ default: m.SettingsView })));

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

function Root() {
  useDueReminders();
  useSpotlight();
  useIosExtensions();
  return (
    <>
      <DesktopFrame />
      <Outlet />
    </>
  );
}

const rootRoute = createRootRoute({
  component: Root,
  notFoundComponent: NotFound,
  errorComponent: PageError,
});

/** The current workspace: the page cache, kept fresh by commit() (src/data.ts). */
function useWorkspace() {
  const loaded = useLoaderData({ from: "/w/$workspace" }).workspace;
  const cached = useSyncExternalStore(subscribeData, () => cachedWorkspace(loaded.slug));
  return cached ?? loaded;
}

/** Where the app opens (as /app does in apps/web): first-run setup, the project used last, or a new one. */
async function openApp(): Promise<never> {
  if (!(await readProfile())) throw redirect({ to: "/welcome" });
  const slug = await lastOpenedWorkspace();
  if (slug) throw redirect({ to: "/w/$workspace", params: { workspace: slug } });
  throw redirect({ to: "/new" });
}

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", loader: openApp });
const appRoute = createRoute({ getParentRoute: () => rootRoute, path: "/app", loader: openApp });

// Quick capture (Shift-Cmd-Space opens it in a small window). After saving it
// goes to /capture/done, which the desktop app catches to close the window.
const captureRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/capture",
  loader: async () => {
    const [workspaces, last] = await Promise.all([listWorkspaces(), lastOpenedWorkspace()]);
    return { workspaces, initial: last ?? workspaces[0]?.slug ?? "" };
  },
  component: function Capture() {
    const { workspaces, initial } = captureRoute.useLoaderData();
    return (
      <main className="capture">
        <CaptureForm workspaces={workspaces} initial={initial} />
      </main>
    );
  },
});

// The menu bar window (C3), opened from the Mac's menu bar icon.
const todayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/today",
  loader: async () => {
    const slug = (await lastOpenedWorkspace()) ?? (await listWorkspaces())[0]?.slug;
    const workspace = slug ? await loadWorkspace(slug) : null;
    if (!workspace) return null;
    const day = localDay();
    const items = todayFor(workspace, currentMember(workspace)?.user.id ?? null, day).map(({ issue, why }) => ({
      key: issue.key,
      summary: issue.summary,
      type: issue.type,
      priority: issue.priority,
      tone: why,
      note: why === "late" ? `due ${issue.dueOn}` : why === "today" ? "today" : why === "doing" ? "in progress" : issue.dueOn ? `due ${issue.dueOn}` : "",
    }));
    return { slug: workspace.slug, project: workspace.project.name, items };
  },
  component: function Today() {
    const data = todayRoute.useLoaderData();
    const router = useRouter();
    useEffect(() => {
      const refresh = () => void router.invalidate();
      window.addEventListener("hermione:today", refresh);
      window.addEventListener("focus", refresh);
      return () => {
        window.removeEventListener("hermione:today", refresh);
        window.removeEventListener("focus", refresh);
      };
    }, [router]);
    if (!data) return <main className="today-page"><p className="muted">Create a project first.</p></main>;
    return (
      <main className="today-page">
        <TodayPanel {...data} onAdded={() => void router.invalidate()} />
      </main>
    );
  },
});

const captureDoneRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/capture/done",
  component: function CaptureDone() {
    return (
      <main className="capture capture-done">
        <p>Saved to the backlog.</p>
        <a href="/capture" className="button button-sm">
          Capture another
        </a>
      </main>
    );
  },
});

const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/welcome",
  loader: async () => ({ profile: await readProfile() }),
  component: function Welcome() {
    return (
      <Suspense fallback={null}>
        <WelcomeView profile={welcomeRoute.useLoaderData().profile} />
      </Suspense>
    );
  },
});

const newProjectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/new",
  loader: async () => ({ workspaces: await listWorkspaces() }),
  component: function NewProject() {
    return (
      <Suspense fallback={null}>
        <NewProjectView workspaces={newProjectRoute.useLoaderData().workspaces} />
      </Suspense>
    );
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
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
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

/** A page that only needs the workspace. */
function simpleRoute<P extends string>(path: P, View: ComponentType<WorkspaceProps>) {
  return createRoute({
    getParentRoute: () => workspaceRoute,
    path,
    component: () => <View workspace={useWorkspace()} />,
  });
}

const homeRoute = simpleRoute("/", HomeView);
const pagesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "pages",
  validateSearch: (search: Record<string, unknown>) => ({ label: text(search.label) }),
  component: function Pages() {
    const { label } = pagesRoute.useSearch();
    return <PagesView workspace={useWorkspace()} canSave label={label} />;
  },
});
const issuesRoute = simpleRoute("issues", IssuesView);
const newIssueRoute = simpleRoute("issues/new", NewIssueView);
/** The backlog lives on the board now; old links land there. */
const backlogRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "backlog",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/w/$workspace/board", params: { workspace: params.workspace }, search: { peek: undefined }, replace: true });
  },
});
const epicsRoute = simpleRoute("epics", EpicsView);
const sprintsRoute = simpleRoute("sprints", SprintsView);
const roadmapRoute = simpleRoute("roadmap", RoadmapView);
const calendarRoute = simpleRoute("calendar", CalendarView);
const reportsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "reports",
  validateSearch: (search: Record<string, unknown>) => ({ range: text(search.range) }),
  component: function Reports() {
    const { range } = reportsRoute.useSearch();
    return <ReportsView workspace={useWorkspace()} range={range} />;
  },
});
const workloadRoute = simpleRoute("workload", WorkloadView);
const myDayRoute = simpleRoute("my-day", MyDayView);
const goalsRoute = simpleRoute("goals", GoalsView);
const portfolioRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "portfolio",
  loader: async () => ({ projects: (await Promise.all((await listWorkspaces()).map((item) => loadWorkspace(item.slug)))).filter((item): item is WorkspaceProps["workspace"] => Boolean(item)) }),
  component: function Portfolio() {
    return <PortfolioView workspace={useWorkspace()} projects={portfolioRoute.useLoaderData().projects} />;
  },
});
const releasesRoute = simpleRoute("releases", ReleasesView);
const inboxRoute = simpleRoute("inbox", InboxView);
const triageRoute = simpleRoute("triage", TriageView);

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

const sprintReportRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "sprints/$id",
  component: function SprintReport() {
    const { id } = sprintReportRoute.useParams();
    return <SprintReportView workspace={useWorkspace()} sprintId={id} />;
  },
});

const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined);

/** A wiki page's saved versions, oldest first ([] when the page doesn't exist). */
async function pageVersions(slug: string, pageSlug: string) {
  const workspace = cachedWorkspace(slug) ?? (await loadWorkspace(slug));
  const page = workspace?.pages.find((item) => item.slug === pageSlug);
  return page ? readPageVersions(slug, page.id) : [];
}

const newPageRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "pages/new",
  validateSearch: (search: Record<string, unknown>) => ({ parent: text(search.parent), template: text(search.template) }),
  component: function NewPage() {
    const { parent, template } = newPageRoute.useSearch();
    return <NewPageView workspace={useWorkspace()} parent={parent} templateId={template} />;
  },
});

const wikiPageRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "pages/$slug",
  validateSearch: (search: Record<string, unknown>) => ({ version: text(search.version) }),
  loader: async ({ params }) => ({ versions: await pageVersions(params.workspace, params.slug) }),
  component: function WikiPage() {
    const { slug } = wikiPageRoute.useParams();
    const { version } = wikiPageRoute.useSearch();
    const { versions } = wikiPageRoute.useLoaderData();
    return <WikiPageView workspace={useWorkspace()} pageSlug={slug} version={version} versions={versions} />;
  },
});

const editPageRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "pages/$slug/edit",
  component: function EditPage() {
    const { slug } = editPageRoute.useParams();
    return <EditPageView workspace={useWorkspace()} pageSlug={slug} />;
  },
});

const comparePagesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "pages/$slug/compare",
  validateSearch: (search: Record<string, unknown>) => ({ from: text(search.from), to: text(search.to) }),
  loader: async ({ params }) => ({ versions: await pageVersions(params.workspace, params.slug) }),
  component: function ComparePages() {
    const { slug } = comparePagesRoute.useParams();
    const query = comparePagesRoute.useSearch();
    const { versions } = comparePagesRoute.useLoaderData();
    return <ComparePagesView workspace={useWorkspace()} pageSlug={slug} query={query} versions={versions} />;
  },
});


const settingsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "settings",
  validateSearch: (search: Record<string, unknown>) => ({ section: settingsSections.includes(text(search.section) ?? "") ? text(search.section) : undefined }),
  loaderDeps: ({ search }) => ({ section: search.section ?? "you" }),
  loader: async ({ deps }): Promise<SettingsData> => {
    const desktop = inTauri();
    const data: SettingsData = { dataDir: desktop ? await tauriCommands.dataFolder().catch(() => "") : "", desktop, version: null, llama: null };
    if (deps.section === "you") data.profile = await readProfile();
    if (deps.section === "plan" || deps.section === "assistant") data.plan = await planStatus();
    if (deps.section === "about" && desktop) {
      const system = await tauriCommands.systemInfo();
      Object.assign(data, { version: system.version, llama: system.runtimeVersion ?? null });
    }
    if (deps.section === "assistant") data.assistant = { config: await readAssistantConfig(), models: await modelsView() };
    if (deps.section === "data") data.backups = await listBackups();
    return data;
  },
  component: function Settings() {
    const { section } = settingsRoute.useSearch();
    const data = settingsRoute.useLoaderData();
    return <SettingsView workspace={useWorkspace()} section={section ?? "you"} data={data} />;
  },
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
          <p>Every page inside a project is; the remaining ones move over in the next steps.</p>
          <Link className="button" href={`/w/${workspace.slug}/board`}>
            Go to the board
          </Link>
        </div>
      </section>
    );
  },
});

const routeTree = rootRoute.addChildren([indexRoute, appRoute, captureRoute, captureDoneRoute,
    todayRoute, welcomeRoute, newProjectRoute, workspaceRoute.addChildren([
    homeRoute,
    boardRoute,
    issuesRoute,
    newIssueRoute,
    issueRoute,
    editIssueRoute,
    backlogRoute,
    epicsRoute,
    sprintsRoute,
    sprintReportRoute,
    roadmapRoute,
    calendarRoute,
    reportsRoute,
    workloadRoute,
    myDayRoute,
    portfolioRoute,
    goalsRoute,
    releasesRoute,
    inboxRoute,
    triageRoute,
    pagesRoute,
    newPageRoute,
    wikiPageRoute,
    editPageRoute,
    comparePagesRoute,
    settingsRoute,
    notYetRoute,
  ])]);

export const router = createRouter({ routeTree, defaultPreload: false, defaultErrorComponent: PageError, defaultNotFoundComponent: NotFound });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
