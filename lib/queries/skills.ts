import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type ActionResult,
  approveSkillLinksAction,
  declineSkillLinksAction,
  deprecateSkillAction,
  disconnectSkillRepositoryAction,
  skillDetailAction,
  skillsOverviewAction,
} from "@/app/a/(users)/skills/actions";

// /a/skills reads through server actions rather than the browser client:
// repository names, the GitHub identity, and the seller's figures aren't
// readable through RLS (lib/skills/dashboard/dashboard.ts).

const ONE_MINUTE = 60 * 1000;

export const skillsOverviewQueryKey = ["skills", "overview"] as const;
export const skillDetailQueryKey = (skillId: string) =>
  ["skills", "detail", skillId] as const;

export function useSkillsOverview() {
  return useQuery({
    queryKey: skillsOverviewQueryKey,
    queryFn: () => skillsOverviewAction(),
    staleTime: ONE_MINUTE,
  });
}

export function useSkillDetail(skillId: string) {
  return useQuery({
    queryKey: skillDetailQueryKey(skillId),
    queryFn: () => skillDetailAction(skillId),
    staleTime: ONE_MINUTE,
  });
}

/**
 * Wraps an action that returns { ok, error }: a refusal becomes a thrown
 * Error for onError, and every success refreshes everything under "skills",
 * since one change can show on both pages.
 */
function useSkillsMutation<T>(action: (input: T) => Promise<ActionResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      const result = await action(input);
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["skills"] }),
  });
}

export const useApproveSkillLinks = () =>
  useSkillsMutation(approveSkillLinksAction);
export const useDeclineSkillLinks = () =>
  useSkillsMutation(declineSkillLinksAction);
export const useDisconnectSkillRepository = () =>
  useSkillsMutation(disconnectSkillRepositoryAction);
export const useDeprecateSkill = () => useSkillsMutation(deprecateSkillAction);
