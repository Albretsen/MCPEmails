'use client';

import { createContext, useContext } from 'react';

// Independent of the public journey. Portals inherit the same decision.
export const DashboardDesign = createContext(false);
export function useAirDashboard() {
  return useContext(DashboardDesign);
}
