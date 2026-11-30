import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type Device,
  listDevicesAction,
  revokeDeviceAction,
} from "@/app/a/(sidebar)/settings/actions";

export type { Device };

export const devicesQueryKey = ["devices"] as const;

/** Machines signed in to the CLI. Fetched when the Devices pane opens. */
export function useDevices(enabled: boolean) {
  return useQuery({
    queryKey: devicesQueryKey,
    queryFn: async () => {
      const result = await listDevicesAction();
      if (!result.ok) throw new Error(result.error);
      return result.devices;
    },
    enabled,
    // A new varis login can land at any time from a terminal, so refetch each
    // time the pane opens rather than trusting a cached list.
    staleTime: 0,
  });
}

export function useRevokeDevice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (deviceId: string) => {
      const result = await revokeDeviceAction(deviceId);
      if (result.error) throw new Error(result.error);
      return deviceId;
    },
    onSuccess: (deviceId) => {
      queryClient.setQueryData(
        devicesQueryKey,
        (prev: Device[] | undefined) => prev?.filter((d) => d.id !== deviceId),
      );
    },
  });
}
