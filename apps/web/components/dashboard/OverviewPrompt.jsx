import { Icon } from '../Primitives';

/** Air's optional actions share a layout, while each caller owns its controls. */
export function OverviewPrompt({ icon, title, note, description, children, ...props }) {
  return (
    <div className="overview-prompt" {...props}>
      <span className="overview-prompt-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <div className="overview-prompt-copy">
        <div className="overview-prompt-title">
          {title}
          {note && <span>{note}</span>}
        </div>
        <div>{description}</div>
      </div>
      {children}
    </div>
  );
}
