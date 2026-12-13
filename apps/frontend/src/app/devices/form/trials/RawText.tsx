/** Text as a device sent it, however long and unbroken. */
export function RawText({ label, text }: Readonly<{ label: string; text: string }>) {
  return (
    <div className="w-full min-w-0 text-sm">
      <span className="text-muted">{label}</span>
      <pre className="max-h-48 overflow-auto rounded bg-default p-2 text-xs whitespace-pre-wrap wrap-anywhere">
        {text}
      </pre>
    </div>
  );
}
