import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  handleStateAction,
  setOwnerSlugAction,
} from "@/app/a/(users)/_components/handle-actions";

export const handleQueryKey = ["workspace", "handle"] as const;

/** The workspace handle, a suggestion, and the user's GitHub username. */
export function useHandle() {
  return useQuery({
    queryKey: handleQueryKey,
    queryFn: () => handleStateAction(),
  });
}

/** Saves the handle; a refusal becomes an Error with the message to show. */
export function useSetHandle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (slug: string) => {
      const result = await setOwnerSlugAction(slug);
      if (!result.ok) throw new Error(result.error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: handleQueryKey });
      queryClient.invalidateQueries({ queryKey: ["skills"] });
    },
  });
}
