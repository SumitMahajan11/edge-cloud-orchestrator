import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";

globalThis.React = React;

const { mockUseAuth, mockUseCircuitBreakers } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(),
  mockUseCircuitBreakers: vi.fn(),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: mockUseAuth,
}));

vi.mock("@/hooks/useCircuitBreakers", () => ({
  useCircuitBreakers: mockUseCircuitBreakers,
}));

vi.mock("@/hooks/useMetrics", () => ({
  useSystemMetrics: () => ({ data: undefined, error: null }),
}));

vi.mock("@/hooks/useNodes", () => ({
  useNodes: () => ({ data: [], error: null }),
}));

vi.mock("@/hooks/useMLMetrics", () => ({
  useMLMetrics: () => ({
    drift: null,
    driftHistory: [],
    model: null,
    stats: null,
    retrainStatus: null,
    isLoading: false,
    triggerRetrain: vi.fn(),
    isRetraining: false,
  }),
}));

vi.mock("@/hooks/useCarbonMetrics", () => ({
  useCarbonMetrics: () => ({
    regions: [],
    savings: null,
    policy: null,
    isLoading: false,
    carbonWeight: 0.5,
    setCarbonWeight: vi.fn(),
    isUpdating: false,
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("@/components/charts/WorldMap", () => ({
  WorldMap: () => React.createElement("div", null, "WorldMap"),
}));

vi.mock("recharts", () => {
  const Stub = ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", null, children);
  return {
    AreaChart: Stub,
    Area: Stub,
    XAxis: Stub,
    YAxis: Stub,
    CartesianGrid: Stub,
    Tooltip: Stub,
    ResponsiveContainer: Stub,
    BarChart: Stub,
    Bar: Stub,
    Cell: Stub,
    LineChart: Stub,
    Line: Stub,
    PieChart: Stub,
    Pie: Stub,
  };
});

vi.mock("@/components/ui/tabs", () => {
  const Passthrough = ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", null, children);
  return {
    Tabs: Passthrough,
    TabsList: Passthrough,
    TabsTrigger: Passthrough,
    TabsContent: Passthrough,
  };
});

import MonitoringPage from "../page";

describe("MonitoringPage VIEWER circuit-breakers guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseCircuitBreakers.mockReturnValue({
      data: [],
      isLoading: false,
      resetBreaker: vi.fn(),
      isResetting: false,
    });
  });

  it("does not enable /v2/circuit-breakers fetch and shows 'Requires higher role' for VIEWER", () => {
    mockUseAuth.mockReturnValue({
      user: { id: "u-1", email: "viewer@example.com", name: "Viewer", role: "viewer" },
    });

    const html = renderToStaticMarkup(React.createElement(MonitoringPage));

    expect(mockUseCircuitBreakers).toHaveBeenCalledWith({ enabled: false });
    expect(html).toContain("Requires higher role");
  });

  it("enables /v2/circuit-breakers fetch and hides 'Requires higher role' for ADMIN", () => {
    mockUseAuth.mockReturnValue({
      user: { id: "u-2", email: "admin@example.com", name: "Admin", role: "admin" },
    });

    const html = renderToStaticMarkup(React.createElement(MonitoringPage));

    expect(mockUseCircuitBreakers).toHaveBeenCalledWith({ enabled: true });
    expect(html).not.toContain("Requires higher role");
  });
});
