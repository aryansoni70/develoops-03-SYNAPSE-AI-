"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { EmployeeRole } from "@sto/shared";

export interface ClientEmployee {
  id: string;
  name: string;
  role: EmployeeRole;
  locationId: string | null;
  locationName: string | null;
  email: string | null;
}

const SessionContext = createContext<ClientEmployee | null>(null);

/** The signed-in employee, loaded by `(app)/layout.tsx` on the server. */
export function SessionProvider({ employee, children }: { employee: ClientEmployee; children: ReactNode }) {
  return <SessionContext.Provider value={employee}>{children}</SessionContext.Provider>;
}

export function useEmployee(): ClientEmployee {
  const employee = useContext(SessionContext);
  if (!employee) throw new Error("useEmployee outside SessionProvider");
  return employee;
}

export const ROLE_LABEL: Record<EmployeeRole, string> = {
  manager: "Operations manager",
  purchasing: "Purchasing",
  warehouse_supervisor: "Warehouse supervisor",
  driver: "Driver",
  shop_staff: "Shop staff",
};

export const canUseWorkspace = (role: EmployeeRole) => role === "manager" || role === "purchasing";
