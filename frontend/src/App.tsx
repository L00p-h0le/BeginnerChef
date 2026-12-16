import { lazy, Suspense } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import { Navbar } from "./components/Navbar";
import { Dashboard } from "./components/Dashboard";

// The landing page carries GSAP, the hero coin (three.js) and (lazily) the footer mesh: app users never download them.
const Landing = lazy(() => import("./components/Landing"));

// Secondary pages are code-split: their JS downloads the first time you open them.
const FaucetPage = lazy(() => import("./components/FaucetPage").then((m) => ({ default: m.FaucetPage })));
const HistoryPage = lazy(() => import("./components/HistoryPage").then((m) => ({ default: m.HistoryPage })));
const AdminPanel = lazy(() => import("./components/AdminPanel").then((m) => ({ default: m.AdminPanel })));

/** Constrained layout shared by the app pages (the landing page is full-width). */
function Page({ children }: { children: React.ReactNode }) {
  return (
    <main className="max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 flex-1">
      <Suspense fallback={<div className="skeleton h-64" />}>{children}</Suspense>
    </main>
  );
}

function App() {
  // No wallet/provider props: every component reads what it needs from wagmi hooks.
  return (
    <div className="min-h-screen flex flex-col">
      <Toaster theme="light" position="bottom-right" richColors closeButton />
      <Navbar />
      <Routes>
        <Route
          path="/"
          element={
            <Suspense fallback={<div className="h-[100svh]" style={{ background: "#000000" }} />}>
              <Landing />
            </Suspense>
          }
        />
        <Route path="/dashboard" element={<Page><Dashboard /></Page>} />
        <Route path="/faucet" element={<Page><FaucetPage /></Page>} />
        <Route path="/history" element={<Page><HistoryPage /></Page>} />
        <Route path="/admin" element={<Page><AdminPanel /></Page>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

export default App;
