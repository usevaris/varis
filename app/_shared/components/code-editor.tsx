"use client";

import CodeMirror, { EditorView } from "@uiw/react-codemirror";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { linter, lintGutter } from "@codemirror/lint";
import { useMemo } from "react";

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: "json" | "text";
  readOnly?: boolean;
  placeholder?: string;
  minHeight?: string;
  /** Pass "100%" to fill a sized flex/grid parent instead of growing with content. */
  height?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  className?: string;
}

// Follows the app's own tokens (app/globals.css) instead of a prebuilt theme,
// so the editor matches light/dark without shipping a second palette.
const editorTheme = EditorView.theme({
  "&": {
    color: "var(--fg)",
    backgroundColor: "transparent",
    fontSize: "14px",
  },
  // On the scroller, so the line numbers share the code's face.
  ".cm-scroller": {
    fontFamily: "var(--font-jetbrains-mono), monospace",
  },
  ".cm-content": {
    caretColor: "var(--fg)",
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
    backgroundColor:
      "color-mix(in srgb, var(--fg) 15%, transparent) !important",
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
  minHeight,
  height,
  onFocus,
  onBlur,
  className,
}: CodeEditorProps) {
  const focusExtension = useMemo(
    () =>
      EditorView.domEventHandlers({
        focus: () => onFocus?.(),
        blur: () => onBlur?.(),
      }),
    [onFocus, onBlur],
  );

  const extensions = useMemo(
    () =>
      language === "json"
        ? [
          json(),
          linter(jsonParseLinter()),
          lintGutter(),
          editorTheme,
          focusExtension,
        ]
        : [editorTheme, focusExtension],
    [language, focusExtension],
  );

  return (
    <div
      className={`overflow-hidden ${
        height === "100%" ? "h-full [&>div]:h-full" : ""
      } ${className ?? ""}`}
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
        height={height}
      />
    </div>
  );
}
