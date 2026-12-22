import { fireEvent, render, screen } from "@testing-library/react";
import { App } from "../src/App.tsx";

/**
 * Shared Vitest helper for tests that exercise the Local workspace behind the Phase 10 gate.
 * Renders <App /> and clicks the Local workspace CTA once health resolves with auth disabled.
 */
export async function renderLocalWorkspace() {
  const rendered = render(<App />);
  const enterBtn = await screen.findByTestId("landing-nav-local");
  fireEvent.click(enterBtn);
  await screen.findByTestId("app-shell");
  return rendered;
}
