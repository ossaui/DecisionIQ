import { ProjectsPage } from '@/features/resources/ResourcesPages';

import { RequireAuth } from '@/providers/auth';

export default function Page() {
  return <RequireAuth><ProjectsPage /></RequireAuth>;
}
