"use client";

import { Loader2 } from "lucide-react";
import {
  type Device,
  useDevices,
  useRevokeDevice,
} from "@/lib/queries/devices";
import { Button } from "../button";
import { DataTable, type DataTableColumn } from "../data-table";
import { PaneHeading } from "./pane-heading";

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Machines signed in to the CLI as this user, each revocable. */
export function DevicesPane() {
  const { data: devices, isPending, isError } = useDevices(true);
  const revoke = useRevokeDevice();

  const columns: DataTableColumn<Device>[] = [
    {
      key: "name",
      header: "Device name",
      width: "2fr",
      render: (device) => (
        <p className="truncate text-sm text-fg">{device.device_name}</p>
      ),
    },
    {
      key: "added",
      header: "Added",
      render: (device) => (
        <p className="text-sm text-fg">{formatDate(device.created_at)}</p>
      ),
    },
    {
      key: "last-used",
      header: "Last used",
      render: (device) => (
        <p className="text-sm text-fg">
          {device.last_used_at ? formatDate(device.last_used_at) : "Never"}
        </p>
      ),
    },
    {
      key: "revoke",
      header: "",
      width: "6rem",
      align: "right",
      render: (device) => {
        const revoking = revoke.isPending && revoke.variables === device.id;
        return (
          <Button
            variant="ghost"
            onClick={() => revoke.mutate(device.id)}
            disabled={revoking}
            className="py-0.5! px-2! text-red-500 hover:bg-red-500/10"
          >
            {revoking && <Loader2 className="h-4 w-4 animate-spin" />}
            Revoke
          </Button>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col">
      <PaneHeading
        title="Devices"
        description="Machines signed in to the Varis CLI as you. Revoke any one you no longer use or don't recognise."
      />

      <div className="mt-6">
        {isPending
          ? <p className="text-sm text-fg/60">Loading…</p>
          : isError
          ? (
            <p className="text-sm text-red-500">
              Couldn&apos;t load your devices. Close and reopen settings to try
              again.
            </p>
          )
          : (
            <DataTable
              columns={columns}
              rows={devices}
              rowKey={(device) => device.id}
              divider={false}
              emptyState={
                <p className="rounded-2xl bg-fg/5 px-4 py-6 text-center text-sm text-fg/60">
                  No machines are signed in. Run varis login in a terminal to
                  sign one in.
                </p>
              }
            />
          )}
        {revoke.isError && (
          <p className="mt-3 text-xs text-red-500">{revoke.error.message}</p>
        )}
      </div>
    </div>
  );
}
