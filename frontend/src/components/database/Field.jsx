import { useState } from "react";

const Field = ({ label, name, type = "text", helper, password = false, ...props }) => {
  const [visible, setVisible] = useState(false);
  const inputType = password && visible ? "text" : type;

  return (
    <div className="min-w-0">
      <label htmlFor={name} className="mb-2 block text-small font-medium text-text-secondary">
        {label}
      </label>
      <div className="relative">
        <input
          id={name}
          name={name}
          type={inputType}
          className={`h-control w-full min-w-0 rounded-control border border-border bg-surface-raised px-3 text-body text-text-primary outline-none placeholder:text-text-muted focus:border-focus focus:ring-2 focus:ring-focus/20 disabled:cursor-not-allowed disabled:opacity-60 ${password ? "pr-16" : ""}`}
          {...props}
        />
        {password && (
          <button
            type="button"
            className="absolute inset-y-0 right-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-small text-text-muted hover:text-text-primary"
            onClick={() => setVisible((current) => !current)}
            aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            aria-pressed={visible}
          >
            {visible ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {helper && <p className="mt-1.5 text-caption leading-4 text-text-muted">{helper}</p>}
    </div>
  );
};

export default Field;
