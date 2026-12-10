import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === "string"
        ? error
        : "界面渲染出现异常";
    return { hasError: true, message };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error("[CloudLite ErrorBoundary]", error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[var(--cl-canvas)] p-6 text-[var(--cl-ink)]">
          <div className="glass-island flex max-w-md flex-col items-center gap-3 rounded-[24px] p-6 text-center">
            <h2 className="text-base font-semibold">界面遇到渲染异常</h2>
            <p className="break-all text-xs text-[var(--cl-muted)]">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="glass-cta mt-1 rounded-full px-5 py-2 text-xs font-semibold"
            >
              重新加载界面
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
