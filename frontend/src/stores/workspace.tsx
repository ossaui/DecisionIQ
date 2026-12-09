import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';
import { ContextDetail, DatasetItem, NavPage, ProjectItem } from '../types/decisioniq';

interface Toast {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface WorkspaceContextValue {
  page: NavPage;
  setPage: (p: NavPage) => void;
  projects: ProjectItem[];
  datasets: DatasetItem[];
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;
  activeDatasetId: string | null;
  setActiveDatasetId: (id: string | null) => void;
  activeDataset: DatasetItem | null;
  activeVersionId: string | null;
  setActiveVersionId: (id: string | null) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  globalSearch: string;
  setGlobalSearch: (s: string) => void;
  contextDetail: ContextDetail | null;
  setContextDetail: (d: ContextDetail | null) => void;
  contextOpen: boolean;
  setContextOpen: (open: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  toasts: Toast[];
  pushToast: (type: Toast['type'], message: string) => void;
  refreshWorkspace: () => Promise<void>;
  analysisBusy: boolean;
  setAnalysisBusy: (b: boolean) => void;
  onboardingOpen: boolean;
  setOnboardingOpen: (b: boolean) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [page, setPageState] = useState<NavPage>(() => (localStorage.getItem('diq_page') as NavPage) || 'overview');
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string>('proj_default');
  const [activeDatasetId, setActiveDatasetIdState] = useState<string | null>(() => localStorage.getItem('diq_dataset_id'));
  const [activeDataset, setActiveDataset] = useState<DatasetItem | null>(null);
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('diq_theme') === 'dark' ? 'dark' : 'light'));
  const [globalSearch, setGlobalSearch] = useState('');
  const [contextDetail, setContextDetail] = useState<ContextDetail | null>(null);
  const [contextOpen, setContextOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(() => !localStorage.getItem('diq_onboarded'));

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('diq_theme', theme);
  }, [theme]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const setPage = useCallback((p: NavPage) => {
    setPageState(p);
    localStorage.setItem('diq_page', p);
  }, []);

  const setActiveDatasetId = useCallback((id: string | null) => {
    setActiveDatasetIdState(id);
    if (id) localStorage.setItem('diq_dataset_id', id);
    else localStorage.removeItem('diq_dataset_id');
  }, []);

  const pushToast = useCallback((type: Toast['type'], message: string) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const [projList, dsList] = await Promise.all([api.listProjects(), api.listDatasets()]);
      setProjects(projList);
      setDatasets(dsList);
      const currentId = activeDatasetId && dsList.some((d) => d.id === activeDatasetId) ? activeDatasetId : dsList[0]?.id || null;
      if (currentId !== activeDatasetId) setActiveDatasetId(currentId);
      if (currentId) {
        const detail = await api.getDataset(currentId);
        setActiveDataset(detail);
        setActiveVersionId(detail.active_version_id || null);
      } else {
        setActiveDataset(null);
        setActiveVersionId(null);
      }
    } catch (err: any) {
      pushToast('error', `Workspace sync error: ${err.message}`);
    }
  }, [activeDatasetId, pushToast, setActiveDatasetId]);

  useEffect(() => {
    refreshWorkspace();
  }, [refreshWorkspace]);

  useEffect(() => {
    if (!activeDatasetId) {
      setActiveDataset(null);
      return;
    }
    api
      .getDataset(activeDatasetId)
      .then((detail) => {
        setActiveDataset(detail);
        setActiveVersionId(detail.active_version_id || null);
      })
      .catch(() => setActiveDataset(null));
  }, [activeDatasetId]);

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));

  return (
    <WorkspaceContext.Provider
      value={{
        page,
        setPage,
        projects,
        datasets,
        activeProjectId,
        setActiveProjectId,
        activeDatasetId,
        setActiveDatasetId,
        activeDataset,
        activeVersionId,
        setActiveVersionId,
        theme,
        toggleTheme,
        globalSearch,
        setGlobalSearch,
        contextDetail,
        setContextDetail,
        contextOpen,
        setContextOpen,
        commandOpen,
        setCommandOpen,
        toasts,
        pushToast,
        refreshWorkspace,
        analysisBusy,
        setAnalysisBusy,
        onboardingOpen,
        setOnboardingOpen,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = () => {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
};
