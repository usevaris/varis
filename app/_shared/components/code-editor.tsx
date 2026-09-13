"use client";

import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { lintGutter, linter } from "@codemirror/lint";
import { useMemo } from "react";

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: "json" | "text";
  readOnly?: boolean;
  placeholder?: string;
  minHeight?: string;
  className?: string;
}

// Follows the app's own tokens (app/globals.css) instead of a prebuilt theme,
// so the editor matches light/dark without shipping a second palette.
const editorTheme = EditorView.theme({
  "&": {
    color: "var(--fg)",
    backgroundColor: "color-mix(in srgb, var(--fg) 4%, transparent)",
    fontSize: "13px",
  },
  ".cm-content": {
    caretColor: "var(--fg)",
    fontFamily: "var(--font-mono), ui-monospace, monospace",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "color-mix(in srgb, var(--fg) 40%, transparent)",
    border: "none",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in srgb, var(--fg) 5%, transparent)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": {
    backgroundColor: "color-mix(in srgb, var(--fg) 15%, transparent) !important",
  },
});

/**
 * Standing devtool component: a controlled CodeMirror instance for JSON (or
 * plain text). Kept generic on purpose so any future field that wants a code
 * view (schemas today, maybe headers/config later) can reuse it as-is.
 */
export function CodeEditor({
  value,
  onChange,
  language = "json",
  readOnly = false,
  placeholder,
  minHeight = "200px",
  className,
}: CodeEditorProps) {
  const extensions = useMemo(
    () =>
      language === "json"
        ? [json(), linter(jsonParseLinter()), lintGutter(), editorTheme]
        : [editorTheme],
    [language],
  );

  return (
    <div
      className={`rounded-xl border border-fg/8 overflow-hidden ${
        className ?? ""
      }`}
    >
      <CodeMirror
        value={value}
        onChange={onChange}
        extensions={extensions}
        readOnly={readOnly}
        placeholder={placeholder}
        theme="none"
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: !readOnly,
        }}
        minHeight={minHeight}
      />
    </div>
  );
}
