/**
 * What Varis does for the reader, one row each, with hairlines between rows.
 * A quiet section between two with mock-ups, on both pages.
 */
export function HandledList({ items }: { items: { title: string; line: string }[] }) {
  return (
    <dl className="mt-10 max-w-[48rem] border-t border-line">
      {items.map((item) => (
        <div
          key={item.title}
          className="grid gap-1 border-b border-line py-5 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-6"
        >
          <dt className="site-title">{item.title}</dt>
          <dd className="site-body">{item.line}</dd>
        </div>
      ))}
    </dl>
  );
}
