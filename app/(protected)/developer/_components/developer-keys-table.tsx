"use client";

import {
  DataTable,
  type DataTableColumn,
} from "@/app/_shared/components/data-table";
import type { DeveloperKeyRow } from "@/lib/queries/developer";
import { profileQuery } from "@/lib/queries/identity";
import { Check, X } from "lucide-react";

const FULL_SCOPES = ["services:write", "transactions:read"];

function permissionsLabel(scopes: string[]): string {
  return FULL_SCOPES.every((scope) => scopes.includes(scope))
    ? "Full control"
    : scopes.join(", ");
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function useColumns(): DataTableColumn<DeveloperKeyRow>[] {
  const { data: profile } = profileQuery();

  return [
    {
      key: "name",
      header: "Name",
      render: (key) => (
        <p className="text-sm">
          {key.name}{"  "}
          <span className="ml-1">
            {key.revoked_at
              ? <X className="inline text-red-400" size={14} />
              : <Check className="inline text-emerald-500" size={14} />}
          </span>
        </p>
      ),
    },
    {
      key: "key",
      header: "Key",
      render: (key) => (
        <p className="text-sm text-fg">{key.display_prefix}…</p>
      ),
    },
    {
      key: "permissions",
      header: "Permissions",
      align: "left",
      render: (key) => (
        <p className="text-sm text-fg">{permissionsLabel(key.scopes)}</p>
      ),
    },
    {
      key: "created-by",
      header: "Created by",
      align: "left",
      render: (key) => (
        <p className="text-sm text-fg">
          {profile && key.created_by_user_id === profile.id
            ? `${profile.first_name} ${profile.last_name}`
            : "Unknown"}
        </p>
      ),
    },
    {
      key: "created-at",
      header: "Created at",
      align: "left",
      render: (key) => (
        <p className="text-sm text-fg">{formatDate(key.created_at)}</p>
      ),
    },
  ];
}

export function DeveloperKeysTable({ keys }: { keys: DeveloperKeyRow[] }) {
  const columns = useColumns();

  return (
    <DataTable
      className="mt-4"
      columns={columns}
      rows={keys}
      rowKey={(key) => key.id}
    />
  );
}
