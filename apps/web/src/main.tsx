import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, Navigate, RouterProvider } from '@tanstack/react-router';
import type { FeedFilters, NewsTab } from '@newsroom/shared';
import 'vazirmatn/Vazirmatn-Variable-font-face.css';
import '@xyflow/react/dist/style.css';
import './styles.css';
import './news.css';
import { Newsroom } from './shell';
import { SiteArticle, SiteHome } from './site';
import { newsSection } from './site-api';

export interface WorkspaceSearch extends FeedFilters {
  view?: NewsTab;
  report?: string;
  event?: string;
  draft?: string;
  reference?: string;
  publisher?: string;
  policy?: string;
}

const root = createRootRoute();
const index = createRoute({ getParentRoute: () => root, path: '/adminpanel', component: () => <Navigate to="/adminpanel/$module" params={{ module: 'news' }} replace /> });
const keys = ['view', 'report', 'event', 'draft', 'source', 'kind', 'section', 'q', 'region', 'language', 'period', 'group', 'flag', 'reference', 'publisher', 'policy'] as const;
export const workspaceRoute = createRoute({
  getParentRoute: () => root, path: '/adminpanel/$module',
  validateSearch: (input: Record<string, unknown>): WorkspaceSearch =>
    Object.fromEntries(keys.flatMap(key => typeof input[key] === 'string' && input[key] ? [[key, input[key]]] : [])),
  component: function Workspace() {
    const { module } = workspaceRoute.useParams();
    const search = workspaceRoute.useSearch();
    const navigate = workspaceRoute.useNavigate();
    React.useEffect(() => { document.title = 'صفحه کنترل اخبار'; }, []);
    return <Newsroom module={module} search={search} go={(target, next, replace = false) => {
      void navigate({ to: '/adminpanel/$module', params: { module: target }, search: next, replace });
    }} />;
  },
});

const siteRoute = createRoute({
  getParentRoute: () => root, path: '/',
  validateSearch: (input: Record<string, unknown>): { category?: string } => typeof input.category === 'string' ? { category: input.category } : {},
  component: function Site() { return <SiteHome category={siteRoute.useSearch().category} />; },
});
const articleRoute = createRoute({
  getParentRoute: () => root, path: '/$section/$slug',
  component: function Article() {
    const { section, slug } = articleRoute.useParams();
    return section === newsSection ? <SiteArticle id={slug.split('-').pop()!} /> : <Navigate to="/" search={{}} replace />;
  },
});

const router = createRouter({ routeTree: root.addChildren([index, siteRoute, articleRoute, workspaceRoute]), defaultPreload: 'intent' });
declare module '@tanstack/react-router' { interface Register { router: typeof router } }

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } } });
createRoot(document.getElementById('root')!).render(<React.StrictMode><QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider></React.StrictMode>);
