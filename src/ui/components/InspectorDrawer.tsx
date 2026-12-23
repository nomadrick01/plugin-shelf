import { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  FileText,
  Link2,
  Server,
  Shield,
  Sparkles,
  Webhook,
  X,
} from "lucide-react";
import type { PluginInspection } from "../../shared/types";

interface InspectorDrawerProps {
  open: boolean;
  isWide: boolean;
  loading: boolean;
  inspection: PluginInspection | null;
  onClose: () => void;
  onMove: (pluginId: string, direction: "to_shelf" | "to_global") => void;
}

function InspectorContent({
  loading,
  inspection,
  onClose,
  onMove,
}: Omit<InspectorDrawerProps, "open" | "isWide">) {
  const plugin = inspection?.plugin;

  return (
    <>
      <div className="ps-inspector-header">
        <div style={{ minWidth: 0, flex: "1 1 auto" }}>
          <div className="ps-row" style={{ gap: 6 }}>
            <h2
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: "-0.01em",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {plugin ? plugin.displayName : "Loading..."}
            </h2>
            {plugin && (
              <span
                className={
                  plugin.location === "global" ? "ps-badge ps-badge-info" : "ps-badge"
                }
              >
                {plugin.location === "global" ? "Global" : "Shelf"}
              </span>
            )}
          </div>
          {plugin && (
            <div className="ps-card-version" style={{ marginTop: 2 }}>
              {plugin.id}
              {plugin.version ? ` · v${plugin.version}` : ""}
            </div>
          )}
        </div>
        <button
          type="button"
          className="ps-icon-btn"
          aria-label="Close inspector"
          title="Close"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      <div className="ps-inspector-body">
        {loading && !inspection && (
          <div style={{ color: "var(--ps-text-secondary)", fontSize: 12.5 }}>
            Inspecting plugin contents…
          </div>
        )}

        {inspection && plugin && (
          <>
            {plugin.description && (
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--ps-text-secondary)" }}>
                {plugin.description}
              </p>
            )}

            <div className="ps-panel" style={{ gap: 6 }}>
              <span className="ps-section-label">Location</span>
              <div className="ps-mono" style={{ color: "var(--ps-text-primary)" }}>
                {plugin.path}
              </div>
              {plugin.isSymlink && (
                <div className="ps-row" style={{ gap: 5, color: "var(--ps-text-secondary)", fontSize: 11.5 }}>
                  <Link2 size={12} />
                  <span className="ps-mono">{plugin.symlinkTarget ?? "unknown target"}</span>
                </div>
              )}
              {plugin.isSelf ? (
                <div className="ps-badge" style={{ alignSelf: "flex-start", marginTop: 2 }}>
                  <Shield size={11} /> Protected (this plugin)
                </div>
              ) : (
                <button
                  type="button"
                  className="ps-btn ps-btn-sm"
                  style={{ alignSelf: "flex-start", marginTop: 4 }}
                  onClick={() =>
                    onMove(
                      plugin.id,
                      plugin.location === "global" ? "to_shelf" : "to_global"
                    )
                  }
                >
                  {plugin.location === "global" ? (
                    <>
                      <ArrowDownToLine size={13} /> Move to Shelf
                    </>
                  ) : (
                    <>
                      <ArrowUpFromLine size={13} /> Move to Global
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Skills */}
            <div className="ps-inspector-section">
              <span className="ps-section-label">
                <Sparkles size={12} /> Skills ({inspection.skills.length})
              </span>
              {inspection.skills.length === 0 ? (
                <span style={{ fontSize: 12, color: "var(--ps-text-tertiary)" }}>None</span>
              ) : (
                inspection.skills.map((skill) => (
                  <div key={skill.path} className="ps-inspector-item">
                    <span className="ps-inspector-item-name">{skill.name}</span>
                    {skill.description && (
                      <span className="ps-inspector-item-desc">{skill.description}</span>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Agents */}
            <div className="ps-inspector-section">
              <span className="ps-section-label">
                <Bot size={12} /> Agents ({inspection.agents.length})
              </span>
              {inspection.agents.length === 0 ? (
                <span style={{ fontSize: 12, color: "var(--ps-text-tertiary)" }}>None</span>
              ) : (
                inspection.agents.map((agent) => (
                  <div key={agent.path} className="ps-inspector-item">
                    <span className="ps-inspector-item-name">{agent.name}</span>
                    {agent.description && (
                      <span className="ps-inspector-item-desc">{agent.description}</span>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Rules */}
            <div className="ps-inspector-section">
              <span className="ps-section-label">
                <FileText size={12} /> Rules ({inspection.rules.length})
              </span>
              {inspection.rules.length === 0 ? (
                <span style={{ fontSize: 12, color: "var(--ps-text-tertiary)" }}>None</span>
              ) : (
                inspection.rules.map((rule) => (
                  <div key={rule.path} className="ps-inspector-item">
                    <span className="ps-inspector-item-name ps-mono">{rule.name}</span>
                  </div>
                ))
              )}
            </div>

            {/* Hooks */}
            <div className="ps-inspector-section">
              <span className="ps-section-label">
                <Webhook size={12} /> Hooks ({inspection.hooks.length})
              </span>
              {inspection.hooks.length === 0 ? (
                <span style={{ fontSize: 12, color: "var(--ps-text-tertiary)" }}>None</span>
              ) : (
                inspection.hooks.map((hook) => (
                  <div key={hook.event} className="ps-inspector-item">
                    <div className="ps-row-between">
                      <span className="ps-inspector-item-name ps-mono">{hook.event}</span>
                      <span className="ps-badge">{hook.count}</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* MCP Servers */}
            <div className="ps-inspector-section">
              <span className="ps-section-label">
                <Server size={12} /> MCP Servers ({inspection.mcpServers.length})
              </span>
              {inspection.mcpServers.length === 0 ? (
                <span style={{ fontSize: 12, color: "var(--ps-text-tertiary)" }}>None</span>
              ) : (
                inspection.mcpServers.map((srv) => (
                  <div key={srv.name} className="ps-inspector-item">
                    <div className="ps-row-between">
                      <span className="ps-inspector-item-name">{srv.name}</span>
                      <span className="ps-chip">{srv.transport}</span>
                    </div>
                    {srv.commandOrUrl && (
                      <span className="ps-inspector-item-desc ps-mono">
                        {srv.commandOrUrl}
                      </span>
                    )}
                    {srv.envKeys && srv.envKeys.length > 0 && (
                      <div className="ps-chips" style={{ marginTop: 4 }}>
                        {srv.envKeys.map((k) => (
                          <span key={k} className="ps-chip ps-mono" title="Env var key (value redacted)">
                            {k}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

export function InspectorDrawer({
  open,
  isWide,
  loading,
  inspection,
  onClose,
  onMove,
}: InspectorDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (isWide) {
    return (
      <AnimatePresence initial={false}>
        {open && (
          <motion.aside
            className="ps-inspector-docked"
            aria-label="Plugin inspector"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 16 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            <InspectorContent
              loading={loading}
              inspection={inspection}
              onClose={onClose}
              onMove={onMove}
            />
          </motion.aside>
        )}
      </AnimatePresence>
    );
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="ps-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
          />
          <motion.aside
            className="ps-inspector-overlay"
            aria-label="Plugin inspector"
            role="dialog"
            aria-modal="true"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <InspectorContent
              loading={loading}
              inspection={inspection}
              onClose={onClose}
              onMove={onMove}
            />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
