export function PaneHeading(
  { title, description }: { title: string; description: string },
) {
  return (
    <div>
      <h2 className="text-lg font-medium text-fg">{title}</h2>
      <p className="mt-1 text-sm text-fg/60">{description}</p>
    </div>
  );
}
