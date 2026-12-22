"use client";

import * as React from "react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Separator } from "../ui/separator";
import { ScrollArea } from "../ui/scroll-area";
import { LayoutDashboard, GitCompare, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { useSimStore } from "../../store/simStore";

const navigation = [
  { name: "Simulator", href: "#", icon: LayoutDashboard, page: "simulator" },
  { name: "Compare", href: "#", icon: GitCompare, page: "compare" },
  { name: "Learn", href: "#", icon: BookOpen, page: "learn" },
] as const;

export function Sidebar() {
  const { sidebarOpen, setSidebarOpen, setView } = useSimStore();
  
  return (
    <aside
      className={cn(
        "fixed left-0 top-0 z-40 h-screen border-r bg-card transition-all duration-300 flex flex-col",
        sidebarOpen ? "w-64" : "w-16"
      )}
    >
      <div className="flex h-16 items-center justify-between border-b px-4">
        {sidebarOpen && (
          <h1 className="text-xl font-bold text-foreground">DeadlockLab</h1>
        )}
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="h-8 w-8"
          aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
        >
          {sidebarOpen ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </Button>
      </div>

      <nav className="flex-1 overflow-y-auto p-4 space-y-1">
        {navigation.map((item) => (
          <NavItem key={item.page} item={item} sidebarOpen={sidebarOpen} />
        ))}
      </nav>

      <div className="border-t p-4">
        <div className={cn("text-xs text-muted-foreground", !sidebarOpen && "hidden")}>
          CSC203 Operating Systems
        </div>
      </div>
    </aside>
  );
}

interface NavItemProps {
  item: typeof navigation[number];
  sidebarOpen: boolean;
}

function NavItem({ item, sidebarOpen }: NavItemProps) {
  const { setView } = useSimStore();

  return (
    <button
      onClick={() => setView(item.page)}
      className={cn(
        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        "hover:bg-accent hover:text-accent-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !sidebarOpen && "justify-center"
      )}
      title={sidebarOpen ? undefined : item.name}
    >
      <item.icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
      {sidebarOpen && <span>{item.name}</span>}
    </button>
  );
}