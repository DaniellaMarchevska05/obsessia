import type { ReactNode } from "react";

/** Reader feedback keeps its message and recovery actions in separate blocks. */
export function Alert({
  children,
  actions,
  tone = "error",
  id,
}: {
  children: ReactNode;
  actions?: ReactNode;
  tone?: "error" | "notice" | "success";
  id?: string;
}) {
  return (
    <div
      id={id}
      className={`feedback feedback--${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <p>{children}</p>
      {actions && <div className="feedback-actions">{actions}</div>}
    </div>
  );
}
