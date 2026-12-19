import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  BookOpen,
  Bot,
  ChartLine,
  Cpu,
  KeyRound,
  LayoutDashboard,
  ListTodo,
  ScrollText,
  Sprout,
  Users,
} from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** A permission, "master" for the master admin, or "self" for everyone. */
  permission: string;
}

/** Every page in the workspace, in sidebar order. */
export const navigation: { label: string; items: NavItem[] }[] = [
  {
    label: "Insights",
    items: [
      { to: "/", label: "Overview", icon: LayoutDashboard, permission: "self" },
      { to: "/traffic", label: "Traffic", icon: ChartLine, permission: "reports.read" },
      { to: "/growth", label: "Growth", icon: Sprout, permission: "reports.read" },
    ],
  },
  {
    label: "Operations",
    items: [
      { to: "/trading", label: "Trading", icon: ArrowLeftRight, permission: "dashboard.access" },
      { to: "/agents", label: "Agents", icon: Bot, permission: "dashboard.access" },
      { to: "/usage", label: "AI usage", icon: Cpu, permission: "dashboard.access" },
      { to: "/waitlist", label: "Waitlist", icon: ListTodo, permission: "dashboard.access" },
    ],
  },
  {
    label: "Settings",
    items: [
      { to: "/team", label: "Team", icon: Users, permission: "master" },
      { to: "/audit", label: "Audit log", icon: ScrollText, permission: "master" },
      { to: "/data", label: "How we count", icon: BookOpen, permission: "reports.read" },
      { to: "/security", label: "Password", icon: KeyRound, permission: "self" },
    ],
  },
];

/** Old addresses, kept working after pages were merged. */
export const movedPages: Record<string, string> = {
  "/funnel": "/growth",
  "/retention": "/growth",
  "/campaigns": "/growth",
  "/users": "/agents",
  "/connections": "/agents",
  "/trades": "/trading",
  "/coverage": "/data",
  "/accounts": "/team",
};

export function pageTitle(path: string) {
  return (
    navigation.flatMap((section) => section.items).find((item) => item.to === path)
      ?.label ?? "Workspace"
  );
}
