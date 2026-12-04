import { Component, type ReactNode } from "react";
import i18n from "../i18n/index.js";

/** A calm fallback instead of a white screen if a screen crashes. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="my-auto flex flex-col items-start gap-3 py-16">
        <p className="text-body">{i18n.t("crash.body")}</p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="min-h-11 rounded-card border border-line px-4 text-ui"
        >
          {i18n.t("crash.retry")}
        </button>
      </div>
    );
  }
}
