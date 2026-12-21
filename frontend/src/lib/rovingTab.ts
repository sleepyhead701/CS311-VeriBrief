import type { KeyboardEvent } from "react";

export function getNextTabIndex(
  key: string,
  currentIndex: number,
  total: number,
): number | null {
  if (total <= 0) {
    return null;
  }
  switch (key) {
    case "ArrowRight":
      return (currentIndex + 1) % total;
    case "ArrowLeft":
      return (currentIndex - 1 + total) % total;
    case "Home":
      return 0;
    case "End":
      return total - 1;
    default:
      return null;
  }
}

export function handleRovingTabKeyDown(
  event: KeyboardEvent<HTMLButtonElement>,
  currentIndex: number,
  total: number,
  onSelectIndex: (nextIndex: number) => void,
): void {
  const nextIndex = getNextTabIndex(event.key, currentIndex, total);
  if (nextIndex === null) {
    return;
  }
  event.preventDefault();
  onSelectIndex(nextIndex);
  const isRadio = event.currentTarget.getAttribute("role") === "radio";
  const groupSelector = isRadio ? '[role="radiogroup"]' : '[role="tablist"]';
  const itemSelector = isRadio ? '[role="radio"]' : '[role="tab"]';
  const container = event.currentTarget.closest(groupSelector);
  const items = container?.querySelectorAll<HTMLElement>(itemSelector);
  items?.[nextIndex]?.focus();
}
