import { useEffect, useState } from "react";

type ApiState = "checking" | "ok" | "down";

// Placeholder until the Now view lands. Proves the /api proxy works end to end.
export function App() {
  const [api, setApi] = useState<ApiState>("checking");

  useEffect(() => {
    fetch("/api/health")
      .then((res) => setApi(res.ok ? "ok" : "down"))
      .catch(() => setApi("down"));
  }, []);

  return (
    <main style={{ fontFamily: "system-ui", padding: "2rem", maxWidth: "40rem" }}>
      <h1>Nutstash</h1>
      <p>API: {api}</p>
    </main>
  );
}
