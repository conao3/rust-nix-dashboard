import { useEffect, useRef, useState } from "react";

const COMMIT_DELAY_MS = 200;

/**
 * Text state for an input that is mirrored to the URL. The input updates at
 * once, and `commit` runs after typing pauses, because the router applies
 * updates too late for a controlled input. Navigation replaces the text.
 */
export function useUrlText(
  urlValue: string,
  commit: (value: string) => void,
): [string, (value: string) => void] {
  const [text, setText] = useState(urlValue);
  const committed = useRef(urlValue);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (urlValue === committed.current) return;
    window.clearTimeout(timer.current);
    committed.current = urlValue;
    setText(urlValue);
  }, [urlValue]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function change(value: string) {
    setText(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      committed.current = value;
      commit(value);
    }, COMMIT_DELAY_MS);
  }

  return [text, change];
}
