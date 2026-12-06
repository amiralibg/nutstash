import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { Shell } from "./components/Shell.js";
import i18n from "./i18n/index.js";
import { ApiError } from "./lib/api.js";
import { ToastProvider } from "./components/Toast.js";
import { Skeleton } from "./components/ui.js";
import { useMe } from "./lib/session.js";
import { Inbox } from "./pages/Inbox.js";
import { Login } from "./pages/Login.js";
import { Projects } from "./pages/Projects.js";
import { Settings } from "./pages/Settings.js";

// The canvas is its own full-screen page with its own look, loaded on demand.
const CanvasPage = lazy(() => import("./canvas/CanvasPage.js"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } },
});

function Gate() {
  const me = useMe();
  const location = useLocation();
  const onCanvas = location.pathname.startsWith("/canvas");
  if (me.isPending && onCanvas)
    return <div style={{ position: "fixed", inset: 0, background: "#000" }} />;
  if (me.isPending) {
    return (
      <div className="mx-auto max-w-xl p-5">
        <Skeleton className="h-24" />
      </div>
    );
  }
  // Only a missing session means "sign in"; a network blip keeps the app on screen.
  if (!me.data && me.error instanceof ApiError && me.error.status === 401) return <Login />;
  if (!me.data) {
    return (
      <div
        role="alert"
        className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-3 p-5"
      >
        <p className="text-body">{i18n.t("crash.body")}</p>
        <button
          type="button"
          onClick={() => void me.refetch()}
          className="min-h-11 rounded-card border border-line px-4 text-ui"
        >
          {i18n.t("crash.retry")}
        </button>
      </div>
    );
  }
  if (onCanvas) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div style={{ position: "fixed", inset: 0, background: "#000" }} />}>
          <CanvasPage />
        </Suspense>
      </ErrorBoundary>
    );
  }
  return (
    <Shell>
      <ErrorBoundary>
        <Routes>
          <Route path="/" element={<Inbox />} />
          <Route path="/inbox" element={<Navigate to="/" replace />} />
          {/* The list is home; Today and Tasks live inside it. Keep old links working. */}
          <Route path="/today" element={<Navigate to="/" replace />} />
          <Route path="/tasks" element={<Navigate to="/" replace />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/settings" element={<Settings />} />
        </Routes>
      </ErrorBoundary>
    </Shell>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <Gate />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
