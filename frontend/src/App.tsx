import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './layouts/AppShell';
import {
  BusinessPage,
  DiagnosticsPage,
  MissingPage,
  RelationshipsPage,
  StatisticsPage,
  TemporalPage,
} from './pages/AnalyticsPages';
import { DatasetsPage } from './pages/DatasetsPage';
import {
  AnomaliesPage,
  ConsistencyPage,
  ContractsPage,
  DriftPage,
  QualityPage,
} from './pages/DataTrustPages';
import { DecisionStudioPage, DecisionTrustPage } from './pages/DecisionPages';
import { ExplorerPage } from './pages/ExplorerPage';
import { OverviewPage } from './pages/OverviewPage';
import { ExplainabilityPage, ForecastingPage, MLStudioPage } from './pages/PredictivePages';
import { AIAnalystPage, BenchmarkPage, DocsPage, ProjectsPage, ReportsPage } from './pages/ResourcesPages';
import { useWorkspace, WorkspaceProvider } from './stores/workspace';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

const PageRouter: React.FC = () => {
  const { page } = useWorkspace();

  switch (page) {
    case 'overview':
      return <OverviewPage />;
    case 'projects':
      return <ProjectsPage />;
    case 'datasets':
      return <DatasetsPage />;
    case 'explorer':
      return <ExplorerPage />;
    case 'quality':
      return <QualityPage />;
    case 'contracts':
      return <ContractsPage />;
    case 'consistency':
      return <ConsistencyPage />;
    case 'anomalies':
      return <AnomaliesPage />;
    case 'drift':
      return <DriftPage />;
    case 'statistics':
      return <StatisticsPage />;
    case 'missing':
      return <MissingPage />;
    case 'relationships':
      return <RelationshipsPage />;
    case 'temporal':
      return <TemporalPage />;
    case 'business':
      return <BusinessPage />;
    case 'diagnostics':
      return <DiagnosticsPage />;
    case 'ml_studio':
      return <MLStudioPage />;
    case 'forecasting':
      return <ForecastingPage />;
    case 'explainability':
      return <ExplainabilityPage />;
    case 'decision_studio':
      return <DecisionStudioPage />;
    case 'decision_trust':
      return <DecisionTrustPage />;
    case 'ai_analyst':
      return <AIAnalystPage />;
    case 'reports':
      return <ReportsPage />;
    case 'benchmark':
      return <BenchmarkPage />;
    case 'docs':
      return <DocsPage />;
    default:
      return <OverviewPage />;
  }
};

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceProvider>
        <AppShell>
          <PageRouter />
        </AppShell>
      </WorkspaceProvider>
    </QueryClientProvider>
  );
}

export default App;
