export default function WorkspaceLoading() {
  return (
    <div className="flex flex-col gap-gutter-xl" aria-busy="true" aria-live="polite">
      <div className="flex flex-col gap-gutter-sm">
        <div className="diq-skeleton h-7 w-72" />
        <div className="diq-skeleton h-4 w-96 max-w-full" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-xl">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="diq-card flex flex-col gap-gutter-md">
            <div className="diq-skeleton h-4 w-32" />
            <div className="diq-skeleton h-8 w-24" />
            <div className="diq-skeleton h-3 w-40" />
          </div>
        ))}
      </div>
      <div className="diq-card flex flex-col gap-gutter-md">
        <div className="diq-skeleton h-5 w-56" />
        <div className="diq-skeleton h-64 w-full" />
      </div>
      <span className="sr-only">Loading analytical workspace</span>
    </div>
  );
}
