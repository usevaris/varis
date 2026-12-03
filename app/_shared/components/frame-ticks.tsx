/**
 * The website's frame marks: a short, darker tick at the top and bottom of
 * an element's left and right lines. Put it inside a positioned element with
 * `border-x`, such as the dashboard sidebar or the admin column.
 */
export function FrameTicks() {
  const tick = "pointer-events-none absolute w-px h-2.5 bg-tick";
  return (
    <>
      <span aria-hidden className={`${tick} top-0 -left-px`} />
      <span aria-hidden className={`${tick} top-0 -right-px`} />
      <span aria-hidden className={`${tick} bottom-0 -left-px`} />
      <span aria-hidden className={`${tick} bottom-0 -right-px`} />
    </>
  );
}
