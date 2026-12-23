import { motion } from "motion/react";
import { ArrowDownToLine, ArrowUpFromLine, AlertCircle, Eye, Link2, Shield } from "lucide-react";
import type { PluginSummary } from "../../shared/types";
import { Switch } from "./Switch";

interface PluginCardProps {
  plugin: PluginSummary;
  enabled?: boolean;
  canToggle?: boolean;
  isInspected?: boolean;
  onToggle?: (next: boolean) => void;
  onInspect: () => void;
  onMove: () => void;
}

function plural(n: number, singular: string, pluralWord = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : pluralWord}`;
}

export function PluginCard({
  plugin,
  enabled = false,
  canToggle = false,
  isInspected = false,
  onToggle,
  onInspect,
  onMove,
}: PluginCardProps) {
  const { counts } = plugin;
  const chips: string[] = [];
  if (counts.skills > 0) chips.push(plural(counts.skills, "skill"));
  if (counts.agents > 0) chips.push(plural(counts.agents, "agent"));
  if (counts.rules > 0) chips.push(plural(counts.rules, "rule"));
  if (counts.hooks > 0) chips.push(plural(counts.hooks, "hook"));
  if (counts.mcpServers > 0) chips.push(plural(counts.mcpServers, "MCP", "MCP"));

  const isGlobal = plugin.location === "global";

  return (
    <motion.article
      layout="position"
      variants={{
        hidden: { opacity: 0, y: 6 },
        show: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.16, ease: [0.2, 0, 0, 1] },
        },
      }}
      className={`ps-card ps-card-interactive${isInspected ? " ps-card-selected" : ""}`}
      onClick={onInspect}
      role="button"
      tabIndex={0}
      aria-label={`Inspect ${plugin.displayName}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onInspect();
        }
      }}
    >
      <div className="ps-card-title-row">
        <div className="ps-card-title-group">
          <span className="ps-card-title" title={plugin.displayName}>
            {plugin.displayName}
          </span>
          {plugin.version && <span className="ps-card-version">v{plugin.version}</span>}
          {plugin.isSymlink && (
            <span
              title={
                plugin.isBrokenSymlink
                  ? `Broken symlink → ${plugin.symlinkTarget ?? "unknown"}`
                  : `Symlink → ${plugin.symlinkTarget ?? ""}`
              }
              style={{
                display: "inline-flex",
                color: plugin.isBrokenSymlink ? "var(--ps-danger-text)" : "var(--ps-text-tertiary)",
              }}
            >
              {plugin.isBrokenSymlink ? <AlertCircle size={13} /> : <Link2 size={13} />}
            </span>
          )}
        </div>

        {isGlobal ? (
          <span className="ps-badge ps-badge-info">Global</span>
        ) : (
          onToggle && (
            <Switch
              checked={enabled}
              disabled={!canToggle}
              label={`Toggle ${plugin.displayName}`}
              onChange={onToggle}
            />
          )
        )}
      </div>

      {plugin.description && <p className="ps-card-desc">{plugin.description}</p>}

      <div className="ps-card-footer">
        <div className="ps-chips">
          {chips.map((chip) => (
            <span key={chip} className="ps-chip">
              {chip}
            </span>
          ))}
          {plugin.isSelf && (
            <span className="ps-badge" title="Plugin Shelf cannot move or remove itself">
              <Shield size={11} /> This plugin
            </span>
          )}
          {!plugin.manifestValid && (
            <span className="ps-badge ps-badge-warning">Invalid manifest</span>
          )}
        </div>

        <div className="ps-row" style={{ gap: 2, flexWrap: "nowrap" }}>
          {!plugin.isSelf && (
            <button
              type="button"
              className="ps-icon-btn"
              title={isGlobal ? "Move to Shelf" : "Move to Global"}
              aria-label={
                isGlobal ? `Move ${plugin.displayName} to Shelf` : `Move ${plugin.displayName} to Global`
              }
              onClick={(e) => {
                e.stopPropagation();
                onMove();
              }}
            >
              {isGlobal ? <ArrowDownToLine size={13} /> : <ArrowUpFromLine size={13} />}
            </button>
          )}
          <span
            className="ps-icon-btn"
            aria-hidden="true"
            title="Inspect"
            style={{ width: 24, height: 24 }}
          >
            <Eye size={13} />
          </span>
        </div>
      </div>
    </motion.article>
  );
}
