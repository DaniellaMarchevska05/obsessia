import { NotFound } from "./NotFound";
import { createRoot } from "react-dom/client";
import App from "./App";
createRoot(document.getElementById("root")!).render(
  location.pathname === "/" ? <App /> : <NotFound />,
);
