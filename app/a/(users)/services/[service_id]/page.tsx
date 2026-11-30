import { ServiceDetailView } from "../_components/service-detail-view";

export default async function ServiceDetailPage({
  params,
}: {
  params: Promise<{ service_id: string }>;
}) {
  const { service_id } = await params;

  // No server-side fetch here on purpose: the client component below reads
  // through tanstack query, so a cached visit renders instantly instead of
  // waiting on a fresh SSR round-trip.
  return <ServiceDetailView serviceId={service_id} />;
}
