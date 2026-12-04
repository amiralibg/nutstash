import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BrowserRouter, Route, Routes } from "react-router";
import { Shell } from "./components/Shell.js";
import { ToastProvider } from "./components/Toast.js";
import { Skeleton } from "./components/ui.js";
import { useMe } from "./lib/session.js";
import { Inbox } from "./pages/Inbox.js";
import { Login } from "./pages/Login.js";
import { Now } from "./pages/Now.js";
import { Soon } from "./pages/Soon.js";
import { Today } from "./pages/Today.js";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } },
});

function Gate() {
  const { t } = useTranslation();
  const me = useMe();
  if (me.isPending) {
    return (
      <div className="mx-auto max-w-xl p-5">
        <Skeleton className="h-24" />
      </div>
    );
  }
  if (me.isError) return <Login />;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Now />} />
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/today" element={<Today />} />
        <Route path="/projects" element={<Soon title={t("nav.projects")} />} />
        <Route path="/settings" element={<Soon title={t("nav.settings")} />} />
      </Routes>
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
