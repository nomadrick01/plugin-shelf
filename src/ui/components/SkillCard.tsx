import { motion } from "motion/react";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Eye,
  Folder,
  Link2,
} from "lucide-react";
import type { SkillSummary } from "../../shared/types";
import { Switch } from "./Switch";

interface SkillCardProps {
  skill: SkillSummary;
  enabled?: boolean;
  canToggle?: boolean;
  isInspected?: boolean;
  onToggle?: (next: boolean) => void;
  onInspect: () => void;
  onMove: () => void;
}

function folderBasename(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

export function SkillCard({
  skill,
  enabled = false,
  canToggle = false,
  isInspected = false,
  onToggle,
  onInspect,
  onMove,
}: SkillCardProps) {
  const isGlobal = skill.location === "global";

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
      aria-label={`Inspect ${skill.displayName}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onInspect();
        }
      }}
    >
      <div className="ps-card-title-row">
        <div className="ps-card-title-group">
          <span className="ps-card-title" title={skill.displayName}>
            {skill.displayName}
          </span>
          {skill.isSymlink && (
            <span
              title={
                skill.isBrokenSymlink
                  ? `Broken symlink → ${skill.symlinkTarget ?? "unknown"}`
                  : `Symlink → ${skill.symlinkTarget ?? ""}`
              }
              style={{
                display: "inline-flex",
                color: skill.isBrokenSymlink
                  ? "var(--ps-danger-text)"
                  : "var(--ps-text-tertiary)",
              }}
            >
              {skill.isBrokenSymlink ? <AlertCircle size={13} /> : <Link2 size={13} />}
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
              label={`Toggle ${skill.displayName}`}
              onChange={onToggle}
            />
          )
        )}
      </div>

      {skill.description && <p className="ps-card-desc">{skill.description}</p>}

      <div className="ps-card-footer">
        <div className="ps-chips">
          <span className="ps-chip">skill</span>
          {skill.isCustomLibrary && skill.libraryDir && (
            <span className="ps-badge ps-badge-info" title={skill.libraryDir}>
              <Folder size={10} /> {folderBasename(skill.libraryDir)}
            </span>
          )}
          {skill.isBrokenSymlink && (
            <span className="ps-badge ps-badge-danger">Broken link</span>
          )}
        </div>

        <div className="ps-row" style={{ gap: 2, flexWrap: "nowrap" }}>
          <button
            type="button"
            className="ps-icon-btn"
            title={isGlobal ? "Move to Shelf" : "Move to Global"}
            aria-label={
              isGlobal
                ? `Move ${skill.displayName} to Shelf`
                : `Move ${skill.displayName} to Global`
            }
            onClick={(e) => {
              e.stopPropagation();
              onMove();
            }}
          >
            {isGlobal ? <ArrowDownToLine size={13} /> : <ArrowUpFromLine size={13} />}
          </button>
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
