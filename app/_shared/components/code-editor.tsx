"use client";

import CodeMirror, { EditorView, type Extension } from "@uiw/react-codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { json, jsonParseLinter } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { yaml, yamlFrontmatter } from "@codemirror/lang-yaml";
import {
  HighlightStyle,
  StreamLanguage,
  syntaxHighlighting,
} from "@codemirror/language";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { tags as t } from "@lezer/highlight";
import { linter, lintGutter } from "@codemirror/lint";
import { useMemo } from "react";

export interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: "json" | "text";
  /**
   * For viewing a file: picks the language from its name, such as Markdown
   * with YAML frontmatter for SKILL.md, and wins over `language`. Names it
   * doesn't know read as plain text.
   */
  filename?: string;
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
    fontSize: "12px",
  },
  // On the scroller, so the line numbers share the code's face.
  ".cm-scroller": {
    // Menlo, with the same fallbacks as font-mono (globals.css).
    fontFamily:
      'Menlo, Monaco, "SF Mono", Consolas, "Liberation Mono", monospace',
    // Room between lines, so code doesn't read as a block.
    lineHeight: "1.7",
  },
  ".cm-content": {
    caretColor: "var(--fg)",
  },
  // Opaque, so code scrolled sideways passes behind the line numbers rather
  // than through them. The colour of the surface the editor sits on: an
  // editor-surface parent sets --editor-surface (app/globals.css).
  ".cm-gutters": {
    backgroundColor: "var(--editor-surface, var(--bg))",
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

// One colour per kind of token, from the --code-* palette in globals.css,
// which has a set for light and one for dark.
const highlightStyle = HighlightStyle.define([
  {
    tag: [
      t.keyword,
      t.controlKeyword,
      t.definitionKeyword,
      t.moduleKeyword,
      t.operatorKeyword,
      t.self,
    ],
    color: "var(--code-keyword)",
  },
  {
    tag: [t.string, t.special(t.string), t.regexp, t.monospace],
    color: "var(--code-string)",
  },
  {
    tag: [t.number, t.bool, t.null, t.atom, t.unit],
    color: "var(--code-number)",
  },
  {
    tag: [t.variableName, t.definition(t.variableName), t.labelName],
    color: "var(--code-variable)",
  },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName],
    color: "var(--code-function)",
  },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--code-type)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--code-property)" },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: "var(--code-comment)",
    fontStyle: "italic",
  },
  {
    tag: [t.meta, t.processingInstruction, t.contentSeparator],
    color: "var(--code-comment)",
  },
  {
    tag: [t.punctuation, t.separator, t.bracket, t.operator],
    color: "var(--code-punctuation)",
  },
  { tag: t.heading, fontWeight: "600", color: "var(--fg)" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: [t.link, t.url], color: "var(--link)", textDecoration: "underline" },
  { tag: t.quote, color: "var(--code-comment)" },
  { tag: t.invalid, color: "var(--danger)" },
]);

const shellLanguage = StreamLanguage.define(shell);
const tomlLanguage = StreamLanguage.define(toml);

/** The language for a file, by its name; none for plain text. */
function languageFor(filename: string): Extension | null {
  const name = filename.toLowerCase();
  const extension = name.includes(".")
    ? name.slice(name.lastIndexOf(".") + 1)
    : "";
  switch (extension) {
    case "md":
    case "markdown":
      // SKILL.md opens with YAML frontmatter; Markdown follows it.
      return yamlFrontmatter({ content: markdown() });
    case "js":
    case "mjs":
    case "cjs":
      return javascript();
    case "jsx":
      return javascript({ jsx: true });
    case "ts":
    case "mts":
    case "cts":
      return javascript({ typescript: true });
    case "tsx":
      return javascript({ typescript: true, jsx: true });
    case "py":
      return python();
    case "json":
      return json();
    case "yaml":
    case "yml":
      return yaml();
    case "sh":
    case "bash":
    case "zsh":
      return shellLanguage;
    case "toml":
      return tomlLanguage;
    default:
      return null;
  }
}

/**
 * Standing devtool component: a controlled CodeMirror instance for JSON,
 * plain text, or a file shown in its own language (`filename`). Kept generic on purpose so any future field that wants a code
 * view (schemas today, maybe headers/config later) can reuse it as-is.
 */
export function CodeEditor({
  value,
  onChange,
  language = "json",
  filename,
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

  const extensions = useMemo(() => {
    const shared = [
      editorTheme,
      syntaxHighlighting(highlightStyle),
      focusExtension,
    ];
    // A file being viewed: its own language, no linting.
    if (filename !== undefined) {
      const fileLanguage = languageFor(filename);
      return fileLanguage ? [fileLanguage, ...shared] : shared;
    }
    // JSON being written, such as a schema: highlighted and linted.
    return language === "json"
      ? [json(), linter(jsonParseLinter()), lintGutter(), ...shared]
      : shared;
  }, [filename, language, focusExtension]);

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
