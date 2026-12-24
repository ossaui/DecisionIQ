import { DatasetsPage } from '@/features/datasets/DatasetsPage';

import { RequireAuth } from '@/providers/auth';

export default function Page() {
  return <RequireAuth><DatasetsPage /></RequireAuth>;
}
