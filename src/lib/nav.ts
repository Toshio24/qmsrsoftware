import {
  Boxes,
  CalendarRange,
  ClipboardList,
  Download,
  FileStack,
  FolderKanban,
  GitBranch,
  Handshake,
  Home,
  LayoutTemplate,
  ScrollText,
  Target,
  Users as UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { ItemType, UserRole } from "@/generated/prisma/enums";
import { AUDIT_ROLES } from "@/lib/domain/roles";
import { DESIGN_CONTROL_TYPES, RISK_MANAGEMENT_TYPES, itemTypeRegistry } from "@/lib/domain/itemTypes";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  roles?: UserRole[];
  /** Other addresses that belong to this entry. */
  also?: string[];
};

export type NavSection = {
  title: string;
  /** Collapsed until opened or until one of its pages is active. */
  collapsible?: boolean;
  items: NavItem[];
};

const toNav = (types: ItemType[]): NavItem[] =>
  types.map((type) => {
    const config = itemTypeRegistry.find((c) => c.type === type)!;
    return { label: config.pluralLabel, href: `/items/${config.slug}`, icon: config.icon };
  });

const scoped = new Set([...DESIGN_CONTROL_TYPES, ...RISK_MANAGEMENT_TYPES]);

export const navSections: NavSection[] = [
  {
    title: "",
    items: [
      { label: "Home", href: "/dashboard", icon: Home },
      { label: "Design Development File", href: "/design-file", icon: FolderKanban },
      { label: "All documents", href: "/documents", icon: FileStack },
      { label: "Vendors", href: "/vendors", icon: Handshake },
      { label: "Timeline", href: "/timeline", icon: CalendarRange },
    ],
  },
  {
    title: "Traceability",
    items: [
      {
        label: "Records",
        href: "/items/user-needs",
        icon: ClipboardList,
        also: toNav([...DESIGN_CONTROL_TYPES, ...RISK_MANAGEMENT_TYPES]).map((i) => i.href),
      },
      { label: "Trace matrix", href: "/matrix", icon: GitBranch },
      { label: "Coverage gaps", href: "/matrix/gaps", icon: Target },
    ],
  },
  {
    title: "Quality operations",
    collapsible: true,
    items: toNav(itemTypeRegistry.map((c) => c.type).filter((t) => !scoped.has(t))),
  },
  {
    title: "Administration",
    collapsible: true,
    items: [
      { label: "Products", href: "/admin/products", icon: Boxes, roles: [UserRole.ADMIN, UserRole.QA] },
      { label: "Templates", href: "/templates", icon: LayoutTemplate, roles: [UserRole.ADMIN, UserRole.QA] },
      { label: "Users", href: "/admin/users", icon: UsersIcon, roles: [UserRole.ADMIN] },
      { label: "Audit log", href: "/audit-log", icon: ScrollText, roles: AUDIT_ROLES },
      { label: "Exports", href: "/exports", icon: Download },
    ],
  },
];
