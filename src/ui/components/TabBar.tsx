import { motion } from "motion/react";

export type ShelfTab = "plugins" | "presets" | "library";

interface TabBarProps {
  activeTab: ShelfTab;
  onChange: (tab: ShelfTab) => void;
  counts: {
    plugins: number;
    presets: number;
    library: number;
  };
}

const TABS: Array<{ id: ShelfTab; label: string }> = [
  { id: "plugins", label: "Plugins & Skills" },
  { id: "presets", label: "Presets" },
  { id: "library", label: "Library" },
];

export function TabBar({ activeTab, onChange, counts }: TabBarProps) {
  return (
    <div className="ps-tabbar-wrap">
      <div className="ps-tabs" role="tablist" aria-label="Plugin Shelf sections">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`ps-tab${isActive ? " is-active" : ""}`}
              onClick={() => onChange(tab.id)}
            >
              {isActive && (
                <motion.div
                  layoutId="active-tab-pill"
                  className="ps-tab-pill"
                  transition={{ type: "spring", stiffness: 460, damping: 35 }}
                />
              )}
              <span className="ps-tab-label">
                <span>{tab.label}</span>
                <span className="ps-tab-count">{counts[tab.id]}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
