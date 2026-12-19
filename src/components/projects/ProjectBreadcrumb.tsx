import { Project } from '../../types';
import { buildProjectBreadcrumb } from '../../utils/workspaceUtils';
import { COLOR_NAME_THEMES } from '../../utils/colorThemes';

interface ProjectBreadcrumbProps {
  projectId: string | null | undefined;
  projects: Project[];
  onNavigate?: (projectId: string) => void;
  compact?: boolean;
}

export function ProjectBreadcrumb({
  projectId,
  projects,
  onNavigate,
  compact = false,
}: ProjectBreadcrumbProps) {
  const chain = buildProjectBreadcrumb(projectId, projects);
  if (chain.length === 0) return null;

  const leaf = chain[chain.length - 1];
  const theme = COLOR_NAME_THEMES[leaf.color] || COLOR_NAME_THEMES.Lavender;

  return (
    <nav
      aria-label="Project breadcrumb"
      className={`inline-flex flex-wrap items-center gap-1 border border-black dark:border-[#383F50] rounded-md ${
        theme.cardClasses
      } ${compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2.5 py-1 text-[11px] shadow-[1.5px_1.5px_0px_#000]'} font-display font-black max-w-full`}
    >
      <span
        className={`material-symbols-outlined leading-none text-slate-700 dark:text-[#D1D5DB] shrink-0 ${
          compact ? 'text-[11px]' : 'text-[14px]'
        }`}
      >
        folder_special
      </span>
      {chain.map((node, idx) => {
        const isLast = idx === chain.length - 1;
        return (
          <span key={node.id} className="inline-flex items-center gap-1 min-w-0">
            {idx > 0 && (
              <span className="text-slate-500 dark:text-[#9CA3AF] select-none">&gt;</span>
            )}
            {onNavigate ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigate(node.id);
                }}
                className={`truncate hover:underline cursor-pointer ${
                  isLast
                    ? 'text-slate-900 dark:text-[#F3F4F6]'
                    : 'text-slate-700 dark:text-[#D1D5DB]'
                }`}
                title={`Open ${node.title}`}
              >
                {node.title}
              </button>
            ) : (
              <span className="truncate text-slate-900 dark:text-[#F3F4F6]">{node.title}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
