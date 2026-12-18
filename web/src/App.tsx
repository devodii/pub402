import * as Lucide from "lucide-react";
import * as React from "react";
import { HowItWorks } from "./HowItWorks";
import { Button } from "./ui";

const Playground = React.lazy(() => import("./playground/Playground"));

export function App() {
  const [theme, setTheme] = React.useState<"light" | "dark">(() => (document.documentElement.dataset["theme"] === "dark" ? "dark" : "light"));

  React.useEffect(() => {
    document.documentElement.dataset["theme"] = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  return (
    <>
      <header className="site-header">
        <div className="container">
          <a className="brand" href="./">
            <img src="./logo.svg" alt="" />
            pub402
          </a>
          <nav aria-label="Main">
            <HowItWorks />
            <a className="button ghost icon" href="./api/" aria-label="API docs">
              <Lucide.BookOpen size={17} />
            </a>
            <a className="button ghost icon" href="https://github.com/devodii/pub402" target="_blank" rel="noreferrer" aria-label="GitHub">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.81 1.18 1.83 1.18 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
            </a>
            <Button variant="ghost" size="icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
              {theme === "dark" ? <Lucide.Sun size={17} /> : <Lucide.Moon size={17} />}
            </Button>
          </nav>
        </div>
      </header>
      <main className="page container">
        <React.Suspense fallback={<div className="skeleton" aria-busy="true" />}>
          <Playground theme={theme} />
        </React.Suspense>
      </main>
    </>
  );
}
