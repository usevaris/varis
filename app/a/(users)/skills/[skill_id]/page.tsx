import { SkillDetailView } from "../_components/skill-detail-view";

export default async function SkillDetailPage({
  params,
}: {
  params: Promise<{ skill_id: string }>;
}) {
  const { skill_id } = await params;
  // Read on the client through tanstack query, as the service page does, so a
  // cached visit renders at once.
  return <SkillDetailView skillId={skill_id} />;
}
