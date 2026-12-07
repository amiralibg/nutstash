import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { ToastProvider } from "./components/Toast.js";
import i18n from "./i18n/index.js";
import { ApiError } from "./lib/api.js";
import { isDesktop } from "./desktop/bridge.js";
import { connection } from "./lib/server.js";
import { useMe } from "./lib/session.js";
import { Login } from "./pages/Login.js";
import { Settings } from "./pages/Settings.js";

// The canvas is the app: a full-screen page with its own look, loaded on demand.
const CanvasPage = lazy(() => import("./canvas/CanvasPage.js"));
// Desktop app only: pairing with a server, and the quick-capture window.
const Connect = lazy(() => import("./desktop/Connect.js").then((m) => ({ default: m.Connect })));
const Capture = lazy(() => import("./desktop/Capture.js").then((m) => ({ default: m.Capture })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } },
});

const Black = () => <div style={{ position: "fixed", inset: 0, background: "#000" }} />;

function Gate() {
  const me = useMe();
  const location = useLocation();
  if (isDesktop() && new URLSearchParams(location.search).get("window") === "capture")
    return (
      <Suspense fallback={null}>
        <Capture />
      </Suspense>
    );
  // Desktop: unpaired, or the server no longer takes this device's token.
  if (
    isDesktop() &&
    (!connection().token || (me.error instanceof ApiError && me.error.status === 401))
  )
    return (
      <Suspense fallback={<Black />}>
        <Connect />
      </Suspense>
    );
  if (me.isPending) return <Black />;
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
  if (location.pathname === "/settings") {
    return (
      <ErrorBoundary>
        <Settings />
      </ErrorBoundary>
    );
  }
  return (
    <ErrorBoundary>
      <Routes>
        <Route
          path="/"
          element={
            <Suspense fallback={<Black />}>
              <CanvasPage />
            </Suspense>
          }
        />
        {/* v0.1 pages and the preview path now lead to the canvas. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ErrorBoundary>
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
