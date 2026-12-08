import { useState } from "react";

const AuthField = ({ label, name, type = "text", ...inputProps }) => {
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  const inputType = isPassword && visible ? "text" : type;

  return (
    <div className="grid gap-2">
      <label htmlFor={name} className="text-small font-medium text-text-secondary">{label}</label>
      <div className="relative">
        <input
          id={name}
          name={name}
          type={inputType}
          className={`h-control w-full min-w-0 rounded-control border border-border bg-surface-raised px-3 text-body text-text-primary outline-none placeholder:text-text-muted focus:border-focus focus:ring-2 focus:ring-focus/20 disabled:opacity-60 ${isPassword ? "pr-16" : ""}`}
          {...inputProps}
        />
        {isPassword && (
          <button
            type="button"
            className="absolute inset-y-0 right-1 my-auto inline-flex min-h-11 min-w-11 items-center justify-center rounded-control text-small font-medium text-text-muted hover:text-text-primary"
            onClick={() => setVisible((current) => !current)}
            aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            aria-pressed={visible}
          >
            {visible ? "Hide" : "Show"}
          </button>
        )}
      </div>
    </div>
  );
};

export default AuthField;
